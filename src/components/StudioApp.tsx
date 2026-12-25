"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import BotAssistant, { type BotAssistantHandle } from "./BotAssistant";
import {
  useBridgeHealth,
  useBridgePrefs,
} from "./StudioConnect";
import {
  AGENT_META,
  AGENT_ORDER,
  PROVIDERS,
  SYSTEM_PROMPTS,
  TEMPLATES,
  applyGrokCodexCoop,
  defaultSettings,
  isFreeProvider,
  keyForProvider,
  providerBadge,
  routeModel,
  t,
  withProviderKey,
} from "@/lib/catalog";
import { call3d, callModel } from "@/lib/clientAi";
import {
  agentUserPayload,
  assembleArtifacts,
  demoOutput,
  parseModelJson,
  resolveProvider,
  summarizeLive,
} from "@/lib/pipeline";
import { cleanBotName, loadBotPrefs, saveBotPrefs, type BotSpeed } from "@/lib/botVoice";
import { loadSettings, readCache, saveSettings, writeCache } from "@/lib/storage";
import {
  buildStudioBundle,
  fetchHealth,
  isLocalApp,
  localHealth,
  pushBundle,
  pushLocalFallback,
  waitForAck,
} from "@/lib/studioSync";
import {
  isBinaryRobloxFile,
  mergeGeneratedIntoMap,
  parseRobloxXml,
  type ParsedRobloxMap,
} from "@/lib/robloxXml";
import {
  compactJson,
  emptyUsage,
  estimateCost,
  estimateTokens,
  hashKey,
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
  const [, setSelected] = useState<AgentId | null>("director");
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [waitingGate, setWaitingGate] = useState<string | null>(null);
  const [artifacts, setArtifacts] = useState<ArtifactBundle | null>(null);
  const [uploadedMap, setUploadedMap] = useState<(ParsedRobloxMap & { fileName: string }) | null>(null);
  const [mergedFile, setMergedFile] = useState<{ name: string; xml: string } | null>(null);
  const [uploadNote, setUploadNote] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [usage, setUsage] = useState<UsageTotals>(emptyUsage);
  const [errors, setErrors] = useState<string[]>([]);
  const [timeline, setTimeline] = useState<TimelineEvent[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [bridgePrefs, setBridgePrefs] = useBridgePrefs();
  const bridgeHealth = useBridgeHealth(bridgePrefs);
  const [testingBridge, setTestingBridge] = useState(false);
  const [bridgeNote, setBridgeNote] = useState("");
  const [pushing, setPushing] = useState(false);
  const [syncNote, setSyncNote] = useState("");
  const [botName, setBotName] = useState("NOVA");
  const [prefsEpoch, setPrefsEpoch] = useState(0);
  const [connectSheet, setConnectSheet] = useState(false);
  const [exportMenu, setExportMenu] = useState(false);
  const [bridgeUp, setBridgeUp] = useState(false);
  const botRef = useRef<BotAssistantHandle>(null);
  const pausedRef = useRef(false);
  const stopRef = useRef(false);
  const gateRef = useRef<(() => void) | null>(null);

  const lang = settings.lang;
  const studioConnected = Boolean(bridgeHealth?.ok || bridgeUp);

  useEffect(() => {
    setSettings(loadSettings());
    setBotName(loadBotPrefs().name);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (hydrated) saveSettings(settings);
  }, [settings, hydrated]);

  useEffect(() => {
    if (!settingsOpen && !connectSheet) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setSettingsOpen(false);
      setConnectSheet(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [settingsOpen, connectSheet]);

  useEffect(() => {
    setBridgeUp(Boolean(bridgeHealth?.ok));
  }, [bridgeHealth]);

  useEffect(() => {
    if (!connectSheet || !bridgeHealth?.ok) return;
    setConnectSheet(false);
    void botRef.current?.speakLine(
      lang === "th" ? "เชื่อมต่อ Roblox Studio เรียบร้อยแล้วค่ะ" : "Roblox Studio is connected.",
    );
    if (artifacts && bridgePrefs.token.trim()) void pushToStudio();
    else if (artifacts) {
      setSyncNote(
        lang === "th"
          ? "เชื่อมต่อแล้ว วาง Sync Token ในตั้งค่า แล้วกดส่งเข้า Roblox Studio"
          : "Connected. Paste the Sync Token in Settings, then send the map to Roblox Studio.",
      );
    }
    // Speak once when the bridge appears while the connect sheet is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connectSheet, bridgeHealth?.ok]);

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
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      if (next.coopPreset && patch.tokenMode) return applyGrokCodexCoop(next);
      return next;
    });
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

  async function runWorkflow(promptOverride?: string) {
    const jobPrompt = (promptOverride ?? prompt).trim();
    if (!jobPrompt || running) return;
    if (promptOverride) setPrompt(promptOverride);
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
    let handoff: Record<string, unknown> = {
      prompt: jobPrompt.slice(0, 240),
      existingMap: uploadedMap?.summary ?? null,
    };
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
          compactJson({ agent, prompt: jobPrompt, mode: settings.tokenMode, provider: cfg.provider, model: cfg.model, handoff }),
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
          output = demoOutput(agent, jobPrompt, lang, handoff);
          if (cfg.provider !== "demo" && agent !== "packager") {
            try {
              const liveOut = await runLive(agent, cfg, jobPrompt, handoff, settings.tokenMode);
              output = liveOut;
            } catch (err) {
              const msg = err instanceof Error ? err.message : "live_failed";
              setErrors((e) => [...e, `${AGENT_META[agent].titleTh}: ${msg}`]);
              output = { ...output, summary: `${output.summary} · fallback demo` };
            }
          }
        } else {
          try {
            output = await runLive(agent, cfg, jobPrompt, handoff, settings.tokenMode);
          } catch (err) {
            const msg = err instanceof Error ? err.message : "live_failed";
            setErrors((e) => [...e, `${AGENT_META[agent].titleTh}: ${msg}`]);
            setStatuses((s) => ({ ...s, [agent]: "error" }));
            output = demoOutput(agent, jobPrompt, lang, handoff);
            output.summary = `${output.summary} · ${t(lang, "ใช้ผลจำลองแทน", "used demo fallback")}`;
          }
        }

        if (settings.cacheEnabled && !output.cached) {
          writeCache(cacheKey, compactJson(output.json));
        }

        const naive = estimateTokens(jobPrompt) * 6 + 400;
        tokensSaved += Math.max(0, naive - (output.tokensIn + output.tokensOut));
        tokensIn += output.tokensIn;
        tokensOut += output.tokensOut;
        cost += estimateCost(output.tokensIn + output.tokensOut, isFreeProvider(output.provider), output.provider);

        nextOutputs[agent] = output;
        setOutputs({ ...nextOutputs });
        handoff = { ...output.json, from: agent, existingMap: uploadedMap?.summary ?? null };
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
              model3dUrl = await call3d({ vendor, apiKey: key, prompt: jobPrompt.slice(0, 200) });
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
        const bundle = assembleArtifacts(jobPrompt, lang, nextOutputs, model3dUrl, model3dNote);
        if (!settings.enabled.qa) {
          bundle.qa.issues.push(t(lang, "ข้าม QA ตามที่ปิดโหนด", "QA was skipped"));
        }
        setArtifacts(bundle);
        if (uploadedMap) {
          const xml = mergeGeneratedIntoMap(uploadedMap.xml, bundle);
          const ext = uploadedMap.fileName.toLowerCase().endsWith(".rbxmx") ? "rbxmx" : "rbxlx";
          const base = uploadedMap.fileName.replace(/\.(rbxlx|rbxmx)$/i, "");
          setMergedFile({ name: `${base}-updated.${ext}`, xml });
        } else {
          setMergedFile(null);
        }
        pushEvent({
          kind: "export",
          text: uploadedMap
            ? t(lang, "รวมงาน AI เข้าไฟล์แมพแล้ว พร้อมดาวน์โหลด", "Merged the AI work into the map file. Ready to download.")
            : t(lang, "พร้อมส่งออกไฟล์แมพใหม่", "Ready to export the new map file"),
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
      setConnectSheet(true);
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

  async function onMapFile(file: File | undefined) {
    if (!file) return;
    setUploadNote("");
    const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    if (isBinaryRobloxFile(file.name, bytes)) {
      setUploadedMap(null);
      setMergedFile(null);
      setUploadNote(
        t(
          lang,
          "ไฟล์นี้เป็นแบบ Binary — ใน Roblox Studio ให้กด File → Save to File As... แล้วเลือกเป็น `.rbxlx` (XML) เพื่อให้เว็บอ่านและแก้ไขแมพให้ได้ครับ",
          "This file is binary. In Roblox Studio use File → Save to File As... and choose .rbxlx (XML) so the site can read and edit the map.",
        ),
      );
      return;
    }
    if (file.size > 8_000_000) {
      setUploadNote(t(lang, "ไฟล์ใหญ่เกิน 8 MB", "File is larger than 8 MB"));
      return;
    }
    try {
      const xml = await file.text();
      const parsed = parseRobloxXml(xml, file.name);
      setUploadedMap({ ...parsed, fileName: file.name });
      setMergedFile(null);
      setArtifacts(null);
      setOutputs({});
      setStatuses({ ...IDLE });
      setSelected("director");
      setTimeline([]);
      setErrors([]);
      setUsage(emptyUsage());
      setUploadNote("");
    } catch {
      setUploadNote(t(lang, "อ่านไฟล์แมพไม่สำเร็จ ใช้ไฟล์ .rbxlx หรือ .rbxmx แบบ XML", "Could not read the map. Use an XML .rbxlx or .rbxmx file."));
    }
  }

  function downloadUpdatedMap() {
    if (mergedFile) {
      download(mergedFile.name, mergedFile.xml, "application/xml");
      return;
    }
    if (artifacts) download(`${artifacts.map.name}.rbxmx`, artifacts.rbxmx, "application/xml");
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

  function openSettings() {
    setSettingsOpen(true);
  }

  async function connectStudio() {
    const succeed = () => {
      setBridgeUp(true);
      setConnectSheet(false);
      if (artifacts && bridgePrefs.token.trim()) void pushToStudio();
      else if (artifacts) {
        setSyncNote(
          lang === "th"
            ? "เชื่อมต่อแล้ว วาง Sync Token ในตั้งค่า แล้วกดส่งเข้า Roblox Studio"
            : "Connected. Paste the Sync Token in Settings, then send the map to Roblox Studio.",
        );
      }
      return lang === "th"
        ? "เชื่อมต่อ Roblox Studio เรียบร้อยแล้วค่ะ"
        : "Roblox Studio is connected.";
    };
    try {
      const health = await fetchHealth(bridgePrefs.url || "http://127.0.0.1:4848");
      if (health.ok) return succeed();
    } catch {
      setBridgeUp(false);
    }
    if (isLocalApp()) {
      const local = await localHealth();
      if (local?.ok) return succeed();
    }
    setBridgeUp(false);
    setConnectSheet(true);
    return lang === "th"
      ? "ยังไม่พบ Bridge ค่ะ กดเปิด Bridge และเชื่อมต่อ แล้วเปิดไฟล์ที่ดาวน์โหลดได้เลย"
      : "I could not find the Bridge yet. Tap Open Bridge and connect, then run the downloaded file.";
  }

  function downloadBridgeKit() {
    const link = document.createElement("a");
    link.href = "/studio-bridge/studio-flow-bridge.zip";
    link.download = "studio-flow-bridge.zip";
    link.click();
  }

  const botPrefs = loadBotPrefs();
  const pipeline = [
    { id: "plan", th: "วางแผน", en: "Plan", agents: ["director", "designer"] as AgentId[] },
    { id: "design", th: "ออกแบบแมพ", en: "Map design", agents: ["architect"] as AgentId[] },
    { id: "art", th: "โมเดล & เอฟเฟก", en: "Models & VFX", agents: ["modeler", "vfx"] as AgentId[] },
    { id: "code", th: "เขียนโค้ด", en: "Code", agents: ["scripter"] as AgentId[] },
    { id: "verify", th: "ตรวจสอบ", en: "Review", agents: ["qa", "packager"] as AgentId[] },
  ];
  const activeStage = pipeline.find((stage) => stage.agents.some((id) => statuses[id] === "running" || statuses[id] === "waiting"))?.id;

  function updateBotPref(patch: Partial<ReturnType<typeof loadBotPrefs>>) {
    saveBotPrefs({ ...loadBotPrefs(), ...patch, name: botName });
    setPrefsEpoch((value) => value + 1);
  }

  async function speakConnect() {
    const line = await connectStudio();
    await botRef.current?.speakLine(line);
  }

  function exportPrimary() {
    if (!artifacts) return;
    if (studioConnected) void pushToStudio();
    else downloadUpdatedMap();
  }

  return (
    <div className="site studio-shell">
      <header className="topbar">
        <div className="brand-lockup">
          <span className="brand-mark" aria-hidden />
          <strong>studio-flow</strong>
        </div>
        <div className="topbar-actions">
          <span className={`status-pill ${running ? "busy" : ""}`}>
            <i />
            {running ? t(lang, "กำลังสร้างแมป", "Building map") : t(lang, "พร้อมใช้งาน", "Ready")}
          </span>
          {running ? (
            <>
              <button className="icon-quiet" type="button" onClick={togglePause}>
                {paused ? t(lang, "ทำต่อ", "Resume") : t(lang, "พัก", "Pause")}
              </button>
              <button className="icon-quiet" type="button" onClick={stopRun}>
                {t(lang, "หยุด", "Stop")}
              </button>
            </>
          ) : null}
          {waitingGate ? (
            <button className="connect-pill" type="button" onClick={() => gateRef.current?.()}>
              {t(lang, `ยืนยัน ${waitingGate}`, `Confirm ${waitingGate}`)}
            </button>
          ) : null}
          <button className="icon-quiet" type="button" onClick={openSettings} aria-label={t(lang, "ตั้งค่า", "Settings")}>
            ⚙
          </button>
          <button
            className={`connect-pill ${studioConnected ? "on" : ""}`}
            type="button"
            onClick={() => void speakConnect()}
          >
            <i />
            {studioConnected ? t(lang, "เชื่อมต่อแล้ว", "Connected") : t(lang, "เชื่อมต่อ Roblox Studio", "Connect Roblox Studio")}
          </button>
        </div>
      </header>

      <main className="workspace-grid">
        <section className="zone zone-nova">
          <input
            ref={fileRef}
            type="file"
            accept=".rbxlx,.rbxmx,.rbxl,.rbxm,application/xml,text/xml"
            hidden
            onChange={(e) => {
              onMapFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          {uploadedMap ? (
            <div className="file-row">
              <span>{uploadedMap.fileName}</span>
              <button
                type="button"
                className="icon-quiet"
                onClick={() => {
                  setUploadedMap(null);
                  setMergedFile(null);
                  setUploadNote("");
                }}
                aria-label={t(lang, "เอาไฟล์ออก", "Remove file")}
              >
                ×
              </button>
            </div>
          ) : (
            <div
              className={`dropzone ${dragOver ? "over" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                onMapFile(e.dataTransfer.files?.[0]);
              }}
            >
              <button type="button" onClick={() => fileRef.current?.click()}>
                {t(lang, "+ วางไฟล์แมป (.rbxlx / .rbxmx)", "+ Drop map file (.rbxlx / .rbxmx)")}
              </button>
            </div>
          )}
          {uploadNote ? <p className="upload-note">{uploadNote}</p> : null}

          <BotAssistant
            ref={botRef}
            lang={lang}
            settings={settings}
            botName={botName}
            mapSummary={uploadedMap ? `${uploadedMap.fileName} ${JSON.stringify(uploadedMap.summary)}` : ""}
            prefsEpoch={prefsEpoch}
            onBotName={(name) => setBotName(cleanBotName(name))}
            onConnectCommand={connectStudio}
            onMapCommand={(nextPrompt) => {
              setPrompt(nextPrompt);
              void runWorkflow(nextPrompt);
            }}
          />
        </section>

        <section className="zone zone-pipeline" aria-label={t(lang, "ทีม AI", "AI team")}>
          <ol className="pipeline">
            {pipeline.map((stage, index) => (
              <li key={stage.id} className={activeStage === stage.id ? "active" : ""}>
                <span>{lang === "th" ? stage.th : stage.en}</span>
                {index < pipeline.length - 1 ? <b aria-hidden>→</b> : null}
              </li>
            ))}
          </ol>
        </section>

        <section className="zone zone-preview">
          <div className="viewport">
            <MapPreview map={artifacts?.map ?? null} lang={lang} />
            <p className="viewport-hint">{t(lang, "ลากเพื่อหมุน", "Drag to rotate")}</p>
          </div>
          <div className="export-bar">
            <button className="primary-export" type="button" onClick={exportPrimary} disabled={!artifacts || pushing}>
              {studioConnected
                ? t(lang, "ส่งเข้า Roblox Studio", "Send to Roblox Studio")
                : t(lang, "ดาวน์โหลดแมปที่แก้ไข", "Download edited map")}
            </button>
            <div className="export-more">
              <button
                type="button"
                className="export-caret"
                aria-expanded={exportMenu}
                aria-label={t(lang, "วิธีส่งออกแบบอื่น", "Other export options")}
                onClick={() => setExportMenu((open) => !open)}
              >
                <span className="caret" aria-hidden />
              </button>
              {exportMenu ? (
                <div className="export-menu">
                  <button
                    type="button"
                    disabled={!artifacts}
                    onClick={() => {
                      setExportMenu(false);
                      if (studioConnected) downloadUpdatedMap();
                      else void pushToStudio();
                    }}
                  >
                    {studioConnected
                      ? t(lang, "ดาวน์โหลดแมปที่แก้ไข", "Download edited map")
                      : t(lang, "ส่งเข้า Roblox Studio", "Send to Roblox Studio")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExportMenu(false);
                      setSettingsOpen(true);
                    }}
                  >
                    {t(lang, "ดูสคริปต์ Luau / VFX", "View Luau / VFX scripts")}
                  </button>
                </div>
              ) : null}
            </div>
          </div>
          {syncNote ? <p className="sync-note">{syncNote}</p> : null}
        </section>
      </main>

      {artifacts ? (
        <div className="mobile-export">
          <button className="primary-export" type="button" onClick={exportPrimary} disabled={pushing}>
            {studioConnected
              ? t(lang, "ส่งเข้า Roblox Studio", "Send to Roblox Studio")
              : t(lang, "ดาวน์โหลดแมปที่แก้ไข", "Download edited map")}
          </button>
        </div>
      ) : null}

      {settingsOpen ? (
        <div className="drawer-back" onClick={() => setSettingsOpen(false)}>
          <aside className="settings-drawer" onClick={(e) => e.stopPropagation()} aria-label={t(lang, "ตั้งค่า", "Settings")}>
            <header>
              <h2>{t(lang, "ตั้งค่า", "Settings")}</h2>
              <button className="icon-quiet" type="button" onClick={() => setSettingsOpen(false)} aria-label={t(lang, "ปิด", "Close")}>×</button>
            </header>

            <section>
              <h3>{t(lang, "ภาษา", "Language")}</h3>
              <div className="top-pills">
                <button className={lang === "th" ? "pill active" : "pill"} type="button" onClick={() => updateSettings({ lang: "th" })}>ไทย</button>
                <button className={lang === "en" ? "pill active" : "pill"} type="button" onClick={() => updateSettings({ lang: "en" })}>English</button>
              </div>
            </section>

            <section>
              <h3>{t(lang, "โหมดประหยัด Token", "Token saver")}</h3>
              <div className="top-pills">
                {(["eco", "balanced", "quality"] as TokenMode[]).map((mode) => (
                  <button
                    key={mode}
                    className={settings.tokenMode === mode ? "pill active" : "pill"}
                    onClick={() => updateSettings({ tokenMode: mode })}
                    type="button"
                  >
                    {mode === "eco" ? t(lang, "ประหยัด", "Eco") : mode === "balanced" ? t(lang, "สมดุล", "Balanced") : t(lang, "คุณภาพ", "Quality")}
                  </button>
                ))}
              </div>
              <ul className="stats">
                <li><span>{t(lang, "ใช้ไป", "Used")}</span><b>{usage.tokensIn + usage.tokensOut}</b></li>
                <li><span>{t(lang, "งบสูงสุด", "Budget")}</span><b>{settings.tokenBudget}</b></li>
              </ul>
            </section>

            <section>
              <h3>{t(lang, "เสียงและความเร็วของ NOVA", "NOVA voice and speed")}</h3>
              <label>
                {t(lang, "ความเร็วการพูด", "Speaking speed")}
                <select
                  value={String(botPrefs.speed)}
                  onChange={(e) => updateBotPref({ speed: Number(e.target.value) as BotSpeed })}
                >
                  <option value="0.9">{t(lang, "ช้าลง (0.9x)", "Slower (0.9x)")}</option>
                  <option value="1">{t(lang, "ปกติ (1.0x)", "Normal (1.0x)")}</option>
                  <option value="1.1">{t(lang, "เร็วขึ้น (1.1x)", "Faster (1.1x)")}</option>
                </select>
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={botPrefs.wakeMode}
                  onChange={(e) => updateBotPref({ wakeMode: e.target.checked })}
                />
                {t(lang, "โหมดเรียกชื่อ", "Wake-word mode")}
              </label>
            </section>

            <SettingsModal
              embedded
              settings={settings}
              onClose={() => setSettingsOpen(false)}
              onChange={setSettings}
            />

            <section>
              <h3>{t(lang, "สะพาน Roblox Studio", "Roblox Studio bridge")}</h3>
              <label>
                Bridge URL
                <input value={bridgePrefs.url} onChange={(e) => setBridgePrefs({ ...bridgePrefs, url: e.target.value })} />
              </label>
              <label>
                Sync Token
                <input
                  value={bridgePrefs.token}
                  onChange={(e) => setBridgePrefs({ ...bridgePrefs, token: e.target.value })}
                  placeholder={t(lang, "วางโทเคนจากหน้าต่าง bridge", "Paste the token from the bridge window")}
                />
              </label>
              <button type="button" onClick={() => void testBridge()} disabled={testingBridge}>
                {testingBridge ? t(lang, "กำลังทดสอบ...", "Testing...") : t(lang, "ทดสอบการเชื่อมต่อ", "Test connection")}
              </button>
              {bridgeNote ? <p className="muted">{bridgeNote}</p> : null}
            </section>

            <section>
              <h3>{t(lang, "ประวัติการรันและสคริปต์", "Run history and scripts")}</h3>
              {timeline.length ? (
                <ol className="timeline">
                  {timeline.slice(-8).map((event) => (
                    <li key={event.id}>{event.text}</li>
                  ))}
                </ol>
              ) : null}
              {reports.length === 0 ? (
                <p className="muted">{t(lang, "ยังไม่มีประวัติ", "No history yet")}</p>
              ) : (
                <div className="reports">
                  {reports.map((report) => (
                    <article key={report.id}>
                      <header>
                        <b>{lang === "th" ? AGENT_META[report.id].titleTh : AGENT_META[report.id].titleEn}</b>
                        <small>{providerBadge(report.provider)}</small>
                      </header>
                      <p>{report.summary}</p>
                    </article>
                  ))}
                </div>
              )}
              {errors.length ? (
                <ul className="error-list">
                  {errors.map((item) => <li key={item}>{item}</li>)}
                </ul>
              ) : null}
              {artifacts ? (
                <>
                  <pre>{artifacts.scripts[0]?.source || artifacts.vfxScript}</pre>
                  <pre>{artifacts.vfxScript}</pre>
                </>
              ) : null}
            </section>
          </aside>
        </div>
      ) : null}

      {connectSheet ? (
        <div className="sheet-back" onClick={() => setConnectSheet(false)}>
          <div className="bottom-sheet" onClick={(e) => e.stopPropagation()}>
            <header>
              <h2>{t(lang, "เชื่อมต่อ Roblox Studio", "Connect Roblox Studio")}</h2>
              <button className="icon-quiet" type="button" onClick={() => setConnectSheet(false)} aria-label={t(lang, "ปิด", "Close")}>×</button>
            </header>
            <p>{t(lang, "เปิด Bridge บนเครื่องนี้ แล้วระบบจะเชื่อมต่อให้อัตโนมัติ", "Start the Bridge on this computer and the app will connect automatically.")}</p>
            <button
              className="primary-export"
              type="button"
              onClick={() => {
                downloadBridgeKit();
                void speakConnect();
              }}
            >
              {t(lang, "เปิด Bridge และเชื่อมต่อ", "Open Bridge and connect")}
            </button>
          </div>
        </div>
      ) : null}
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
  embedded = false,
}: {
  settings: AppSettings;
  onClose: () => void;
  onChange: (next: AppSettings) => void;
  embedded?: boolean;
}) {
  const lang = settings.lang;
  const [draft, setDraft] = useState(settings);
  const provider = PROVIDERS.find((p) => p.id === draft.global.provider) ?? PROVIDERS[0];
  const grokKey = keyForProvider(draft, "grok");
  const openaiKey = keyForProvider(draft, "openai");

  function setGlobal(patch: Partial<ProviderConfig>) {
    const nextGlobal = { ...draft.global, ...patch };
    const providerKeys = { ...draft.providerKeys };
    if (typeof patch.apiKey === "string") providerKeys[nextGlobal.provider] = patch.apiKey;
    setDraft({ ...draft, global: nextGlobal, providerKeys, coopPreset: patch.provider ? false : draft.coopPreset });
  }

  const body = (
      <div className={embedded ? "settings-embed" : "modal"} onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>{t(lang, "ตั้งค่าผู้ให้บริการ AI", "AI provider settings")}</h2>
          {embedded ? null : <button type="button" onClick={onClose}>×</button>}
        </header>
        <p className="muted">
          {t(
            lang,
            "คีย์เก็บใน localStorage ของเบราว์เซอร์ และส่งผ่านพร็อกซีของแอปเพื่อเลี่ยง CORS ไม่ถูกบันทึกบนเซิร์ฟเวอร์",
            "Keys stay in this browser's localStorage and are proxied by the app to avoid CORS. They are never stored on the server.",
          )}
        </p>
        <div className="coop-panel">
          <button
            className={draft.coopPreset ? "coop-btn active" : "coop-btn"}
            type="button"
            onClick={() => setDraft(applyGrokCodexCoop(draft))}
          >
            {t(lang, "Grok + Codex Co-op", "Grok + Codex Co-op")}
          </button>
          <p className="muted">
            {t(
              lang,
              "Grok รับ Director, Designer, Architect, 3D, VFX และคำตอบของ NOVA · Codex รับ Luau Scripter และ QA",
              "Grok handles Director, Designer, Architect, 3D, VFX, and NOVA replies. Codex handles the Luau Scripter and QA.",
            )}
          </p>
          <div className="modal-grid">
            <label>
              {t(lang, "คีย์ Grok (xAI)", "Grok (xAI) API key")}
              <input
                type="password"
                value={grokKey}
                placeholder="xai-..."
                onChange={(e) => setDraft(withProviderKey(draft, "grok", e.target.value))}
              />
            </label>
            <label>
              {t(lang, "คีย์ Codex (OpenAI)", "Codex (OpenAI) API key")}
              <input
                type="password"
                value={openaiKey}
                placeholder="sk-..."
                onChange={(e) => setDraft(withProviderKey(draft, "openai", e.target.value))}
              />
            </label>
          </div>
        </div>
        <label>
          {t(lang, "ผู้ให้บริการหลัก", "Global provider")}
          <select
            value={draft.global.provider}
            onChange={(e) => {
              const id = e.target.value as ProviderId;
              const meta = PROVIDERS.find((p) => p.id === id);
              const savedKey = draft.providerKeys[id] || (draft.global.provider === id ? draft.global.apiKey : "");
              setDraft({
                ...draft,
                coopPreset: false,
                providerKeys: { ...draft.providerKeys, [draft.global.provider]: draft.global.apiKey },
                global: { ...draft.global, provider: id, model: meta?.models[0] || "custom", apiKey: savedKey },
              });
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
                        apiKey: keyForProvider(draft, pid) || draft.global.apiKey,
                        baseUrl: draft.global.baseUrl,
                      };
                    }
                    setDraft({ ...draft, perAgent: next, coopPreset: false });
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
  );

  if (embedded) return body;
  return (
    <div className="modal-back" onClick={onClose}>
      {body}
    </div>
  );
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
