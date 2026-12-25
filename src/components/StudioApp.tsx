"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Boxes,
  Download,
  Pause,
  Play,
  Settings2,
  Sparkles,
  Square,
} from "lucide-react";
import FlowBoard from "./FlowBoard";
import {
  ConnectGear,
  StudioConnectModal,
  StudioStatusBadge,
  useBridgeHealth,
  useBridgePrefs,
} from "./StudioConnect";
import {
  AGENT_META,
  AGENT_ORDER,
  PROVIDERS,
  SYSTEM_PROMPTS,
  TEMPLATES,
  defaultSettings,
  isFreeProvider,
  routeModel,
  t,
} from "@/lib/catalog";
import { call3d, callModel } from "@/lib/clientAi";
import {
  agentUserPayload,
  anyLiveProvider,
  assembleArtifacts,
  demoOutput,
  parseModelJson,
  resolveProvider,
  summarizeLive,
} from "@/lib/pipeline";
import { loadSettings, readCache, saveSettings, writeCache } from "@/lib/storage";
import {
  buildStudioBundle,
  fetchHealth,
  isLocalApp,
  pushBundle,
  pushLocalFallback,
  waitForAck,
} from "@/lib/studioSync";
import {
  compactJson,
  emptyUsage,
  estimateCost,
  estimateTokens,
  hashKey,
  savedPercent,
} from "@/lib/tokens";
import type {
  AgentId,
  AgentOutput,
  AppSettings,
  ArtifactBundle,
  NodeStatus,
  ProviderConfig,
  ProviderId,
  TimelineEvent,
  TokenMode,
  UsageTotals,
} from "@/lib/types";

const MapPreview = dynamic(() => import("./MapPreview"), { ssr: false });

const IDLE: Record<AgentId, NodeStatus> = {
  director: "idle",
  designer: "idle",
  architect: "idle",
  modeler: "idle",
  vfx: "idle",
  scripter: "idle",
  qa: "idle",
  packager: "idle",
};

