"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Boxes,
  Coins,
  Download,
  Menu,
  Mic,
  Pause,
  Play,
  Sparkles,
  Square,
  Upload,
  Users,
  X,
} from "lucide-react";
import BotAssistant from "./BotAssistant";
import FlowBoard from "./FlowBoard";
import {
  StudioConnectModal,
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
  configuredProvider,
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
  anyLiveProvider,
  assembleArtifacts,
  demoOutput,
  parseModelJson,
  resolveProvider,
  summarizeLive,
} from "@/lib/pipeline";
import { cleanBotName, loadBotPrefs } from "@/lib/botVoice";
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
  isBinaryRobloxFile,
  mergeGeneratedIntoMap,
  parseRobloxXml,
  type MapTreeNode,
  type ParsedRobloxMap,
} from "@/lib/robloxXml";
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
  const [uploadedMap, setUploadedMap] = useState<(ParsedRobloxMap & { fileName: string }) | null>(null);
  const [mergedFile, setMergedFile] = useState<{ name: string; xml: string } | null>(null);
  const [uploadNote, setUploadNote] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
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
  const [botName, setBotName] = useState("NOVA");
  const [exportPane, setExportPane] = useState<"files" | "bridge">("files");
  const [menuOpen, setMenuOpen] = useState(false);
  const [heroIndex, setHeroIndex] = useState(0);
  const pausedRef = useRef(false);
  const stopRef = useRef(false);
  const gateRef = useRef<(() => void) | null>(null);

  const lang = settings.lang;
  const live = anyLiveProvider(settings);

  useEffect(() => {
    setSettings(loadSettings());
    setBotName(loadBotPrefs().name);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (hydrated) saveSettings(settings);
  }, [settings, hydrated]);

  useEffect(() => {
    if (!settingsOpen && !helpOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setSettingsOpen(false);
      setHelpOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [settingsOpen, helpOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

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

  function applyCoopPreset() {
    setSettings((prev) => applyGrokCodexCoop(prev));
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
          setTab("export");
        } else {
          setMergedFile(null);
          setTab("preview");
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

  const selectedMeta = selected ? AGENT_META[selected] : null;
  const selectedCfg = selected ? resolveProvider(settings, selected) : null;
  const activeAgents = AGENT_ORDER.filter((id) => statuses[id] === "running" || statuses[id] === "waiting");
  const doneCount = AGENT_ORDER.filter((id) => statuses[id] === "done" || statuses[id] === "skipped").length;
  const currentStep = activeAgents[0] ? AGENT_ORDER.indexOf(activeAgents[0]) + 1 : doneCount;
  const overallStatus = running
    ? t(lang, `กำลังทำงานขั้นที่ ${Math.max(currentStep, 1)}/8`, `Working on step ${Math.max(currentStep, 1)}/8`)
    : artifacts
      ? t(lang, "เสร็จแล้ว", "Finished")
      : t(lang, "พร้อมรับคำสั่ง", "Ready for a prompt");
  const nodeProviders = Object.fromEntries(
    AGENT_ORDER.map((id) => [id, configuredProvider(settings, id)]),
  ) as Record<AgentId, ProviderId>;
  const providerChip = settings.coopPreset
    ? live
      ? t(lang, "Grok + Codex Co-op", "Grok + Codex Co-op")
      : t(lang, "Grok + Codex Co-op · ใส่คีย์เพื่อใช้ AI จริง", "Grok + Codex Co-op · add keys for live AI")
    : live
      ? `${providerBadge(settings.global.provider)} · ${settings.global.model}`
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
  const heroTemplate = TEMPLATES[heroIndex] ?? TEMPLATES[0];

  function scrollToSection(id: string) {
    setMenuOpen(false);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function openSettings() {
    setMenuOpen(false);
    setSettingsOpen(true);
  }

  function startFromHero() {
    if (heroTemplate) setPrompt(lang === "th" ? heroTemplate.th : heroTemplate.en);
    scrollToSection("workspace");
  }

  const navLinks = (
    <>
      <button type="button" onClick={() => scrollToSection("home")}>{t(lang, "หน้าแรก", "Home")}</button>
      <button type="button" onClick={() => scrollToSection("section-bot")}>{t(lang, "คุยกับ Bot", "Talk with Bot")}</button>
      <button type="button" onClick={() => scrollToSection("section-flow")}>{t(lang, "แผนผังทีม AI", "AI team map")}</button>
      <button type="button" onClick={() => scrollToSection("section-preview")}>{t(lang, "พรีวิว 3 มิติ", "3D preview")}</button>
      <button type="button" onClick={openSettings}>{t(lang, "ตั้งค่า AI", "AI settings")}</button>
    </>
  );

  return (
    <div className="site">
      <header className="site-nav">
        <button className="brand" type="button" onClick={() => scrollToSection("home")}>
          <span className="logo-mark">RF</span>
          <span>
            <strong>Roblox AI Studio Flow</strong>
            <small>{t(lang, "สตูดิโอสร้างแมพแนวอนาคต", "Futuristic map studio")}</small>
          </span>
        </button>
        <nav className="nav-links" aria-label={t(lang, "เมนูหลัก", "Main menu")}>
          {navLinks}
        </nav>
        <span className={`live-dot nav-status ${running ? "on" : ""}`}>{overallStatus}</span>
        <button className="icon-btn nav-extra" type="button" onClick={() => updateSettings({ lang: lang === "th" ? "en" : "th" })}>
          {lang === "th" ? "EN" : "TH"}
        </button>
        <button className="icon-btn nav-extra" type="button" onClick={() => setHelpOpen(true)}>
          {t(lang, "ช่วยเหลือ", "Help")}
        </button>
        <button className="nav-cta" type="button" onClick={() => scrollToSection("workspace")}>
          {t(lang, "เริ่มสร้างแมพ", "Start a map")}
        </button>
        <button
          className="menu-btn"
          type="button"
          aria-expanded={menuOpen}
          aria-label={t(lang, "เปิดเมนู", "Open menu")}
          onClick={() => setMenuOpen(true)}
        >
          <Menu size={22} />
        </button>
      </header>

      {menuOpen ? (
        <div className="drawer-back" onClick={() => setMenuOpen(false)}>
          <aside className="drawer" onClick={(e) => e.stopPropagation()} aria-label={t(lang, "เมนูมือถือ", "Mobile menu")}>
            <button className="drawer-close" type="button" onClick={() => setMenuOpen(false)} aria-label={t(lang, "ปิดเมนู", "Close menu")}>
              <X size={22} />
            </button>
            <nav className="drawer-links">{navLinks}</nav>
            <div className="drawer-tools">
              <button type="button" onClick={() => updateSettings({ lang: lang === "th" ? "en" : "th" })}>
                {lang === "th" ? "EN" : "TH"}
              </button>
              <button type="button" onClick={() => { setMenuOpen(false); setHelpOpen(true); }}>
                {t(lang, "ช่วยเหลือ", "Help")}
              </button>
            </div>
            <button className="nav-cta drawer-cta" type="button" onClick={() => scrollToSection("workspace")}>
              {t(lang, "เริ่มสร้างแมพ", "Start a map")}
            </button>
          </aside>
        </div>
      ) : null}

      <section id="home" className="hero">
        <div className="hero-backdrop" aria-hidden>
          <span className="hero-grid" />
          <span className="hero-orb orb-a" />
          <span className="hero-orb orb-b" />
        </div>
        <div className="hero-copy">
          <p className="hero-eyebrow">ROBLOX AI STUDIO FLOW</p>
          <h1>{t(lang, "สร้างแมพด้วยทีม AI", "Build maps with an AI team")}</h1>
          <p className="hero-sub">{t(lang, "สร้างแมพ โมเดล 3 มิติ และเอฟเฟกด้วยทีม AI อัตโนมัติ", "Build maps, 3D models, and effects with an automatic AI team")}</p>
          <button className="hero-cta" type="button" onClick={startFromHero}>
            {t(lang, "เริ่มสร้างแมพเลย !", "Start building now!")}
          </button>
          <div className="hero-templates" aria-label={t(lang, "แม่แบบแมพเริ่มต้น", "Quick-start map templates")}>
            {TEMPLATES.map((tpl, index) => (
              <button
                key={tpl.id}
                type="button"
                className={heroIndex === index ? "on" : ""}
                onClick={() => {
                  setHeroIndex(index);
                  setPrompt(lang === "th" ? tpl.th : tpl.en);
                }}
              >
                <i />
                <span>{lang === "th" ? tpl.th : tpl.en}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="feature-strip" aria-label={t(lang, "จุดเด่น", "Highlights")}>
        <button type="button" onClick={() => scrollToSection("section-map")}>
          <Upload size={28} />
          <strong>{t(lang, "ใส่ไฟล์แมพได้เลย", "Upload a map now")}</strong>
          <small>.rbxlx / .rbxmx</small>
        </button>
        <button type="button" onClick={() => scrollToSection("section-flow")}>
          <Users size={28} />
          <strong>{t(lang, "ทีม AI แบ่งหน้าที่ครบ", "A full AI team")}</strong>
          <small>{t(lang, "8 ตำแหน่งแบบสตูดิโอ", "8 studio roles")}</small>
        </button>
        <button type="button" onClick={() => scrollToSection("section-bot")}>
          <Mic size={28} />
          <strong>{t(lang, "คุยเสียงกับ Bot", "Talk with the Bot")}</strong>
          <small>{t(lang, "ตั้งชื่อเรียก & เลือกไมค์", "Name it and choose a mic")}</small>
        </button>
        <button type="button" onClick={() => scrollToSection("section-tokens")}>
          <Coins size={28} />
          <strong>{t(lang, "ประหยัด Token & AI ฟรี", "Save tokens & free AI")}</strong>
          <small>{t(lang, "เชื่อม Codex / Gemini / Groq", "Connect Codex / Gemini / Groq")}</small>
        </button>
      </section>

      <div className="step-strip" aria-label={t(lang, "ขั้นตอนใช้งาน", "How to use")}>
        <span className={guideStep === 1 ? "on" : ""}>1. {t(lang, "ใส่ไฟล์แมพ (หรือเริ่มแมพใหม่)", "Upload a map (or start a new one)")}</span>
        <b>→</b>
        <span className={guideStep === 2 ? "on" : ""}>2. {t(lang, "พิมพ์สั่งทีม AI แล้วกดรัน", "Tell the AI team, then run")}</span>
        <b>→</b>
        <span className={guideStep === 3 ? "on" : ""}>3. {t(lang, "โหลดไฟล์แมพไปเปิดใน Roblox Studio", "Download the map and open it in Roblox Studio")}</span>
      </div>

      <main id="workspace" className="workspace">
        <section id="section-map" className="zone zone-command">
          <header className="zone-label">
            <b>1</b>
            <div>
              <strong>{t(lang, "ใส่ไฟล์แมพ & คุยกับ Bot", "Upload a map & talk with the Bot")}</strong>
              <small>{t(lang, "ใส่แมพ พิมพ์คำสั่ง หรือเรียกชื่อ Bot", "Upload a map, type a command, or call the Bot")}</small>
            </div>
          </header>
          <div className="command-split">
            <div className="command-main">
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
          <div
            className={`dropzone ${dragOver ? "over" : ""} ${uploadedMap ? "ready" : ""}`}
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
              {t(lang, "ใส่ไฟล์แมพ (.rbxlx / .rbxmx)", "Upload map (.rbxlx / .rbxmx)")}
            </button>
            <p>{t(lang, "ลากไฟล์มาวางที่นี่ หรือเริ่มแมพใหม่โดยไม่ต้องใส่ไฟล์", "Drop a file here, or start a new map without uploading")}</p>
          </div>
          {uploadNote ? <p className="upload-note">{uploadNote}</p> : null}
          {uploadedMap ? (
            <div className="map-connected">
              <strong>
                ✅ {t(lang, "เชื่อมไฟล์แมพแล้ว", "Map file connected")}: {uploadedMap.fileName} (
                {t(lang, "พบ", "found")} {uploadedMap.counts.models} {t(lang, "โมเดล", "models")}, {uploadedMap.counts.scripts}{" "}
                {t(lang, "สคริปต์", "scripts")}, {uploadedMap.counts.effects} {t(lang, "เอฟเฟก", "effects")})
              </strong>
              <details>
                <summary>{t(lang, "ดูโครงสร้างแมพ", "Show map tree")}</summary>
                <MapTree label="Workspace" nodes={uploadedMap.tree.Workspace} />
                <MapTree label="Lighting" nodes={uploadedMap.tree.Lighting} />
                <MapTree label="ServerScriptService" nodes={uploadedMap.tree.ServerScriptService} />
                <MapTree label="ReplicatedStorage" nodes={uploadedMap.tree.ReplicatedStorage} />
              </details>
            </div>
          ) : null}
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
              onClick={() => runWorkflow()}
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
          <div id="section-tokens" className="token-panel">
            <div className="token-head">
              <strong>{t(lang, "โหมดประหยัด Token", "Token saver")}</strong>
              <button className="pill" type="button" onClick={openSettings}>{providerChip}</button>
            </div>
            <button className={settings.coopPreset ? "coop-btn active" : "coop-btn"} type="button" onClick={applyCoopPreset}>
              {t(lang, "Grok + Codex Co-op", "Grok + Codex Co-op")}
            </button>
            <p className="muted coop-note">
              {t(
                lang,
                "Grok วางแผน ออกแบบแมพ โมเดล แสง และตอบในฐานะ NOVA · Codex เขียนและตรวจโค้ด Luau",
                "Grok plans, designs the map, models, lighting, and speaks as NOVA. Codex writes and audits Luau.",
              )}
            </p>
            <div className="top-pills">
              {(["eco", "balanced", "quality"] as TokenMode[]).map((mode) => (
                <button
                  key={mode}
                  className={settings.tokenMode === mode ? "pill active" : "pill"}
                  onClick={() => updateSettings({ tokenMode: mode })}
                  type="button"
                >
                  {mode === "eco"
                    ? t(lang, "ประหยัด", "Eco")
                    : mode === "balanced"
                      ? t(lang, "สมดุล", "Balanced")
                      : t(lang, "คุณภาพ", "Quality")}
                </button>
              ))}
            </div>
          </div>
            </div>
            <div id="section-bot" className="command-side">
          <BotAssistant
            lang={lang}
            settings={settings}
            botName={botName}
            mapSummary={uploadedMap ? `${uploadedMap.fileName} ${JSON.stringify(uploadedMap.summary)}` : ""}
            onBotName={(name) => setBotName(cleanBotName(name))}
            onMapCommand={(nextPrompt) => {
              setPrompt(nextPrompt);
              void runWorkflow(nextPrompt);
            }}
          />
            </div>
          </div>
          <details className="agent-toggles">
            <summary>{t(lang, "เซสชัน Token และเปิด/ปิดเอเจนต์", "Session tokens and agent toggles")}</summary>
            <div className="meter">
              <span>context {usage.contextPct}%</span>
              <i style={{ width: `${usage.contextPct}%` }} />
            </div>
            <ul className="stats">
              <li><span>{t(lang, "ใช้ไป", "Used")}</span><b>{usage.tokensIn + usage.tokensOut}</b></li>
              <li><span>{t(lang, "ประหยัด", "Saved")}</span><b>{savedPercent(usage.tokensIn + usage.tokensOut, usage.tokensSaved)}%</b></li>
              <li><span>{t(lang, "งบสูงสุด", "Budget")}</span><b>{settings.tokenBudget}</b></li>
            </ul>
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
        </section>

        <section id="section-flow" className="zone zone-flow">
          <header className="zone-label">
            <b>2</b>
            <div>
              <strong>{t(lang, "แผนผังทีม AI แบบสด", "Live AI team map")}</strong>
              <small>{t(lang, "ดูว่าแต่ละโหนดกำลังทำอะไร", "See what each node is doing")}</small>
            </div>
          </header>
          <div className={`activity-banner ${running ? "busy" : artifacts ? "done" : ""}`}>
            <div>
              <small>{t(lang, "กำลังทำงานอยู่ตอนนี้", "Running right now")}</small>
              <strong>{overallStatus}</strong>
            </div>
            <div className="activity-now">
              {activeAgents.length === 0 ? (
                <span>{artifacts ? t(lang, "ทีม AI ทำงานครบแล้ว เลื่อนลงไปดาวน์โหลดไฟล์ได้เลย", "The AI team finished. Scroll down to download the file.") : t(lang, "พิมพ์ไอเดีย หรือเรียก Bot แล้วให้ทีม AI เริ่มงาน", "Type an idea or call the Bot, then let the AI team start.")}</span>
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
          <div className="legend">
            <span className="lg running">{t(lang, "กำลังทำ", "Running")}</span>
            <span className="lg done">{t(lang, "เสร็จแล้ว", "Done")}</span>
            <span className="lg idle">{t(lang, "ยังไม่ได้ทำ", "Idle")}</span>
            <span className="lg error">{t(lang, "มีปัญหา", "Issue")}</span>
            <span className="lg waiting">{t(lang, "รอคุณ", "Waiting")}</span>
          </div>
          <FlowBoard
            lang={lang}
            statuses={statuses}
            enabled={settings.enabled}
            providers={nodeProviders}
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
          <details className="zone-details">
            <summary>{t(lang, "รายงานเอเจนต์และตรวจโหนด", "Agent reports and node inspector")}</summary>
            {selected && selectedMeta && selectedCfg ? (
              <div className="inspect">
                <strong>{lang === "th" ? selectedMeta.titleTh : selectedMeta.titleEn}</strong>
                <p>{lang === "th" ? selectedMeta.roleTh : selectedMeta.roleEn}</p>
                <p className="muted">{providerBadge(configuredProvider(settings, selected))} · {selectedCfg.model}</p>
              </div>
            ) : null}
            <div className="reports">
              {reports.length === 0 ? (
                <p className="muted">{t(lang, "ยังไม่มีรายงาน โหมดจำลองพร้อมรันโดยไม่ต้องใส่คีย์", "No reports yet. Demo mode runs without keys.")}</p>
              ) : (
                reports.map((r) => (
                  <article key={r.id}>
                    <header>
                      <b>{lang === "th" ? AGENT_META[r.id].titleTh : AGENT_META[r.id].titleEn}</b>
                      <small>{providerBadge(r.provider)} · {r.tokensIn + r.tokensOut} tok{r.cached ? " · cache" : ""}</small>
                    </header>
                    <p>{r.summary}</p>
                  </article>
                ))
              )}
            </div>
          </details>
        </section>

        <section id="section-preview" className="zone zone-preview">
          <header className="zone-label">
            <b>3</b>
            <div>
              <strong>{t(lang, "พรีวิว 3 มิติ & ส่งออกไฟล์แมพ", "3D preview & map export")}</strong>
              <small>{t(lang, "ดูผลงาน แล้วดาวน์โหลดไฟล์ไปเปิดใน Studio", "Preview the result, then download the file for Studio")}</small>
            </div>
          </header>
          {artifacts ? (
            <button className="download-map" type="button" onClick={downloadUpdatedMap}>
              <Download size={16} />
              {mergedFile
                ? t(lang, "ดาวน์โหลดไฟล์แมพที่อัปเดตแล้ว (.rbxlx / .rbxmx)", "Download updated map (.rbxlx / .rbxmx)")
                : t(lang, "ดาวน์โหลดไฟล์แมพใหม่ (.rbxmx)", "Download new map (.rbxmx)")}
            </button>
          ) : (
            <p className="muted">{t(lang, "เมื่อทีม AI ทำงานเสร็จ ปุ่มดาวน์โหลดจะโผล่ที่นี่", "The download button appears here after the AI team finishes.")}</p>
          )}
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
                  <div className="output-tabs">
                    <button type="button" className={exportPane === "files" ? "active" : ""} onClick={() => setExportPane("files")}>
                      {t(lang, "ไฟล์แมพ", "Map files")}
                    </button>
                    <button type="button" className={exportPane === "bridge" ? "active" : ""} onClick={() => setExportPane("bridge")}>
                      {t(lang, "Live Bridge ขั้นสูง", "Advanced Live Bridge")}
                    </button>
                  </div>
                  {exportPane === "files" ? (
                    <>
                      <p>
                        {mergedFile
                          ? t(lang, "ไฟล์ที่อัปเดตแล้วยังมีของเดิมครบ และเพิ่มงาน AI เข้าไปแล้ว เปิดไฟล์นี้ใน Roblox Studio ได้ทันที", "The updated file keeps the original map and adds the AI work. Open it in Roblox Studio.")
                          : t(lang, "ยังไม่ได้ใส่ไฟล์แมพ จึงดาวน์โหลดแมพใหม่เป็น .rbxmx ได้", "No map file was uploaded, so you can download the new map as .rbxmx.")}
                      </p>
                      <button className="download-map" type="button" onClick={downloadUpdatedMap}>
                        <Download size={16} />
                        {mergedFile
                          ? t(lang, "ดาวน์โหลดไฟล์แมพที่อัปเดตแล้ว (.rbxlx / .rbxmx)", "Download updated map (.rbxlx / .rbxmx)")
                          : t(lang, "ดาวน์โหลดไฟล์แมพใหม่ (.rbxmx)", "Download new map (.rbxmx)")}
                      </button>
                      <div className="run-row">
                        <button
                          type="button"
                          onClick={() => download(`${artifacts.map.name}.rbxmx`, artifacts.rbxmx, "application/xml")}
                        >
                          <Download size={15} />
                          {t(lang, "ดาวน์โหลด .rbxmx", "Download .rbxmx")}
                        </button>
                        <button
                          type="button"
                          onClick={() => download(`${artifacts.map.name}-commandbar.lua`, artifacts.commandBar, "text/plain")}
                        >
                          {t(lang, "ดาวน์โหลด Command Bar", "Download Command Bar")}
                        </button>
                        <button type="button" onClick={() => navigator.clipboard.writeText(artifacts.commandBar)}>
                          {t(lang, "คัดลอก Command Bar", "Copy Command Bar")}
                        </button>
                      </div>
                      <pre>{artifacts.commandBar.slice(0, 1800)}...</pre>
                    </>
                  ) : (
                    <div className="bridge-pane">
                      <p>{t(lang, "ทางเลือกขั้นสูง ใช้เมื่ออยากส่งงานเข้า Studio ผ่านปลั๊กอินและสะพานบนเครื่อง", "Advanced option for sending work into Studio through the local plugin and bridge.")}</p>
                      <button type="button" onClick={() => setConnectOpen(true)}>
                        {t(lang, "เชื่อมแบบ Live Bridge (ขั้นสูง)", "Live Bridge (advanced)")}
                      </button>
                      <button type="button" onClick={pushToStudio} disabled={pushing}>
                        {pushing ? t(lang, "กำลังส่ง...", "Pushing...") : t(lang, "ส่งผ่าน Live Bridge (ขั้นสูง)", "Send via Live Bridge (advanced)")}
                      </button>
                      {syncNote ? <p className="sync-note">{syncNote}</p> : null}
                    </div>
                  )}
                </div>
              ) : (
                <p className="muted pad">{t(lang, "รันเวิร์กโฟลว์ก่อนส่งออก", "Run the workflow before exporting")}</p>
              )
            ) : null}
          </div>
          <details className="zone-details">
            <summary>{t(lang, "ผลงาน ข้อผิดพลาด และไทม์ไลน์", "Artifacts, errors, and timeline")}</summary>
            {artifacts ? (
              <ul className="stats">
                <li><span>{t(lang, "พาร์ต", "Parts")}</span><b>{artifacts.qa.partCount}</b></li>
                <li><span>{t(lang, "สคริปต์", "Scripts")}</span><b>{artifacts.qa.scriptCount}</b></li>
                <li><span>QA</span><b>{artifacts.qa.ok ? "PASS" : "CHECK"}</b></li>
              </ul>
            ) : (
              <p className="muted">{t(lang, "ผลงานจะโผล่หลังรัน", "Artifacts appear after a run")}</p>
            )}
            {errors.length === 0 && (!artifacts || artifacts.qa.ok) ? (
              <p className="muted">{t(lang, "ไม่มีข้อผิดพลาด", "No errors")}</p>
            ) : (
              <ul className="error-list">
                {errors.map((e) => <li key={e}>{e}</li>)}
                {artifacts?.qa.issues.map((e) => <li key={e}>{e}</li>)}
              </ul>
            )}
            <div className="timeline">
              {timeline.map((ev) => (
                <article key={ev.id}>
                  <small>{new Date(ev.at).toLocaleTimeString()}</small>
                  <p>{ev.text}</p>
                </article>
              ))}
            </div>
          </details>
        </section>
      </main>

      {artifacts ? (
        <div className="mobile-export">
          <button className="download-map" type="button" onClick={downloadUpdatedMap}>
            <Download size={16} />
            {mergedFile
              ? t(lang, "ดาวน์โหลดไฟล์แมพที่อัปเดตแล้ว", "Download updated map")
              : t(lang, "ดาวน์โหลดไฟล์แมพใหม่", "Download new map")}
          </button>
        </div>
      ) : null}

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
              <li><b>{t(lang, "ใส่ไฟล์แมพ", "Upload map")}</b> {t(lang, "ลากไฟล์ .rbxlx หรือ .rbxmx มาวาง เว็บจะอ่านแมพเดิมในเครื่องนี้", "Drop a .rbxlx or .rbxmx file. The site reads the existing map in this browser.")}</li>
              <li><b>{t(lang, "คุยกับ Bot", "Talk with the Bot")}</b> {t(lang, "ตั้งชื่อ Bot แล้วพิมพ์หรือพูดคำสั่ง เลือกไมโครโฟนและดูแถบเสียงได้", "Name the Bot, then type or speak. Choose a microphone and watch the level meter.")}</li>
              <li><b>{t(lang, "ช่องไอเดีย", "Idea box")}</b> {t(lang, "พิมพ์ว่าอยากได้แมพแบบไหน เช่น Obby หรือเมืองนีออน", "Type the kind of map you want, such as an Obby or a neon city.")}</li>
              <li><b>{t(lang, "รันทีม AI", "Run AI team")}</b> {t(lang, "ให้เอเจนต์ต่อยอดแมพเดิมด้วยโมเดล แสง และโค้ด", "Lets the agents extend the uploaded map with models, lighting, and code.")}</li>
              <li><b>{t(lang, "ดาวน์โหลดไฟล์แมพที่อัปเดตแล้ว", "Download updated map")}</b> {t(lang, "กดปุ่มเขียว แล้วเปิดไฟล์ใน Roblox Studio ได้ทันที", "Click the green button, then open the file in Roblox Studio.")}</li>
              <li><b>{t(lang, "โหมดประหยัด Token", "Token saver")}</b> {t(lang, "เลือกว่าจะใช้ AI น้อย กลาง หรือละเอียด", "Choose low, medium, or detailed AI usage.")}</li>
              <li><b>{t(lang, "โหมดจำลอง / AI จริง", "Simulation / real AI")}</b> {t(lang, "ถ้ายังไม่ใส่คีย์ จะใช้โหมดจำลองฟรี ถ้าใส่คีย์แล้วจะเรียก AI จริง", "Without a key the app uses free simulation. With a key it calls a real AI.")}</li>
              <li><b>{t(lang, "ตั้งค่า AI", "AI settings")}</b> {t(lang, "เลือก Grok, Codex หรือผู้ให้บริการอื่น แล้วใส่คีย์ หรือกด Grok + Codex Co-op", "Choose Grok, Codex, or another provider and add a key, or tap Grok + Codex Co-op.")}</li>
              <li><b>{t(lang, "เชื่อมแบบ Live Bridge (ขั้นสูง)", "Live Bridge (advanced)")}</b> {t(lang, "ทางเลือกเสริม ใช้ปลั๊กอินและสะพานบนเครื่อง ถ้าไม่ต้องการอัปโหลดไฟล์", "Optional: use the plugin and local bridge if you do not want to upload a file.")}</li>
              <li><b>{t(lang, "แผนผังทีม AI", "AI team map")}</b> {t(lang, "แต่ละกล่องคือหน้าที่หนึ่งอย่าง กดเพื่อดูรายละเอียด", "Each box is one job. Click it to see details.")}</li>
            </ul>
          </div>
        </div>
      ) : null}

      <footer className="bottombar">
        <span><Boxes size={14} /> {t(lang, "ใส่ไฟล์แมพ แล้วโหลดไฟล์ที่อัปเดตไปเปิดใน Studio", "Upload a map, then download the updated file for Studio")}</span>
        <span><Sparkles size={14} /> {t(lang, `เรียกชื่อ ${botName} แล้วสั่งสร้างแมพได้`, `Say ${botName}, then ask for a map`)}</span>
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
  const grokKey = keyForProvider(draft, "grok");
  const openaiKey = keyForProvider(draft, "openai");

  function setGlobal(patch: Partial<ProviderConfig>) {
    const nextGlobal = { ...draft.global, ...patch };
    const providerKeys = { ...draft.providerKeys };
    if (typeof patch.apiKey === "string") providerKeys[nextGlobal.provider] = patch.apiKey;
    setDraft({ ...draft, global: nextGlobal, providerKeys, coopPreset: patch.provider ? false : draft.coopPreset });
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
    </div>
  );
}

function MapTree({ label, nodes }: { label: string; nodes: MapTreeNode[] }) {
  return (
    <div className="map-tree">
      <b>{label}</b>
      {nodes.length === 0 ? <span className="muted"> —</span> : null}
      <ul>
        {nodes.map((node) => (
          <li key={`${label}-${node.className}-${node.name}`}>
            {node.name} <small>{node.className}</small>
            {node.children.length ? (
              <ul>
                {node.children.map((child) => (
                  <li key={`${child.className}-${child.name}`}>
                    {child.name} <small>{child.className}</small>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