export default function StudioApp() {
  const [settings, setSettings] = useState<AppSettings>(defaultSettings);
  const [hydrated, setHydrated] = useState(false);
  const [prompt, setPrompt] = useState(TEMPLATES[0].th);
  const [statuses, setStatuses] = useState(IDLE);
  const [outputs, setOutputs] = useState<Partial<Record<AgentId, AgentOutput>>>({});
  const [selected, setSelected] = useState<AgentId | null>("director");
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [waitingGate, setWaitingGate] = useState<string | null>(null);
  const [artifacts, setArtifacts] = useState<ArtifactBundle | null>(null);
  const [usage, setUsage] = useState<UsageTotals>(emptyUsage);
  const [timeline, setTimeline] = useState<TimelineEvent[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [tab, setTab] = useState<"preview" | "scripts" | "assets" | "export">("preview");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [bridgePrefs, setBridgePrefs] = useBridgePrefs();
  const bridgeHealth = useBridgeHealth(bridgePrefs);
  const [testingBridge, setTestingBridge] = useState(false);
  const [bridgeNote, setBridgeNote] = useState("");
  const [pushing, setPushing] = useState(false);
  const [syncNote, setSyncNote] = useState("");
  const [scriptPick, setScriptPick] = useState(0);
  const pausedRef = useRef(false);
  const stopRef = useRef(false);
  const gateRef = useRef<(() => void) | null>(null);

  const lang = settings.lang;
  const live = anyLiveProvider(settings);

  useEffect(() => {
    setSettings(loadSettings());
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (hydrated) saveSettings(settings);
  }, [settings, hydrated]);

  const reports = useMemo(
    () => AGENT_ORDER.filter((id) => outputs[id]).map((id) => ({ id, ...outputs[id]! })),
    [outputs],
  );

  function pushEvent(event: Omit<TimelineEvent, "id" | "at">) {
    setTimeline((prev) => [
      { ...event, id: `${Date.now()}-${Math.random()}`, at: Date.now() },
      ...prev,
    ].slice(0, 40));
  }

  function updateSettings(patch: Partial<AppSettings>) {
    setSettings((prev) => ({ ...prev, ...patch }));
  }

  async function waitIfPaused() {
    while (pausedRef.current && !stopRef.current) {
      await sleep(120);
    }
  }

  async function waitForGate(gate: string, agent: AgentId) {
    if (!settings.gatePause) return;
    setWaitingGate(gate);
    setStatuses((s) => ({ ...s, [agent]: "waiting" }));
    pushEvent({ kind: "gate", text: t(lang, `รอคุณยืนยันเกต ${gate}`, `Waiting for you to confirm gate ${gate}`) });
    await new Promise<void>((resolve) => {
      gateRef.current = resolve;
    });
    setWaitingGate(null);
  }

  async function runWorkflow() {
    if (!prompt.trim() || running) return;
    stopRef.current = false;
    pausedRef.current = false;
    setPaused(false);
    setRunning(true);
    setErrors([]);
    setArtifacts(null);
    setOutputs({});
    setStatuses({ ...IDLE });
    setUsage(emptyUsage());
    setTimeline([]);
    pushEvent({ kind: "info", text: t(lang, "เริ่มเวิร์กโฟลว์สตูดิโอ", "Studio workflow started") });

    const nextOutputs: Partial<Record<AgentId, AgentOutput>> = {};
    let handoff: Record<string, unknown> = { prompt: prompt.slice(0, 240) };
    let tokensIn = 0;
    let tokensOut = 0;
    let tokensSaved = 0;
    let cost = 0;
    let model3dUrl = "";
    let model3dNote = "";

    try {
      for (const agent of AGENT_ORDER) {
        if (stopRef.current) break;
        await waitIfPaused();
        if (stopRef.current) break;

        if (agent === "architect") await waitForGate("G0", agent);
        if (agent === "modeler") await waitForGate("G1", agent);
        if (agent === "qa") await waitForGate("G2", agent);

        if (!settings.enabled[agent]) {
          setStatuses((s) => ({ ...s, [agent]: "skipped" }));
          pushEvent({
            agent,
            kind: "info",
            text: t(lang, `${AGENT_META[agent].titleTh} ถูกปิดเพื่อประหยัด Token`, `${AGENT_META[agent].titleEn} skipped to save tokens`),
          });
          continue;
        }

        const projected = tokensIn + tokensOut + AGENT_META[agent].budget[settings.tokenMode];
        if (projected > settings.tokenBudget && agent !== "packager") {
          setStatuses((s) => ({ ...s, [agent]: "error" }));
          const msg = t(lang, `ชนงบ Token ที่ ${settings.tokenBudget}`, `Hit token budget of ${settings.tokenBudget}`);
          setErrors((e) => [...e, msg]);
          pushEvent({ agent, kind: "error", text: msg });
          break;
        }

        setStatuses((s) => ({ ...s, [agent]: "running" }));
        setSelected(agent);
        pushEvent({
          agent,
          kind: "info",
          text: t(lang, `${AGENT_META[agent].titleTh} เริ่มทำงาน`, `${AGENT_META[agent].titleEn} started`),
        });

        const cfg = resolveProvider(settings, agent);
        const cacheKey = hashKey(
          compactJson({ agent, prompt, mode: settings.tokenMode, provider: cfg.provider, model: cfg.model, handoff }),
        );

        let output: AgentOutput;
        const cached = settings.cacheEnabled ? readCache(cacheKey) : null;
        if (cached) {
          const json = parseModelJson(cached);
          output = {
            summary: summarizeLive(agent, json, lang),
            json,
            tokensIn: 0,
            tokensOut: 0,
            provider: cfg.provider,
            model: cfg.model,
            cached: true,
          };
          tokensSaved += AGENT_META[agent].budget[settings.tokenMode];
        } else if (cfg.provider === "demo" || agent === "packager" || agent === "qa") {
          await sleep(agent === "packager" ? 420 : 700);
          output = demoOutput(agent, prompt, lang, handoff);
          if (cfg.provider !== "demo" && agent !== "packager") {
            try {
              const liveOut = await runLive(agent, cfg, prompt, handoff, settings.tokenMode);
              output = liveOut;
            } catch (err) {
              const msg = err instanceof Error ? err.message : "live_failed";
              setErrors((e) => [...e, `${AGENT_META[agent].titleTh}: ${msg}`]);
              output = { ...output, summary: `${output.summary} · fallback demo` };
            }
          }
        } else {
          try {
            output = await runLive(agent, cfg, prompt, handoff, settings.tokenMode);
          } catch (err) {
            const msg = err instanceof Error ? err.message : "live_failed";
            setErrors((e) => [...e, `${AGENT_META[agent].titleTh}: ${msg}`]);
            setStatuses((s) => ({ ...s, [agent]: "error" }));
            output = demoOutput(agent, prompt, lang, handoff);
            output.summary = `${output.summary} · ${t(lang, "ใช้ผลจำลองแทน", "used demo fallback")}`;
          }
        }

        if (settings.cacheEnabled && !output.cached) {
          writeCache(cacheKey, compactJson(output.json));
        }

        const naive = estimateTokens(prompt) * 6 + 400;
        tokensSaved += Math.max(0, naive - (output.tokensIn + output.tokensOut));
        tokensIn += output.tokensIn;
        tokensOut += output.tokensOut;
        cost += estimateCost(output.tokensIn + output.tokensOut, isFreeProvider(output.provider), output.provider);

        nextOutputs[agent] = output;
        setOutputs({ ...nextOutputs });
        handoff = { ...output.json, from: agent };
        setStatuses((s) => ({ ...s, [agent]: "done" }));
        setUsage({
          tokensIn,
          tokensOut,
          tokensSaved,
          costUsd: cost,
          contextPct: Math.min(96, 12 + Math.round(((tokensIn + tokensOut) / Math.max(settings.tokenBudget, 1)) * 80)),
        });
        pushEvent({
          agent,
          kind: "handoff",
          text: output.summary,
        });

        if (agent === "modeler") {
          const vendor =
            settings.prefer3d === "tripo" || (settings.prefer3d === "auto" && settings.tripoKey)
              ? "tripo"
              : settings.prefer3d === "meshy" || (settings.prefer3d === "auto" && settings.meshyKey)
                ? "meshy"
                : null;
          const key = vendor === "tripo" ? settings.tripoKey : settings.meshyKey;
          if (vendor && key) {
            try {
              model3dUrl = await call3d({ vendor, apiKey: key, prompt: prompt.slice(0, 200) });
              model3dNote = model3dUrl
                ? t(lang, `ได้โมเดลจาก ${vendor}`, `Received a model from ${vendor}`)
                : t(lang, `${vendor} ยังประมวลผลไม่เสร็จ ใช้ procedural แทน`, `${vendor} is still processing; using procedural fallback`);
            } catch (err) {
              model3dNote = t(
                lang,
                `3D AI ไม่สำเร็จ ใช้ตัวสร้างพาร์ตฟรีแทน (${err instanceof Error ? err.message : "error"})`,
                `3D AI failed; using the free procedural builder (${err instanceof Error ? err.message : "error"})`,
              );
            }
          } else {
            model3dNote = t(
              lang,
              "ไม่มีคีย์ 3D AI จึงใช้ตัวสร้าง Part/Mesh ฟรี และไฟล์ .rbxmx",
              "No 3D AI key, so the free Part/Mesh builder and .rbxmx export are used.",
            );
          }
        }
      }

      if (!stopRef.current) {
        const bundle = assembleArtifacts(prompt, lang, nextOutputs, model3dUrl, model3dNote);
        if (!settings.enabled.qa) {
          bundle.qa.issues.push(t(lang, "ข้าม QA ตามที่ปิดโหนด", "QA was skipped"));
        }
        setArtifacts(bundle);
        setTab("preview");
        pushEvent({
          kind: "export",
          text: t(lang, "พร้อมส่งออก .rbxmx และ Command Bar", "Ready to export .rbxmx and Command Bar script"),
        });
      }
    } finally {
      setRunning(false);
      setPaused(false);
      pausedRef.current = false;
    }
  }

  function togglePause() {
    const next = !pausedRef.current;
    pausedRef.current = next;
    setPaused(next);
  }

  function stopRun() {
    stopRef.current = true;
    pausedRef.current = false;
    gateRef.current?.();
    setRunning(false);
  }

  async function testBridge() {
    setTestingBridge(true);
    setBridgeNote("");
    try {
      const health = await fetchHealth(bridgePrefs.url);
      if (health.studioConnected) {
        setBridgeNote(t(lang, "เชื่อมต่อแล้ว ทั้งสะพานและปลั๊กอินพร้อม", "Connected. Bridge and plugin are ready."));
      } else {
        setBridgeNote(t(lang, "เจอสะพานแล้ว แต่ปลั๊กอินยังไม่ poll — เปิด Studio แล้วใส่ Sync Token ให้ตรงกัน", "Bridge is up, but the plugin is not polling yet. Open Studio and use the same Sync Token."));
      }
    } catch {
      if (isLocalApp()) {
        setBridgeNote(t(lang, "ยังไม่เจอสะพานที่ 127.0.0.1:4848 ให้เปิด start-bridge ก่อน", "No bridge on 127.0.0.1:4848 yet. Start the bridge first."));
      } else {
        setBridgeNote(t(lang, "เบราว์เซอร์ยังต่อ 127.0.0.1:4848 ไม่ได้ เปิด start-bridge บนเครื่องนี้ แล้วอนุญาตการเชื่อมต่อเครื่องท้องถิ่นถ้าเบราว์เซอร์ถาม", "The browser cannot reach 127.0.0.1:4848. Start the bridge on this computer and allow local network access if asked."));
      }
    } finally {
      setTestingBridge(false);
    }
  }

  async function pushToStudio() {
    if (!artifacts) {
      setSyncNote(t(lang, "รันเวิร์กโฟลว์ก่อนส่งเข้า Studio", "Run the workflow before pushing to Studio."));
      return;
    }
    if (!bridgePrefs.token.trim()) {
      setConnectOpen(true);
      setSyncNote(t(lang, "ใส่ Sync Token จากหน้าต่าง bridge ก่อน", "Paste the Sync Token from the bridge window first."));
      return;
    }
    setPushing(true);
    setSyncNote(t(lang, "กำลังส่งเข้า Roblox Studio...", "Pushing to Roblox Studio..."));
    const bundle = buildStudioBundle(artifacts);
    try {
      let id = bundle.id;
      try {
        id = await pushBundle(bridgePrefs.url, bridgePrefs.token.trim(), bundle);
        const ack = await waitForAck(bridgePrefs.url, bridgePrefs.token.trim(), id);
        if (!ack.ok) throw new Error(ack.error || "studio_build_failed");
        const msg = t(
          lang,
          `ส่งเข้า Roblox Studio สำเร็จ — สร้าง ${ack.parts} Parts, ${ack.scripts} Scripts, ${ack.vfx} VFX`,
          `Pushed to Roblox Studio — created ${ack.parts} Parts, ${ack.scripts} Scripts, ${ack.vfx} VFX`,
        );
        setSyncNote(msg);
        pushEvent({ kind: "export", text: msg });
      } catch (err) {
        if (!isLocalApp()) throw err;
        await pushLocalFallback(bridgePrefs.token.trim(), bundle);
        setSyncNote(t(lang, "ส่งเข้าคิวท้องถิ่นแล้ว รอปลั๊กอินรับงาน", "Queued on the local app. Waiting for the plugin."));
      }
    } catch (err) {
      const msg = t(
        lang,
        `ส่งเข้า Studio ไม่สำเร็จ: ${err instanceof Error ? err.message : "error"}`,
        `Studio push failed: ${err instanceof Error ? err.message : "error"}`,
      );
      setSyncNote(msg);
      setErrors((e) => [...e, msg]);
    } finally {
      setPushing(false);
    }
  }

  function download(filename: string, content: string, type: string) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  const selectedMeta = selected ? AGENT_META[selected] : null;
  const selectedOut = selected ? outputs[selected] : undefined;
  const selectedCfg = selected ? resolveProvider(settings, selected) : null;
  const activeAgents = AGENT_ORDER.filter((id) => statuses[id] === "running" || statuses[id] === "waiting");
  const doneCount = AGENT_ORDER.filter((id) => statuses[id] === "done" || statuses[id] === "skipped").length;
  const currentStep = activeAgents[0] ? AGENT_ORDER.indexOf(activeAgents[0]) + 1 : doneCount;
  const overallStatus = running
    ? t(lang, `กำลังทำงานขั้นที่ ${Math.max(currentStep, 1)}/8`, `Working on step ${Math.max(currentStep, 1)}/8`)
    : artifacts
      ? t(lang, "เสร็จแล้ว", "Finished")
      : t(lang, "พร้อมรับคำสั่ง", "Ready for a prompt");
  const providerChip = live
    ? `${settings.global.provider} · ${settings.global.model}`
    : t(lang, "โหมดจำลอง (ฟรี)", "Simulation (free)");
  const tokenChip =
    settings.tokenMode === "eco"
      ? t(lang, "โหมดประหยัด Token: สูงสุด", "Token saver: Eco")
      : settings.tokenMode === "balanced"
        ? t(lang, "โหมดประหยัด Token: สมดุล", "Token saver: Balanced")
        : t(lang, "โหมดประหยัด Token: คุณภาพ", "Token saver: Quality");
  const studioChip =
    bridgeHealth?.studioConnected && bridgePrefs.token
      ? t(lang, "Roblox Studio เชื่อมต่อแล้ว", "Roblox Studio connected")
      : t(lang, "Roblox Studio ยังไม่เชื่อมต่อ", "Roblox Studio not connected");
  const guideStep = artifacts ? 3 : running ? 2 : 1;

  return (
    <div className="studio">
      <header className="topbar">
        <div className="brand">
          <span className="logo-mark">RF</span>
          <div>
            <strong>Roblox AI Studio Flow</strong>
            <small>{t(lang, "สตูดิโอหลายเอเจนต์สำหรับสร้างแมพ", "Multi-agent studio for Roblox maps")}</small>
          </div>
        </div>
        <div className="top-pills">
          <span className={`live-dot ${running ? "on" : ""}`} title={t(lang, "สถานะทีม AI", "AI team status")}>{running ? "LIVE" : t(lang, "พร้อม", "READY")}</span>
          {(["eco", "balanced", "quality"] as TokenMode[]).map((mode) => (
            <button
              key={mode}
              className={settings.tokenMode === mode ? "pill active" : "pill"}
              onClick={() => updateSettings({ tokenMode: mode })}
              type="button"
              title={
                mode === "eco"
                  ? t(lang, "ใช้ Token น้อยที่สุด เหมาะกับการลองไอเดีย", "Uses the fewest tokens, good for trying ideas")
                  : mode === "balanced"
                    ? t(lang, "สมดุลระหว่างความเร็วกับคุณภาพ", "Balances speed and quality")
                    : t(lang, "ใช้โมเดลแรงขึ้น งานละเอียดขึ้น", "Uses stronger models for more detail")
              }
            >
              {mode === "eco"
                ? t(lang, "ประหยัด", "Eco")
                : mode === "balanced"
                  ? t(lang, "สมดุล", "Balanced")
                  : t(lang, "คุณภาพ", "Quality")}
            </button>
          ))}
        </div>
        <div className="top-actions">
          <StudioStatusBadge
            lang={lang}
            connected={Boolean(bridgeHealth?.studioConnected && bridgePrefs.token)}
            bridgeUp={Boolean(bridgeHealth?.ok)}
          />
          <button
            className="icon-btn connect-btn"
            type="button"
            onClick={() => setConnectOpen(true)}
            title={t(lang, "ตั้งค่าปลั๊กอินและสะพาน เพื่อส่งแมพเข้า Roblox Studio", "Set up the plugin and bridge so maps can be pushed into Roblox Studio")}
          >
            {t(lang, "เชื่อม Roblox Studio", "Connect Roblox Studio")}
          </button>
          <ConnectGear onClick={() => setConnectOpen(true)} />
          {bridgeHealth?.studioConnected ? (
            <button
              className="primary push-btn"
              type="button"
              onClick={pushToStudio}
              disabled={pushing || !artifacts}
              title={t(lang, "ส่งแมพ โมเดล แสง และสคริปต์ของรอบนี้เข้า Roblox Studio", "Push this run's map, models, lighting, and scripts into Roblox Studio")}
            >
              {pushing ? t(lang, "กำลังส่ง...", "Pushing...") : t(lang, "ส่งเข้า Roblox Studio ทันที", "Push to Roblox Studio")}
            </button>
          ) : null}
          <button className="icon-btn" type="button" onClick={() => updateSettings({ lang: lang === "th" ? "en" : "th" })}>
            {lang === "th" ? "EN" : "TH"}
          </button>
          <button
            className="icon-btn"
            type="button"
            onClick={() => setSettingsOpen(true)}
            title={t(lang, "เลือกผู้ให้บริการ AI ใส่คีย์ และตั้งงบ Token", "Choose an AI provider, add a key, and set the token budget")}
          >
            <Settings2 size={16} />
            {t(lang, "ตั้งค่า AI", "AI settings")}
          </button>
          <button className="icon-btn" type="button" onClick={() => setHelpOpen(true)} title={t(lang, "อธิบายว่าแต่ละส่วนทำอะไร", "Explains what each part does")}>
            {t(lang, "? ปุ่มนี้ทำอะไร", "? What does this do")}
          </button>
        </div>
      </header>

      <div className="step-strip" aria-label={t(lang, "ขั้นตอนใช้งาน", "How to use")}>
        <span className={guideStep === 1 ? "on" : ""}>1. {t(lang, "พิมพ์ไอเดียแมพ", "Type a map idea")}</span>
        <b>→</b>
        <span className={guideStep === 2 ? "on" : ""}>2. {t(lang, "กดรันทีม AI", "Run the AI team")}</span>
        <b>→</b>
        <span className={guideStep === 3 ? "on" : ""}>3. {t(lang, "กดส่งเข้า Roblox Studio", "Push into Roblox Studio")}</span>
      </div>

      <div className="workspace">
        <aside className="rail left">
          <section className="activity-mirror">
            <h3>{t(lang, "กำลังทำงานอยู่ตอนนี้", "Running right now")}</h3>
            <p className="stat-title">{overallStatus}</p>
            {activeAgents.length === 0 ? (
              <p className="muted">{t(lang, "ยังไม่มีเอเจนต์ที่กำลังทำ", "No agent is working")}</p>
            ) : (
              activeAgents.map((id) => (
                <p key={id} className="now-line"><i />{lang === "th" ? AGENT_META[id].titleTh : AGENT_META[id].titleEn} — {lang === "th" ? AGENT_META[id].doingTh : AGENT_META[id].doingEn}</p>
              ))
            )}
            <div className="chip-row">
              <span className="chip">{providerChip}</span>
              <span className="chip">{tokenChip}</span>
              <span className="chip">{studioChip}</span>
            </div>
          </section>
          <section>
            <h3>{t(lang, "โปรเจกต์", "Project")}</h3>
            <p className="stat-title">{artifacts?.title || t(lang, "ยังไม่มีแมพ", "No map yet")}</p>
            <p className="muted">{t(lang, "Roblox Studio · แมพ / โมเดล / VFX / Luau", "Roblox Studio · map / models / VFX / Luau")}</p>
          </section>
          <section>
            <h3>{t(lang, "เซสชันและ Token", "Session & tokens")}</h3>
            <div className="meter">
              <span>context {usage.contextPct}%</span>
              <i style={{ width: `${usage.contextPct}%` }} />
            </div>
            <ul className="stats">
              <li><span>{t(lang, "ใช้ไป", "Used")}</span><b>{usage.tokensIn + usage.tokensOut}</b></li>
              <li><span>{t(lang, "ประหยัด", "Saved")}</span><b>{savedPercent(usage.tokensIn + usage.tokensOut, usage.tokensSaved)}%</b></li>
              <li><span>{t(lang, "งบสูงสุด", "Budget")}</span><b>{settings.tokenBudget}</b></li>
              <li><span>{t(lang, "ค่าใช้จ่าย", "Cost")}</span><b>${usage.costUsd.toFixed(2)}</b></li>
            </ul>
          </section>
          <section>
            <h3>{t(lang, "ผู้ให้บริการ", "Providers")}</h3>
            <p className="chip">{settings.global.provider} · {settings.global.model}</p>
            <p className="muted">{live ? t(lang, "มีคีย์ในเครื่องนี้", "Keys stay in this browser") : t(lang, "ยังไม่มีคีย์ ใช้โหมดจำลอง", "No key yet, demo mode is on")}</p>
          </section>
          <details className="agent-toggles">
            <summary>{t(lang, "เปิด/ปิดเอเจนต์ เพื่อประหยัด Token", "Turn agents on or off to save tokens")}</summary>
            <div className="toggle-list">
              {AGENT_ORDER.map((id) => (
                <label key={id} title={lang === "th" ? AGENT_META[id].shortTh : AGENT_META[id].shortEn}>
                  <input
                    type="checkbox"
                    checked={settings.enabled[id]}
                    onChange={(e) =>
                      updateSettings({ enabled: { ...settings.enabled, [id]: e.target.checked } })
                    }
                  />
                  {lang === "th" ? AGENT_META[id].titleTh : AGENT_META[id].titleEn}
                </label>
              ))}
            </div>
          </details>
        </aside>

        <section className="console">
          <div className="panel-head">
            <h2>{t(lang, "คำสั่ง / Prompt", "Prompt console")}</h2>
            <span className="muted">{t(lang, "ใส่พรอมต์แล้วรันได้ทันที", "Type a prompt and run")}</span>
          </div>
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={t(lang, "เช่น แมพ Obby แฟนตาซีลอยฟ้า + เอฟเฟกแสงเวทมนตร์", "e.g. Floating fantasy Obby with magic lights")}
          />
          <div className="templates">
            {TEMPLATES.map((tpl) => (
              <button key={tpl.id} type="button" onClick={() => setPrompt(lang === "th" ? tpl.th : tpl.en)}>
                {lang === "th" ? tpl.th : tpl.en}
              </button>
            ))}
          </div>
          <div className="run-row">
            <button
              className="primary"
              type="button"
              onClick={runWorkflow}
              disabled={running}
              title={t(lang, "ให้ทีม AI สร้างแมพ โมเดล แสง และสคริปต์จากไอเดียนี้", "Ask the AI team to build the map, models, lighting, and scripts from this idea")}
            >
              <Play size={15} />
              {t(lang, "รันทีม AI", "Run AI team")}
            </button>
            <button type="button" onClick={togglePause} disabled={!running}>
              <Pause size={15} />
              {paused ? t(lang, "ทำต่อ", "Resume") : t(lang, "พัก", "Pause")}
            </button>
            <button type="button" onClick={stopRun} disabled={!running}>
              <Square size={15} />
              {t(lang, "หยุด", "Stop")}
            </button>
          </div>
          {waitingGate ? (
            <button className="gate-wait" type="button" onClick={() => gateRef.current?.()}>
              {t(lang, `ยืนยันเกต ${waitingGate} เพื่อไปต่อ`, `Confirm gate ${waitingGate} to continue`)}
            </button>
          ) : null}
          <div className="reports">
            <h3>{t(lang, "รายงานเอเจนต์", "Agent reports")}</h3>
            {reports.length === 0 ? (
              <p className="muted">{t(lang, "ยังไม่มีรายงาน โหมดจำลองพร้อมรันโดยไม่ต้องใส่คีย์", "No reports yet. Demo mode runs without keys.")}</p>
            ) : (
              reports.map((r) => (
                <article key={r.id}>
                  <header>
                    <b>{lang === "th" ? AGENT_META[r.id].titleTh : AGENT_META[r.id].titleEn}</b>
                    <small>{r.provider} · {r.tokensIn + r.tokensOut} tok{r.cached ? " · cache" : ""}</small>
                  </header>
                  <p>{r.summary}</p>
                </article>
              ))
            )}
          </div>
        </section>

        <section className="center">
          <div className={`activity-banner ${running ? "busy" : artifacts ? "done" : ""}`}>
            <div>
              <small>{t(lang, "กำลังทำงานอยู่ตอนนี้", "Running right now")}</small>
              <strong>{overallStatus}</strong>
            </div>
            <div className="activity-now">
              {activeAgents.length === 0 ? (
                <span>{artifacts ? t(lang, "ทีม AI ทำงานครบแล้ว พร้อมส่งเข้า Roblox Studio", "The AI team finished. Ready to push into Roblox Studio.") : t(lang, "พิมพ์ไอเดีย แล้วกดรันทีม AI", "Type an idea, then run the AI team.")}</span>
              ) : (
                activeAgents.map((id) => (
                  <span key={id} className="now-line"><i />{lang === "th" ? AGENT_META[id].titleTh : AGENT_META[id].titleEn} — {lang === "th" ? AGENT_META[id].doingTh : AGENT_META[id].doingEn}</span>
                ))
              )}
            </div>
            <div className="chip-row">
              <span className="chip">{providerChip}</span>
              <span className="chip">{tokenChip}</span>
              <span className="chip">{studioChip}</span>
            </div>
          </div>
          <div className="panel-head">
            <h2>{t(lang, "ทีม AI ทำอะไรอยู่", "What the AI team is doing")}</h2>
            <div className="legend">
              <span className="lg running">{t(lang, "กำลังทำ", "Running")}</span>
              <span className="lg done">{t(lang, "เสร็จแล้ว", "Done")}</span>
              <span className="lg idle">{t(lang, "ยังไม่ได้ทำ", "Idle")}</span>
              <span className="lg error">{t(lang, "มีปัญหา", "Issue")}</span>
              <span className="lg waiting">{t(lang, "รอคุณ", "Waiting")}</span>
            </div>
          </div>
          <FlowBoard
            lang={lang}
            statuses={statuses}
            enabled={settings.enabled}
            selected={selected}
            onSelect={setSelected}
          />
          <div className="handoffs">
            {AGENT_ORDER.slice(0, 4).map((id) => (
              <article key={id} className={`handoff status-${statuses[id]}`}>
                <small>{lang === "th" ? AGENT_META[id].titleTh : AGENT_META[id].titleEn}</small>
                <p>{outputs[id]?.summary || t(lang, "รอส่งมอบงาน", "Waiting for handoff")}</p>
              </article>
            ))}
          </div>
          <div className="output-tabs">
            {([
              ["preview", t(lang, "พรีวิวแมพ 3D", "3D map preview")],
              ["scripts", t(lang, "สคริปต์ Luau", "Luau scripts")],
              ["assets", t(lang, "โมเดลและ VFX", "Models & VFX")],
              ["export", t(lang, "ส่งออก Studio", "Export to Studio")],
            ] as const).map(([id, label]) => (
              <button key={id} className={tab === id ? "active" : ""} type="button" onClick={() => setTab(id)}>
                {label}
              </button>
            ))}
          </div>
          <div className="output-body">
            {tab === "preview" ? <MapPreview map={artifacts?.map ?? null} /> : null}
            {tab === "scripts" ? (
              artifacts ? (
                <div className="script-view">
                  <div className="script-list">
                    {artifacts.scripts.map((s, i) => (
                      <button key={s.name} className={scriptPick === i ? "active" : ""} type="button" onClick={() => setScriptPick(i)}>
                        {s.className} · {s.name}
                      </button>
                    ))}
                  </div>
                  <pre>{artifacts.scripts[scriptPick]?.source}</pre>
                  <div className="run-row">
                    <button type="button" onClick={() => navigator.clipboard.writeText(artifacts.scripts[scriptPick]?.source || "")}>
                      {t(lang, "คัดลอก", "Copy")}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        download(
                          `${artifacts.scripts[scriptPick]?.name || "script"}.lua`,
                          artifacts.scripts[scriptPick]?.source || "",
                          "text/plain",
                        )
                      }
                    >
                      <Download size={14} />
                      {t(lang, "ดาวน์โหลด", "Download")}
                    </button>
                  </div>
                </div>
              ) : (
                <p className="muted pad">{t(lang, "ยังไม่มีสคริปต์", "No scripts yet")}</p>
              )
            ) : null}
            {tab === "assets" ? (
              artifacts ? (
                <div className="asset-view">
                  <p>{artifacts.model3dNote}</p>
                  {artifacts.model3dUrl ? (
                    <p>
                      <a href={artifacts.model3dUrl} target="_blank" rel="noreferrer">
                        {t(lang, "เปิดไฟล์โมเดล 3D", "Open 3D model file")}
                      </a>
                    </p>
                  ) : null}
                  <h4>{t(lang, "สคริปต์สร้างโมเดล", "Model builder script")}</h4>
                  <pre>{artifacts.modelScript}</pre>
                  <h4>VFX / Lighting</h4>
                  <pre>{artifacts.vfxScript}</pre>
                </div>
              ) : (
                <p className="muted pad">{t(lang, "ยังไม่มีแอสเซ็ต", "No assets yet")}</p>
              )
            ) : null}
            {tab === "export" ? (
              artifacts ? (
                <div className="export-view">
                  <p>
                    {t(
                      lang,
                      "ดาวน์โหลด .rbxmx แล้วลากเข้า Roblox Studio หรือวางสคริปต์ใน Command Bar",
                      "Download the .rbxmx and drag it into Roblox Studio, or paste the Command Bar script.",
                    )}
                  </p>
                  <div className="run-row">
                    <button
                      className="primary"
                      type="button"
                      onClick={pushToStudio}
                      disabled={pushing}
                      title={t(lang, "ส่งงานรอบนี้เข้า Roblox Studio ผ่านปลั๊กอิน", "Send this run into Roblox Studio through the plugin")}
                    >
                      {pushing ? t(lang, "กำลังส่ง...", "Pushing...") : t(lang, "ส่งเข้า Roblox Studio ทันที", "Push to Roblox Studio")}
                    </button>
                    <button
                      type="button"
                      onClick={() => download(`${artifacts.map.name}.rbxmx`, artifacts.rbxmx, "application/xml")}
                      title={t(lang, "ดาวน์โหลดไฟล์แมพ แล้วลากเข้า Roblox Studio เอง", "Download the map file and drag it into Roblox Studio yourself")}
                    >
                      <Download size={15} />
                      {t(lang, "ดาวน์โหลด .rbxmx", "Download .rbxmx")}
                    </button>
                    <button
                      type="button"
                      onClick={() => download(`${artifacts.map.name}-commandbar.lua`, artifacts.commandBar, "text/plain")}
                      title={t(lang, "ดาวน์โหลดสคริปต์สำหรับวางใน Command Bar ของ Studio", "Download a script to paste into the Studio Command Bar")}
                    >
                      {t(lang, "ดาวน์โหลด Command Bar", "Download Command Bar")}
                    </button>
                    <button type="button" onClick={() => navigator.clipboard.writeText(artifacts.commandBar)}>
                      {t(lang, "คัดลอก Command Bar", "Copy Command Bar")}
                    </button>
                  </div>
                  {syncNote ? <p className="sync-note">{syncNote}</p> : null}
                  <pre>{artifacts.commandBar.slice(0, 1800)}...</pre>
                </div>
              ) : (
                <p className="muted pad">{t(lang, "รันเวิร์กโฟลว์ก่อนส่งออก", "Run the workflow before exporting")}</p>
              )
            ) : null}
          </div>
        </section>

        <aside className="rail right">
          <section>
            <h3>{t(lang, "กำลังทำงาน", "Active agents")}</h3>
            {AGENT_ORDER.filter((id) => statuses[id] === "running" || statuses[id] === "waiting").length === 0 ? (
              <p className="muted">{t(lang, "ยังไม่มีเอเจนต์ที่กำลังทำ", "No agent is running")}</p>
            ) : (
              AGENT_ORDER.filter((id) => statuses[id] === "running" || statuses[id] === "waiting").map((id) => (
                <p key={id} className="chip live">{lang === "th" ? AGENT_META[id].titleTh : AGENT_META[id].titleEn}</p>
              ))
            )}
          </section>
          <section>
            <h3>{t(lang, "ตรวจโหนด", "Node inspector")}</h3>
            {selected && selectedMeta && selectedCfg ? (
              <div className="inspect">
                <strong>{lang === "th" ? selectedMeta.titleTh : selectedMeta.titleEn}</strong>
                <p>{lang === "th" ? selectedMeta.roleTh : selectedMeta.roleEn}</p>
                <p className="muted">{selectedCfg.provider} · {selectedCfg.model}</p>
                <p className="muted">{t(lang, "งบ Token", "Token budget")}: {selectedMeta.budget[settings.tokenMode]}</p>
                <details>
                  <summary>System prompt</summary>
                  <pre>{SYSTEM_PROMPTS[selected]}</pre>
                </details>
                {selectedOut ? <pre>{compactJson(selectedOut.json)}</pre> : <p className="muted">{t(lang, "ยังไม่มีผลลัพธ์", "No output yet")}</p>}
              </div>
            ) : null}
          </section>
          <section>
            <h3>{t(lang, "คำถาม / ผลงาน", "Questions & artifacts")}</h3>
            {artifacts ? (
              <ul className="stats">
                <li><span>{t(lang, "พาร์ต", "Parts")}</span><b>{artifacts.qa.partCount}</b></li>
                <li><span>{t(lang, "สคริปต์", "Scripts")}</span><b>{artifacts.qa.scriptCount}</b></li>
                <li><span>QA</span><b>{artifacts.qa.ok ? "PASS" : "CHECK"}</b></li>
              </ul>
            ) : (
              <p className="muted">{t(lang, "ผลงานจะโผล่หลังรัน", "Artifacts appear after a run")}</p>
            )}
          </section>
          <section>
            <h3>{t(lang, "ข้อผิดพลาด", "Errors")}</h3>
            {errors.length === 0 && (!artifacts || artifacts.qa.ok) ? (
              <p className="muted">{t(lang, "ไม่มีข้อผิดพลาด", "No errors")}</p>
            ) : (
              <ul className="error-list">
                {errors.map((e) => <li key={e}>{e}</li>)}
                {artifacts?.qa.issues.map((e) => <li key={e}>{e}</li>)}
              </ul>
            )}
          </section>
          <section className="timeline">
            <h3>{t(lang, "ไทม์ไลน์สด", "Live timeline")}</h3>
            {timeline.map((ev) => (
              <article key={ev.id}>
                <small>{new Date(ev.at).toLocaleTimeString()}</small>
                <p>{ev.text}</p>
              </article>
            ))}
          </section>
        </aside>
      </div>

      {settingsOpen ? (
        <SettingsModal
          settings={settings}
          onClose={() => setSettingsOpen(false)}
          onChange={setSettings}
        />
      ) : null}

      <StudioConnectModal
        lang={lang}
        open={connectOpen}
        prefs={bridgePrefs}
        health={bridgeHealth}
        onClose={() => setConnectOpen(false)}
        onPrefs={setBridgePrefs}
        onTest={testBridge}
        testing={testingBridge}
        testNote={bridgeNote}
      />

      {syncNote ? <div className="sync-toast">{syncNote}</div> : null}

      {helpOpen ? (
        <div className="modal-back" onClick={() => setHelpOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <header>
              <h2>{t(lang, "ปุ่มนี้ทำอะไร", "What does this do?")}</h2>
              <button type="button" onClick={() => setHelpOpen(false)}>×</button>
            </header>
            <ul className="help-list">
              <li><b>{t(lang, "ช่องไอเดีย", "Idea box")}</b> {t(lang, "พิมพ์ว่าอยากได้แมพแบบไหน เช่น Obby หรือเมืองนีออน", "Type the kind of map you want, such as an Obby or a neon city.")}</li>
              <li><b>{t(lang, "รันทีม AI", "Run AI team")}</b> {t(lang, "ให้เอเจนต์ช่วยกันสร้างแมพ โมเดล แสง และโค้ด", "Lets the agents build the map, models, lighting, and code together.")}</li>
              <li><b>{t(lang, "โหมดประหยัด Token", "Token saver")}</b> {t(lang, "เลือกว่าจะใช้ AI น้อย กลาง หรือละเอียด", "Choose low, medium, or detailed AI usage.")}</li>
              <li><b>{t(lang, "โหมดจำลอง / AI จริง", "Simulation / real AI")}</b> {t(lang, "ถ้ายังไม่ใส่คีย์ จะใช้โหมดจำลองฟรี ถ้าใส่คีย์แล้วจะเรียก AI จริง", "Without a key the app uses free simulation. With a key it calls a real AI.")}</li>
              <li><b>{t(lang, "ตั้งค่า AI", "AI settings")}</b> {t(lang, "เลือกผู้ให้บริการ เช่น Gemini, Groq หรือ Codex และใส่คีย์", "Choose a provider such as Gemini, Groq, or Codex and add a key.")}</li>
              <li><b>{t(lang, "เชื่อม Roblox Studio", "Connect Roblox Studio")}</b> {t(lang, "ติดตั้งปลั๊กอินและเปิดสะพานบนเครื่อง เพื่อส่งงานเข้า Studio", "Install the plugin and start the local bridge so work can be sent into Studio.")}</li>
              <li><b>{t(lang, "ส่งเข้า Roblox Studio ทันที", "Push to Roblox Studio")}</b> {t(lang, "ส่งแมพ โมเดล แสง และสคริปต์ของรอบล่าสุดเข้า Studio", "Sends the latest map, models, lighting, and scripts into Studio.")}</li>
              <li><b>{t(lang, "ดาวน์โหลด .rbxmx", "Download .rbxmx")}</b> {t(lang, "ทางสำรอง ถ้ายังไม่เชื่อม Studio ให้ดาวน์โหลดไฟล์แล้วลากเข้าไปเอง", "Fallback: download the file and drag it into Studio yourself.")}</li>
              <li><b>{t(lang, "แผนผังทีม AI", "AI team map")}</b> {t(lang, "แต่ละกล่องคือหน้าที่หนึ่งอย่าง กดเพื่อดูรายละเอียด", "Each box is one job. Click it to see details.")}</li>
            </ul>
          </div>
        </div>
      ) : null}

      <footer className="bottombar">
        <span><Boxes size={14} /> {t(lang, "ลาก .rbxmx เข้า Roblox Studio ได้ทันที", "Drag the .rbxmx straight into Roblox Studio")}</span>
        <span><Sparkles size={14} /> {t(lang, "ส่งต่อกันด้วย JSON สั้นเพื่อประหยัด Token", "Agents hand off compact JSON to save tokens")}</span>
      </footer>
    </div>
  );
}

async function runLive(
  agent: AgentId,
  cfg: ProviderConfig,
  prompt: string,
  handoff: Record<string, unknown>,
  mode: TokenMode,
): Promise<AgentOutput> {
  const user = agentUserPayload(agent, prompt, handoff, mode);
  const result = await callModel({
    config: cfg,
    system: SYSTEM_PROMPTS[agent],
    user,
    maxTokens: AGENT_META[agent].budget[mode],
  });
  const json = parseModelJson(result.text);
  return {
    summary: summarizeLive(agent, json, "th"),
    json,
    tokensIn: result.tokensIn || estimateTokens(user),
    tokensOut: result.tokensOut || estimateTokens(result.text),
    provider: cfg.provider,
    model: cfg.model,
  };
}

function SettingsModal({
  settings,
  onClose,
  onChange,
}: {
  settings: AppSettings;
  onClose: () => void;
  onChange: (next: AppSettings) => void;
}) {
  const lang = settings.lang;
  const [draft, setDraft] = useState(settings);
  const provider = PROVIDERS.find((p) => p.id === draft.global.provider) ?? PROVIDERS[0];

  function setGlobal(patch: Partial<ProviderConfig>) {
    setDraft({ ...draft, global: { ...draft.global, ...patch } });
  }

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>{t(lang, "ตั้งค่าผู้ให้บริการ AI", "AI provider settings")}</h2>
          <button type="button" onClick={onClose}>×</button>
        </header>
        <p className="muted">
          {t(
            lang,
            "คีย์เก็บใน localStorage ของเบราว์เซอร์ และส่งผ่านพร็อกซีของแอปเพื่อเลี่ยง CORS ไม่ถูกบันทึกบนเซิร์ฟเวอร์",
            "Keys stay in this browser's localStorage and are proxied by the app to avoid CORS. They are never stored on the server.",
          )}
        </p>
        <label>
          {t(lang, "ผู้ให้บริการหลัก", "Global provider")}
          <select
            value={draft.global.provider}
            onChange={(e) => {
              const id = e.target.value as ProviderId;
              const meta = PROVIDERS.find((p) => p.id === id);
              setGlobal({ provider: id, model: meta?.models[0] || "custom" });
            }}
          >
            {PROVIDERS.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
        <label>
          {t(lang, "โมเดล", "Model")}
          <select value={draft.global.model} onChange={(e) => setGlobal({ model: e.target.value })}>
            {provider.models.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
        </label>
        <label>
          {t(lang, "รหัสโมเดลเอง", "Custom model ID")}
          <input value={draft.global.model} onChange={(e) => setGlobal({ model: e.target.value })} />
        </label>
        <label>
          API key
          <input
            type="password"
            value={draft.global.apiKey}
            placeholder={provider.keyHint}
            onChange={(e) => setGlobal({ apiKey: e.target.value })}
          />
        </label>
        {draft.global.provider === "custom" ? (
          <label>
            Base URL
            <input value={draft.global.baseUrl} onChange={(e) => setGlobal({ baseUrl: e.target.value })} />
          </label>
        ) : null}
        <div className="modal-grid">
          <label>
            Meshy AI key
            <input type="password" value={draft.meshyKey} onChange={(e) => setDraft({ ...draft, meshyKey: e.target.value })} />
          </label>
          <label>
            Tripo3D key
            <input type="password" value={draft.tripoKey} onChange={(e) => setDraft({ ...draft, tripoKey: e.target.value })} />
          </label>
        </div>
        <label>
          {t(lang, "โมเดล 3D", "3D model AI")}
          <select
            value={draft.prefer3d}
            onChange={(e) => setDraft({ ...draft, prefer3d: e.target.value as AppSettings["prefer3d"] })}
          >
            <option value="auto">Auto</option>
            <option value="procedural">Procedural only</option>
            <option value="meshy">Meshy AI</option>
            <option value="tripo">Tripo3D</option>
          </select>
        </label>
        <label>
          {t(lang, "งบ Token ต่อรอบ", "Token budget per run")}
          <input
            type="number"
            min={800}
            max={40000}
            value={draft.tokenBudget}
            onChange={(e) => setDraft({ ...draft, tokenBudget: Number(e.target.value) || 6000 })}
          />
        </label>
        <label className="check">
          <input type="checkbox" checked={draft.cacheEnabled} onChange={(e) => setDraft({ ...draft, cacheEnabled: e.target.checked })} />
          {t(lang, "แคชพรอมต์/ขั้นตอน", "Cache prompts and steps")}
        </label>
        <label className="check">
          <input type="checkbox" checked={draft.gatePause} onChange={(e) => setDraft({ ...draft, gatePause: e.target.checked })} />
          {t(lang, "หยุดรอคุณที่เกต G0 G1 G2", "Pause for you at gates G0 G1 G2")}
        </label>
        <label className="check">
          <input type="checkbox" checked={draft.demoForced} onChange={(e) => setDraft({ ...draft, demoForced: e.target.checked })} />
          {t(lang, "บังคับโหมดจำลอง", "Force demo mode")}
        </label>
        <h3>{t(lang, "เลือกโมเดลรายเอเจนต์", "Per-agent model routing")}</h3>
        <div className="per-agent">
          {AGENT_ORDER.map((id) => {
            const current = draft.perAgent[id];
            return (
              <label key={id}>
                {lang === "th" ? AGENT_META[id].titleTh : AGENT_META[id].titleEn}
                <select
                  value={current?.provider ?? "inherit"}
                  onChange={(e) => {
                    const value = e.target.value;
                    const next = { ...draft.perAgent };
                    if (value === "inherit") delete next[id];
                    else {
                      const pid = value as ProviderId;
                      next[id] = {
                        provider: pid,
                        model: routeModel(id, draft.tokenMode, pid),
                        apiKey: draft.global.apiKey,
                        baseUrl: draft.global.baseUrl,
                      };
                    }
                    setDraft({ ...draft, perAgent: next });
                  }}
                >
                  <option value="inherit">{t(lang, "ใช้ค่าหลัก + จัดเส้นทางอัตโนมัติ", "Inherit + smart routing")}</option>
                  {PROVIDERS.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </label>
            );
          })}
        </div>
        <div className="run-row">
          <button
            className="primary"
            type="button"
            onClick={() => {
              onChange(draft);
              onClose();
            }}
          >
            {t(lang, "บันทึก", "Save")}
          </button>
        </div>
      </div>
    </div>
  );
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
