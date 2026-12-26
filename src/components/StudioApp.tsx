"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { measureAppPing, readDeviceSnapshot } from "@/lib/deviceStatus";
import { applyUiTheme, UI_THEME_META, UI_THEMES } from "@/lib/uiTheme";
import AetherforgeMark from "./AetherforgeMark";
import BotAssistant, { type BotAssistantHandle } from "./BotAssistant";
import EnterpriseOrgChart from "./EnterpriseOrgChart";
import LocalAppsZone from "./LocalAppsZone";
import PcTelemetryHud from "./PcTelemetryHud";
import ResearchDivision from "./ResearchDivision";
import AiStatusStrip from "./AiStatusStrip";
import BuildTracker from "./BuildTracker";
import SummarySheet from "./SummarySheet";
import ZeroErrorLog from "./ZeroErrorLog";
import {
  AGENT_META,
  AGENT_ORDER,
  PROVIDERS,
  SYSTEM_PROMPTS,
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
import type { NovaMapIdea } from "@/lib/novaPersona";
import type { DivisionId } from "@/lib/enterprise";
import { FORGE_UNITS } from "@/lib/enterprise";
import {
  loadZeroErrorLog,
  makeReplacement,
  saveZeroErrorLog,
  type ZeroErrorEntry,
} from "@/lib/zeroError";
import {
  emptyBuildClock,
  finishBuildClock,
  markStageProgress,
  markStageStart,
  pauseBuildClock,
  resumeBuildClock,
  startBuildClock,
  startMergeClock,
  stopBuildClock,
  type BuildClock,
} from "@/lib/buildTracker";
import {
  DUAL_STAGES,
  emptyDualLaneLive,
  laneAction,
  laneBudget,
  MAX_PERFORMANCE_TOKEN_FLOOR,
  maxPerformanceMode,
  resolveLaneProvider,
  companionSystemPrompt,
  demoCompanionJson,
  type DualLaneLive,
} from "@/lib/dualEngine";
import type { OpsEvent } from "@/lib/summarySheet";
import type { AiStatusPayload } from "@/lib/aiStatusShared";
import { ASTRA_LABEL, isQuotaError, QuotaError, quotaPauseText } from "@/lib/quota";
import {
  createEvolutionState,
  evolveAfterBuild,
  evolutionHandoff,
  evolutionPromptLine,
  STAGNANT_REPLACE_NOTE_TH,
  versionLabel,
  type AgentEvolutionState,
} from "@/lib/evolution";
import { blenderBatName, blenderScriptName } from "@/lib/blender";
import { deriveMapName, normalizeReferenceFocus, REFERENCE_FOCUS_CHIPS, referencePromptLine } from "@/lib/reference";
import { fileToDataUrl, pullReference, type ReferenceImage } from "@/lib/referenceClient";
import {
  autonomousSystemPrompt,
  consultSystemPrompt,
  expandBrief,
  isAbortError,
  runWithWatchdog,
  stricterSystemPrompt,
  validateAgentOutput,
} from "@/lib/watchdog";
import { loadEvolution, loadSettings, readCache, saveEvolution, saveSettings, writeCache } from "@/lib/storage";
import {
  isPickerAbort,
  isPickerGestureError,
  MAX_ROBLOX_FILE_BYTES,
  mergeLinkedMap,
  parseLinkedMap,
  pickMapFile,
  writeLinkedFile,
  type LinkedMap,
  type SavedMap,
} from "@/lib/mapFileClient";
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
  ReferenceBlueprint,
  TimelineEvent,
  Lang,
  TokenMode,
  UsageTotals,
} from "@/lib/types";

const MapPreview = dynamic(() => import("./MapPreview"), { ssr: false });

const IDLE: Record<AgentId, NodeStatus> = {
  director: "idle",
  planner: "idle",
  artist: "idle",
  vfx: "idle",
  builder: "idle",
  sculptor: "idle",
  animator: "idle",
  scripter: "idle",
  hunter: "idle",
  playtester: "idle",
  packager: "idle",
};

export default function StudioApp() {
  const [settings, setSettings] = useState<AppSettings>(defaultSettings);
  const [hydrated, setHydrated] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [statuses, setStatuses] = useState(IDLE);
  const [outputs, setOutputs] = useState<Partial<Record<AgentId, AgentOutput>>>({});
  const [selected, setSelected] = useState<AgentId | null>("director");
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [buildClock, setBuildClock] = useState<BuildClock>(emptyBuildClock);
  const buildClockRef = useRef<BuildClock>(emptyBuildClock());
  const [dualLanes, setDualLanes] = useState<DualLaneLive>(emptyDualLaneLive);
  const [aiStatus, setAiStatus] = useState<AiStatusPayload | null>(null);
  const [aiStatusBusy, setAiStatusBusy] = useState(false);
  const [waitingGate, setWaitingGate] = useState<string | null>(null);
  const [artifacts, setArtifacts] = useState<ArtifactBundle | null>(null);
  const [uploadedMap, setUploadedMap] = useState<LinkedMap | null>(null);
  const [mergedFile, setMergedFile] = useState<SavedMap | null>(null);
  const [uploadNote, setUploadNote] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const sourceFileRef = useRef<File | null>(null);
  const fileHandleRef = useRef<FileSystemFileHandle | null>(null);
  const [usage, setUsage] = useState<UsageTotals>(emptyUsage);
  const [errors, setErrors] = useState<string[]>([]);
  const [timeline, setTimeline] = useState<TimelineEvent[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncNote, setSyncNote] = useState("");
  const [toast, setToast] = useState("");
  const [botName, setBotName] = useState("NOVA");
  const [zone, setZone] = useState<DivisionId>("map");
  const [auditLog, setAuditLog] = useState<ZeroErrorEntry[]>([]);
  const [researchSeed, setResearchSeed] = useState("");
  const [ops, setOps] = useState<OpsEvent[]>([]);
  const [novaBusy, setNovaBusy] = useState(false);
  const [researchBusy, setResearchBusy] = useState(false);
  const [lastNovaAt, setLastNovaAt] = useState<number>();
  const [lastResearchAt, setLastResearchAt] = useState<number>();
  const forgeGeneration = useRef<Partial<Record<AgentId, number>>>({});
  const [mapName, setMapName] = useState("");
  const [refUrl, setRefUrl] = useState("");
  const [refImages, setRefImages] = useState<ReferenceImage[]>([]);
  const [reference, setReference] = useState<ReferenceBlueprint | null>(null);
  const [refTitle, setRefTitle] = useState("");
  const [refThumb, setRefThumb] = useState("");
  const [refNote, setRefNote] = useState("");
  const [refBusy, setRefBusy] = useState(false);
  const [refFocusText, setRefFocusText] = useState("");
  const [refFocusChips, setRefFocusChips] = useState<string[]>([]);
  const [evolution, setEvolution] = useState<AgentEvolutionState>(() => createEvolutionState());
  const evolutionRef = useRef(evolution);
  const refInputRef = useRef<HTMLInputElement>(null);
  const [autoSave, setAutoSave] = useState(false);
  const [needsFilePick, setNeedsFilePick] = useState(false);
  const [canOverwrite, setCanOverwrite] = useState(false);
  const [prefsEpoch, setPrefsEpoch] = useState(0);
  const [exportMenu, setExportMenu] = useState(false);
  const [quotaPause, setQuotaPause] = useState<{ agent: AgentId; studio: "grok" | "codex"; retryAfter: number | null; until: number | null } | null>(null);
  const [quotaLeft, setQuotaLeft] = useState<number | null>(null);
  const botRef = useRef<BotAssistantHandle>(null);
  const lastMapIdeaRef = useRef("");
  const pausedRef = useRef(false);
  const stopRef = useRef(false);
  const runningRef = useRef(false);
  const runIdRef = useRef(0);
  const runAbortRef = useRef<AbortController | null>(null);
  const gateRef = useRef<(() => void) | null>(null);
  const quotaCheckpointRef = useRef<{
    prompt: string;
    startIndex: number;
    outputs: Partial<Record<AgentId, AgentOutput>>;
    handoff: Record<string, unknown>;
    tokensIn: number;
    tokensOut: number;
    tokensSaved: number;
    cost: number;
    model3dUrl: string;
    model3dNote: string;
    mapName: string;
    reference: ReferenceBlueprint | null;
    referenceFocus: string;
  } | null>(null);

  const lang = settings.lang;
  const studioConnected = Boolean(uploadedMap);

  useEffect(() => {
    setSettings(loadSettings());
    const loadedEvolution = loadEvolution();
    evolutionRef.current = loadedEvolution;
    setEvolution(loadedEvolution);
    saveEvolution(loadedEvolution);
    setBotName(loadBotPrefs().name);
    setAuditLog(loadZeroErrorLog());
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (hydrated) saveSettings(settings);
  }, [settings, hydrated]);

  useEffect(() => {
    applyUiTheme(settings.uiTheme);
  }, [settings.uiTheme]);

  async function refreshAiStatus() {
    setAiStatusBusy(true);
    try {
      const res = await fetch("/api/ai-status", { cache: "no-store" });
      const data = (await res.json()) as AiStatusPayload & { error?: string };
      if (!res.ok || !data.grok || !data.codex) return;
      setAiStatus(data);
    } catch {
      /* keep the last honest status */
    } finally {
      setAiStatusBusy(false);
    }
  }

  useEffect(() => {
    void refreshAiStatus();
    const timer = window.setInterval(() => void refreshAiStatus(), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!settingsOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setSettingsOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [settingsOpen]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(""), 4200);
    return () => window.clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    let alive = true;
    let last = "";
    async function refreshDevice() {
      const snapshot = readDeviceSnapshot();
      const pingMs = snapshot.online ? await measureAppPing() : null;
      if (!alive) return;
      const stamp = snapshot.online ? "online" : "offline";
      if (stamp === last) return;
      last = stamp;
      recordOps({
        division: "แอปในเครื่อง",
        action: "สถานะเครื่องและเครือข่าย",
        result: snapshot.online ? `Online · ping ${pingMs ?? "—"}ms` : "Offline",
      });
    }
    void refreshDevice();
    const timer = window.setInterval(() => void refreshDevice(), 4000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!quotaPause?.until) {
      setQuotaLeft(quotaPause?.retryAfter ?? null);
      return;
    }
    const tick = () => setQuotaLeft(Math.max(0, Math.ceil((quotaPause.until! - Date.now()) / 1000)));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [quotaPause]);

  const reports = useMemo(
    () => AGENT_ORDER.filter((id) => outputs[id]).map((id) => ({ id, ...outputs[id]! })),
    [outputs],
  );

  function rememberEvolution(result: ReturnType<typeof evolveAfterBuild>) {
    evolutionRef.current = result.state;
    setEvolution(result.state);
    saveEvolution(result.state);
    for (const event of result.events) {
      if (event.text === STAGNANT_REPLACE_NOTE_TH) {
        pushEvent({ agent: event.agent, kind: "info", text: t(lang, STAGNANT_REPLACE_NOTE_TH, "Removed the stagnant agent and spawned a fresh replacement") });
      }
    }
  }

  function recordOps(event: Omit<OpsEvent, "id" | "at">) {
    setOps((prev) => [{ ...event, id: `${Date.now()}-${Math.random()}`, at: Date.now() }, ...prev].slice(0, 80));
  }

  function patchBuildClock(next: BuildClock) {
    buildClockRef.current = next;
    setBuildClock(next);
  }

  function recordAudit(entries: ZeroErrorEntry[]) {
    if (!entries.length) return;
    setAuditLog((prev) => {
      const next = [...entries, ...prev].slice(0, 40);
      saveZeroErrorLog(next);
      return next;
    });
    for (const entry of entries) {
      recordOps({
        division: "ควบคุมคุณภาพ",
        action: `${entry.terminated} -> ${entry.replacement}`,
        result: entry.reason,
      });
    }
  }

  function replaceForgeAgent(agent: AgentId, reason: string) {
    const generation = (forgeGeneration.current[agent] || 1);
    forgeGeneration.current[agent] = generation + 1;
    recordAudit([
      makeReplacement({
        division: "forge",
        role: agent,
        generation,
        reason,
      }),
    ]);
  }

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
      await sleep(120, runAbortRef.current?.signal);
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

  async function runWorkflow(promptOverride?: string, resume = false) {
    if (runningRef.current) return;
    if (!resume && quotaCheckpointRef.current) return;
    const checkpoint = resume ? quotaCheckpointRef.current : null;
    const rawBrief = (promptOverride ?? prompt).trim();
    let activeReference = checkpoint?.reference ?? reference;
    const activeFocus = normalizeReferenceFocus(checkpoint?.referenceFocus ?? refFocusText, checkpoint ? [] : refFocusChips);
    let buildName = (checkpoint?.mapName || mapName).trim();
    if (!resume && !rawBrief && !buildName && !refUrl.trim() && !refImages.length) return;

    const runId = ++runIdRef.current;
    runAbortRef.current?.abort();
    const abort = new AbortController();
    runAbortRef.current = abort;
    const signal = abort.signal;
    const alive = () => runId === runIdRef.current && !stopRef.current && !signal.aborted;

    if (promptOverride && !resume) setPrompt(promptOverride);
    stopRef.current = false;
    pausedRef.current = false;
    setPaused(false);
    runningRef.current = true;
    setRunning(true);
    setQuotaPause(null);
    if (!resume) {
      quotaCheckpointRef.current = null;
      setErrors([]);
      setArtifacts(null);
      setOutputs({});
      setStatuses({ ...IDLE });
      setUsage(emptyUsage());
      setTimeline([]);
      setDualLanes(emptyDualLaneLive());
      patchBuildClock(startBuildClock());
      pushEvent({ kind: "info", text: t(lang, "เริ่มเวิร์กโฟลว์สตูดิโอ", "Studio workflow started") });
    } else {
      patchBuildClock(resumeBuildClock(buildClockRef.current));
      pushEvent({ kind: "info", text: t(lang, "ทำต่อหลังโควตารีเซ็ต", "Resuming after quota reset") });
    }

    const nextOutputs: Partial<Record<AgentId, AgentOutput>> = { ...(checkpoint?.outputs ?? {}) };
    let handoff: Record<string, unknown> = checkpoint?.handoff ?? {
      prompt: rawBrief.slice(0, 240),
      mapName: buildName || null,
      reference: activeReference,
      referenceFocus: activeFocus.label,
      existingMap: uploadedMap?.summary ?? null,
    };
    let tokensIn = checkpoint?.tokensIn ?? 0;
    let tokensOut = checkpoint?.tokensOut ?? 0;
    let tokensSaved = checkpoint?.tokensSaved ?? 0;
    let cost = checkpoint?.cost ?? 0;
    let model3dUrl = checkpoint?.model3dUrl ?? "";
    let model3dNote = checkpoint?.model3dNote ?? "";
    let quotaHit = false;
    const startIndex = checkpoint?.startIndex ?? 0;
    let jobPrompt = resume ? (checkpoint?.prompt ?? "").trim() : "";

    try {
      if (!resume && (refUrl.trim() || refImages.length)) {
        try {
          const pulled = await prepareReference(signal);
          if (!alive()) return;
          if (pulled) {
            activeReference = pulled.blueprint;
            if (!buildName) {
              buildName = deriveMapName({ title: pulled.title, blueprint: pulled.blueprint, prompt: rawBrief });
              setMapName(buildName);
            }
          } else if (!buildName && !rawBrief) {
            return;
          }
        } catch (err) {
          if (!alive() || isAbortError(err)) return;
          if (isQuotaError(err) && settings.pauseOnQuota) {
            const retryAfter = err instanceof QuotaError ? err.retryAfter : null;
            const studio = keyForProvider(settings, "openai") ? "codex" : "grok";
            setQuotaPause({ agent: "director", studio, retryAfter, until: retryAfter != null ? Date.now() + retryAfter * 1000 : null });
            pushEvent({
              kind: "error",
              text: quotaPauseText(studio, lang),
            });
            quotaHit = true;
            return;
          }
          setRefNote(referenceFailNote(err, lang));
        }
      }
      if (!alive()) return;
      if (!buildName && activeReference) {
        buildName = deriveMapName({ title: refTitle, blueprint: activeReference, prompt: rawBrief });
        setMapName(buildName);
      }
      const brief = expandBrief(buildName, rawBrief, lang, referencePromptLine(activeReference, activeFocus));
      jobPrompt = resume
        ? (checkpoint?.prompt ?? "").trim()
        : brief
          ? `${brief} · กฎที่เรียนรู้: ${evolutionPromptLine(evolutionRef.current)}`
          : "";
      if (!jobPrompt) return;
      if (resume) {
        setOutputs({ ...nextOutputs });
        setStatuses((prev) => {
          const next = { ...prev };
          for (const id of AGENT_ORDER) {
            if (nextOutputs[id]) next[id] = "done";
          }
          return next;
        });
      }
      handoff = checkpoint?.handoff ?? {
        prompt: jobPrompt.slice(0, 240),
        mapName: buildName || null,
        reference: activeReference,
        referenceFocus: activeFocus.label,
        existingMap: uploadedMap?.summary ?? null,
      };

      const forgeMode = maxPerformanceMode();
      const tokenBudget = Math.max(settings.tokenBudget, MAX_PERFORMANCE_TOKEN_FLOOR);
      const forgeSettings = { ...settings, tokenMode: forgeMode };
      let halt: "stop" | "quota" | "fail" | null = null;

      const pauseForQuota = (agent: AgentId, err: unknown, studio: "grok" | "codex") => {
        const retryAfter = err && typeof err === "object" && "retryAfter" in err && typeof err.retryAfter === "number" ? err.retryAfter : null;
        quotaCheckpointRef.current = {
          prompt: jobPrompt,
          startIndex: AGENT_ORDER.indexOf(agent),
          outputs: { ...nextOutputs },
          handoff,
          tokensIn,
          tokensOut,
          tokensSaved,
          cost,
          model3dUrl,
          model3dNote,
          mapName: buildName,
          reference: activeReference,
          referenceFocus: activeFocus.label,
        };
        setStatuses((s) => ({ ...s, [agent]: "waiting" }));
        setQuotaPause({
          agent,
          studio,
          retryAfter,
          until: retryAfter != null ? Date.now() + retryAfter * 1000 : null,
        });
        pushEvent({
          agent,
          kind: "error",
          text: quotaPauseText(studio, lang),
        });
        quotaHit = true;
        halt = "quota";
        abort.abort();
      };

      const runForgeAgent = async (agent: AgentId) => {
        const index = AGENT_ORDER.indexOf(agent);
        if (index < startIndex || nextOutputs[agent] || halt) return;
        if (!alive()) {
          halt = "stop";
          return;
        }
        await waitIfPaused();
        if (!alive() || halt) {
          halt = halt ?? "stop";
          return;
        }
        if (agent === "planner") await waitForGate("G0", agent);
        if (agent === "builder") await waitForGate("G1", agent);
        if (agent === "hunter") await waitForGate("G2", agent);
        if (!alive() || halt) {
          halt = halt ?? "stop";
          return;
        }
        if (!settings.enabled[agent]) {
          setStatuses((s) => ({ ...s, [agent]: "skipped" }));
          pushEvent({
            agent,
            kind: "info",
            text: t(lang, `${AGENT_META[agent].titleTh} ถูกปิดเพื่อประหยัด Token`, `${AGENT_META[agent].titleEn} skipped to save tokens`),
          });
          return;
        }

        const projected = tokensIn + tokensOut + AGENT_META[agent].budget[forgeMode];
        if (projected > tokenBudget && agent !== "packager") {
          setStatuses((s) => ({ ...s, [agent]: "error" }));
          const msg = t(lang, `ชนงบ Token ที่ ${tokenBudget}`, `Hit token budget of ${tokenBudget}`);
          setErrors((e) => [...e, msg]);
          pushEvent({ agent, kind: "error", text: msg });
          halt = "fail";
          return;
        }

        handoff = { ...handoff, evolution: evolutionHandoff(evolutionRef.current, agent) };
        setStatuses((s) => ({ ...s, [agent]: "running" }));
        setSelected(agent);
        patchBuildClock(markStageStart(buildClockRef.current, agent));
        pushEvent({
          agent,
          kind: "info",
          text: t(lang, `${AGENT_META[agent].titleTh} เริ่มทำงาน`, `${AGENT_META[agent].titleEn} started`),
        });
        recordOps({
          division: "สร้างเกม",
          action: `${AGENT_META[agent].titleTh} · ${lang === "th" ? "กำลังทำ" : "In progress"}`,
          result: AGENT_META[agent].doingTh,
        });

        const rolePrompt = `${jobPrompt} · ${evolutionPromptLine(evolutionRef.current, agent)}`;
        const cfg = resolveProvider(forgeSettings, agent);
        const cacheKey = hashKey(
          compactJson({ agent, prompt: rolePrompt, mode: forgeMode, provider: cfg.provider, model: cfg.model, handoff }),
        );

        let output: AgentOutput | null = null;
        const cached = settings.cacheEnabled ? readCache(cacheKey) : null;
        if (cached) {
          const json = parseModelJson(cached);
          const cachedOutput: AgentOutput = {
            summary: summarizeLive(agent, json, lang),
            json,
            tokensIn: 0,
            tokensOut: 0,
            provider: cfg.provider,
            model: cfg.model,
            cached: true,
          };
          if (validateAgentOutput(agent, cachedOutput, { reference: activeReference }).ok) {
            output = cachedOutput;
            tokensSaved += AGENT_META[agent].budget[forgeMode];
          }
        }
        if (!output && cfg.provider === "demo") {
          try {
            await sleep(agent === "packager" ? 420 : 700, signal);
          } catch (err) {
            if (isAbortError(err) || !alive()) {
              halt = halt ?? "stop";
              return;
            }
            throw err;
          }
          if (!alive() || halt) {
            halt = halt ?? "stop";
            return;
          }
          output = demoOutput(agent, rolePrompt, lang, handoff);
        }
        if (!output) {
          try {
            output = await runWatchedLive({
              agent,
              cfg,
              prompt: rolePrompt,
              handoff,
              mode: forgeMode,
              lang,
              signal,
              reference: activeReference,
              peers: {
                reference: activeReference,
                referenceFocus: activeFocus.label,
                director: nextOutputs.director?.json ?? null,
                planner: nextOutputs.planner?.json ?? null,
                artist: nextOutputs.artist?.json ?? null,
              },
              onRecover: (_mode, reasons) => {
                replaceForgeAgent(agent, reasons.slice(0, 3).join(" · ") || "invalid_output");
                pushEvent({
                  agent,
                  kind: "info",
                  text: t(lang, "ถอนตัว · เปลี่ยนตัวใหม่แทนทันที", "Terminated the faulty agent and spawned a replacement"),
                });
                if (reasons.length) {
                  pushEvent({ agent, kind: "info", text: reasons.slice(0, 3).join(" · ") });
                }
              },
            });
          } catch (err) {
            if (!alive() || isAbortError(err)) {
              halt = halt ?? "stop";
              return;
            }
            if (isQuotaError(err) && settings.pauseOnQuota) {
              pauseForQuota(agent, err, AGENT_META[agent].studio);
              return;
            }
            const msg = err instanceof Error ? err.message : "live_failed";
            replaceForgeAgent(agent, msg);
            setErrors((e) => [...e, `${AGENT_META[agent].titleTh}: ${msg}`]);
            setStatuses((s) => ({ ...s, [agent]: "error" }));
            if (AGENT_META[agent].critical) {
              pushEvent({ agent, kind: "error", text: msg });
              quotaHit = true;
              halt = "fail";
              return;
            }
            output = demoOutput(agent, rolePrompt, lang, handoff);
            output.summary = `${output.summary} · ${t(lang, "ไม่ใช้โควต้า · งานเสริม", "No quota · supporting task")}`;
          }
        }

        if (!output || !alive() || halt) {
          halt = halt ?? "stop";
          return;
        }
        const watched = validateAgentOutput(agent, output, { reference: activeReference });
        if (!watched.ok) {
          const msg = t(lang, `ผลลัพธ์ของ ${AGENT_META[agent].titleTh} ไม่ผ่านการตรวจสอบ`, `${AGENT_META[agent].titleEn} output failed validation`);
          replaceForgeAgent(agent, watched.reasons.join(" · ") || "invalid_output");
          setErrors((e) => [...e, msg]);
          setStatuses((s) => ({ ...s, [agent]: "error" }));
          pushEvent({ agent, kind: "error", text: `${msg} · ${watched.reasons.join(" · ")}` });
          rememberEvolution(evolveAfterBuild(evolutionRef.current, { [agent]: { output, valid: false } }));
          quotaHit = true;
          halt = "fail";
          return;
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
        handoff = { ...handoff, ...output.json, from: agent, mapName: buildName || null, reference: activeReference, referenceFocus: activeFocus.label, existingMap: uploadedMap?.summary ?? null };
        setStatuses((s) => ({ ...s, [agent]: "done" }));
        patchBuildClock(
          markStageProgress(
            buildClockRef.current,
            Object.fromEntries(
              AGENT_ORDER.map((id) => [
                id,
                nextOutputs[id] || id === agent ? "done" : settings.enabled[id] ? "idle" : "skipped",
              ]),
            ) as Record<AgentId, NodeStatus>,
            settings.enabled,
          ),
        );
        setUsage({
          tokensIn,
          tokensOut,
          tokensSaved,
          costUsd: cost,
          contextPct: Math.min(96, 12 + Math.round(((tokensIn + tokensOut) / Math.max(tokenBudget, 1)) * 80)),
        });
        pushEvent({
          agent,
          kind: "handoff",
          text: output.summary,
        });

        if (agent === "artist") {
          const vendor =
            settings.prefer3d === "tripo" || (settings.prefer3d === "auto" && settings.tripoKey)
              ? "tripo"
              : settings.prefer3d === "meshy" || (settings.prefer3d === "auto" && settings.meshyKey)
                ? "meshy"
                : null;
          const key = vendor === "tripo" ? settings.tripoKey : settings.meshyKey;
          if (vendor && key) {
            try {
              model3dUrl = await call3d({ vendor, apiKey: key, prompt: jobPrompt.slice(0, 200), signal });
              if (!alive()) {
                halt = "stop";
                return;
              }
              model3dNote = model3dUrl
                ? t(lang, `ได้โมเดลจาก ${vendor}`, `Received a model from ${vendor}`)
                : t(lang, `${vendor} ยังประมวลผลไม่เสร็จ ใช้ procedural แทน`, `${vendor} is still processing; using procedural fallback`);
            } catch (err) {
              if (!alive() || isAbortError(err)) {
                halt = "stop";
                return;
              }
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
      };

      const runCompanion = async (stage: (typeof DUAL_STAGES)[number], lane: "grok" | "codex") => {
        if (halt || !alive()) return;
        const cfg = resolveLaneProvider(settings, lane);
        try {
          if (cfg.provider === "demo") {
            await sleep(520, signal);
          } else {
            const result = await callModel({
              config: cfg,
              system: companionSystemPrompt(stage, lane),
              user: compactJson({ stage: stage.id, prompt: jobPrompt.slice(0, 800), handoff, mapName: buildName }),
              maxTokens: laneBudget(lane),
              signal,
            });
            tokensIn += result.tokensIn;
            tokensOut += result.tokensOut;
            const json = parseModelJson(result.text);
            handoff = {
              ...handoff,
              dual: {
                ...((handoff.dual as Record<string, unknown>) || {}),
                [stage.id]: {
                  ...(((handoff.dual as Record<string, Record<string, unknown>>) || {})[stage.id] || {}),
                  [lane]: json,
                },
              },
            };
          }
          if (cfg.provider === "demo") {
            handoff = {
              ...handoff,
              dual: {
                ...((handoff.dual as Record<string, unknown>) || {}),
                [stage.id]: {
                  ...(((handoff.dual as Record<string, Record<string, unknown>>) || {})[stage.id] || {}),
                  [lane]: demoCompanionJson(stage, lane, buildName || "Map"),
                },
              },
            };
          }
        } catch (err) {
          if (!alive() || isAbortError(err)) {
            halt = halt ?? "stop";
            return;
          }
          if (isQuotaError(err) && settings.pauseOnQuota) {
            pauseForQuota(lane === "grok" ? "director" : "scripter", err, lane);
          }
        }
      };

      const runLane = async (stage: (typeof DUAL_STAGES)[number], lane: "grok" | "codex", agents: AgentId[]) => {
        setDualLanes((prev) => ({
          ...prev,
          grokBusy: lane === "grok" ? true : prev.grokBusy,
          codexBusy: lane === "codex" ? true : prev.codexBusy,
          grokAction: lane === "grok" ? laneAction(stage, "grok", lang) : prev.grokAction,
          codexAction: lane === "codex" ? laneAction(stage, "codex", lang) : prev.codexAction,
          grokModel: resolveLaneProvider(settings, "grok").model,
          codexModel: resolveLaneProvider(settings, "codex").model,
        }));
        for (const agent of agents) {
          await runForgeAgent(agent);
          if (halt || !alive()) break;
        }
        if (!agents.length && !halt && alive()) await runCompanion(stage, lane);
        setDualLanes((prev) => ({
          ...prev,
          grokBusy: lane === "grok" ? false : prev.grokBusy,
          codexBusy: lane === "codex" ? false : prev.codexBusy,
        }));
      };

      for (const stage of DUAL_STAGES) {
        if (halt || !alive()) break;
        await waitIfPaused();
        if (halt || !alive()) break;
        const stageAgents = [...stage.grok, ...stage.codex];
        if (stageAgents.length && stageAgents.every((id) => nextOutputs[id] || settings.enabled[id] === false || AGENT_ORDER.indexOf(id) < startIndex)) {
          continue;
        }
        pushEvent({
          kind: "info",
          text: t(lang, `โหมดประสิทธิภาพสูงสุด · Grok และ Codex ทำงานคู่ขนานขั้น ${stage.id}`, `Max-performance · Grok and Codex running in parallel on ${stage.id}`),
        });
        await Promise.all([runLane(stage, "grok", stage.grok), runLane(stage, "codex", stage.codex)]);
      }

      if (alive() && !quotaHit) {
        const bundle = assembleArtifacts(jobPrompt, lang, nextOutputs, model3dUrl, model3dNote, buildName, activeReference, activeFocus);
        if (!settings.enabled.hunter) {
          bundle.qa.issues.push(t(lang, "ข้ามการหาบัคตามที่ปิดโหนด", "Bug hunting was skipped"));
        }
        setArtifacts(bundle);
        if (!bundle.qa.ok) {
          setErrors((e) => [...e, ...bundle.qa.issues.slice(0, 6)]);
          pushEvent({
            kind: "error",
            text: t(lang, "ตรวจก่อนรวมไฟล์ไม่ผ่าน จึงยังไม่เขียนทับไฟล์แมพ", "Pre-merge QA failed, so the map file was not overwritten"),
          });
        }
        const finished = AGENT_ORDER.every((id) => !settings.enabled[id] || nextOutputs[id]);
        if (finished) {
          rememberEvolution(
            evolveAfterBuild(
              evolutionRef.current,
              Object.fromEntries(
                AGENT_ORDER.map((id) => [
                  id,
                  settings.enabled[id]
                    ? { output: nextOutputs[id] ?? null, valid: Boolean(nextOutputs[id]) }
                    : { output: null, valid: false, skipped: true },
                ]),
              ),
            ),
          );
        }
        if (uploadedMap && sourceFileRef.current && bundle.qa.ok) {
          try {
            patchBuildClock(startMergeClock(buildClockRef.current));
            const saved = await mergeLinkedMap(sourceFileRef.current, bundle, buildName);
            if (!alive()) return;
            setMergedFile(saved);
            if (saved.note) setUploadNote(saved.note);
            if (autoSave && fileHandleRef.current && alive()) {
              await writeLinkedFile(fileHandleRef.current, saved.bytes);
              if (!alive()) return;
              setToast(
                t(
                  lang,
                  `บันทึกอัปเดตลง ${uploadedMap.fileName} แล้ว — เปิดหรือรีโหลดใน Roblox Studio ได้เลย`,
                  `Saved updates to ${uploadedMap.fileName}. Open or reload it in Roblox Studio.`,
                ),
              );
            }
          } catch (err) {
            if (!alive() || isAbortError(err)) return;
            const msg = err instanceof Error ? err.message : "merge_failed";
            setErrors((e) => [...e, msg]);
            setMergedFile(null);
          }
        } else if (!bundle.qa.ok) {
          setMergedFile(null);
        } else {
          setMergedFile(null);
        }
        if (!alive()) return;
        pushEvent({
          kind: bundle.qa.ok ? "export" : "error",
          text: !bundle.qa.ok
            ? t(lang, "ตรวจก่อนรวมไฟล์ไม่ผ่าน ไฟล์แมพที่โหลดไว้ยังไม่ถูกเขียนทับ", "Pre-merge QA failed. The loaded map file was left unchanged.")
            : uploadedMap
              ? t(lang, "รวมงาน AI เข้าไฟล์แมพแล้ว พร้อมดาวน์โหลด", "Merged the AI work into the map file. Ready to download.")
              : t(lang, "พร้อมส่งออกไฟล์แมพใหม่", "Ready to export the new map file"),
        });
      }
    } finally {
      if (runId === runIdRef.current) {
        if (stopRef.current) {
          if (!buildClockRef.current.stopped) patchBuildClock(stopBuildClock(buildClockRef.current));
        } else if (quotaHit) {
          patchBuildClock(pauseBuildClock(buildClockRef.current));
        } else {
          patchBuildClock(
            finishBuildClock(
              buildClockRef.current,
              Object.fromEntries(
                AGENT_ORDER.map((id) => [id, nextOutputs[id] ? "done" : settings.enabled[id] ? "idle" : "skipped"]),
              ) as Record<AgentId, NodeStatus>,
              settings.enabled,
            ),
          );
        }
        runningRef.current = false;
        setRunning(false);
        setPaused(false);
        pausedRef.current = false;
        setDualLanes((prev) => ({ ...prev, grokBusy: false, codexBusy: false }));
      }
    }
  }

  function togglePause() {
    const next = !pausedRef.current;
    pausedRef.current = next;
    setPaused(next);
    patchBuildClock(next ? pauseBuildClock(buildClockRef.current) : resumeBuildClock(buildClockRef.current));
  }

  function stopRun() {
    if (!runningRef.current) return;
    stopRef.current = true;
    runIdRef.current += 1;
    runAbortRef.current?.abort();
    pausedRef.current = false;
    gateRef.current?.();
    gateRef.current = null;
    quotaCheckpointRef.current = null;
    setQuotaPause(null);
    setWaitingGate(null);
    setPaused(false);
    patchBuildClock(stopBuildClock(buildClockRef.current));
    setStatuses((prev) => {
      const next = { ...prev };
      for (const id of AGENT_ORDER) {
        if (next[id] === "running" || next[id] === "waiting") next[id] = "idle";
      }
      return next;
    });
    runningRef.current = false;
    setRunning(false);
    setDualLanes((prev) => ({ ...prev, grokBusy: false, codexBusy: false }));
    pushEvent({ kind: "info", text: t(lang, "หยุดการสร้างแล้ว", "Build stopped") });
    recordOps({
      division: "สร้างเกม",
      action: t(lang, "หยุดการสร้าง", "Stop Build"),
      result: t(lang, "หยุดการสร้างแล้ว · ไฟล์แมพที่โหลดไว้ยังอยู่ครบ", "Build stopped · loaded map file unchanged"),
    });
    setToast(t(lang, "หยุดการสร้างแล้ว กดสร้างแมพเพื่อเริ่มใหม่ได้", "Build stopped. You can start a new build."));
  }

  function resumeAfterQuota() {
    if (!quotaCheckpointRef.current || running) return;
    void runWorkflow(quotaCheckpointRef.current.prompt, true);
  }

  async function linkMapFile(file: File, handle: FileSystemFileHandle | null) {
    setUploadNote("");
    setNeedsFilePick(false);
    if (file.size > MAX_ROBLOX_FILE_BYTES) {
      setUploadNote(t(lang, "ไฟล์ใหญ่เกิน 64 MB", "File is larger than 64 MB"));
      return "";
    }
    try {
      const parsed = await parseLinkedMap(file);
      sourceFileRef.current = file;
      fileHandleRef.current = handle;
      setCanOverwrite(Boolean(handle));
      setUploadedMap(parsed);
      setMergedFile(null);
      setArtifacts(null);
      setOutputs({});
      setStatuses({ ...IDLE });
      patchBuildClock(emptyBuildClock());
      setSelected("director");
      setTimeline([]);
      setErrors([]);
      setUsage(emptyUsage());
      if (!mapName.trim()) setMapName(file.name.replace(/\.(rbxlx|rbxmx|rbxl|rbxm)$/i, ""));
      return t(
        lang,
        `เชื่อมต่อไฟล์แมพ ${file.name} เรียบร้อยแล้วค่ะ พร้อมสร้างแมพได้เลย`,
        `Linked map file ${file.name}. Ready to build.`,
      );
    } catch (error) {
      sourceFileRef.current = null;
      fileHandleRef.current = null;
      setCanOverwrite(false);
      setUploadedMap(null);
      const detail = error instanceof Error && error.message ? error.message : "parse_failed";
      setUploadNote(
        t(
          lang,
          `อ่านไฟล์แมพไม่สำเร็จ (${detail}) ใช้ไฟล์ .rbxl .rbxlx .rbxm หรือ .rbxmx`,
          `Could not read the map (${detail}). Use a .rbxl, .rbxlx, .rbxm, or .rbxmx file.`,
        ),
      );
      return t(lang, `อ่านไฟล์แมพไม่สำเร็จค่ะ (${detail})`, `I could not read that map file (${detail}).`);
    }
  }

  async function onMapFile(file: File | undefined, handle: FileSystemFileHandle | null = null) {
    if (!file) return;
    const line = await linkMapFile(file, handle);
    if (line) await botRef.current?.speakLine(line);
  }

  function downloadUpdatedMap() {
    if (mergedFile) {
      downloadBytes(mergedFile.fileName, mergedFile.bytes);
      return;
    }
    if (artifacts) downloadBytes(`${safeDownloadName(mapName || artifacts.map.name)}.rbxmx`, new TextEncoder().encode(artifacts.rbxmx));
  }

  function downloadBlenderScript() {
    if (!artifacts) return;
    downloadBytes(blenderScriptName(mapName || artifacts.title), new TextEncoder().encode(artifacts.blenderScript));
  }

  function downloadBlenderBat() {
    if (!artifacts) return;
    downloadBytes(blenderBatName(mapName || artifacts.title), new TextEncoder().encode(artifacts.blenderBat));
  }

  function downloadBytes(filename: string, bytes: Uint8Array) {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], { type: "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function saveBackToFile() {
    if (!mergedFile || !fileHandleRef.current || !uploadedMap) return;
    setSaving(true);
    try {
      await writeLinkedFile(fileHandleRef.current, mergedFile.bytes);
      setToast(
        t(
          lang,
          `บันทึกอัปเดตลง ${uploadedMap.fileName} แล้ว — เปิดหรือรีโหลดใน Roblox Studio ได้เลย`,
          `Saved updates to ${uploadedMap.fileName}. Open or reload it in Roblox Studio.`,
        ),
      );
    } catch {
      setSyncNote(t(lang, "บันทึกทับไฟล์เดิมไม่สำเร็จ ลองดาวน์โหลดไฟล์ใหม่แทน", "Could not overwrite the original file. Download a new copy instead."));
    } finally {
      setSaving(false);
    }
  }

  function openSettings() {
    setSettingsOpen(true);
  }

  async function connectStudio(fromGesture = false) {
    if (uploadedMap) {
      return t(
        lang,
        `เชื่อมต่อไฟล์แมพ ${uploadedMap.fileName} เรียบร้อยแล้วค่ะ พร้อมสร้างแมพได้เลย`,
        `Linked map file ${uploadedMap.fileName}. Ready to build.`,
      );
    }
    try {
      const picked = await pickMapFile();
      const line = await linkMapFile(picked.file, picked.handle);
      return line || t(lang, "เลือกไฟล์แมพไม่สำเร็จค่ะ", "The map file could not be linked.");
    } catch (error) {
      if (isPickerAbort(error)) {
        return t(lang, "ยังไม่ได้เลือกไฟล์แมพค่ะ", "No map file was selected.");
      }
      if (!fromGesture || isPickerGestureError(error)) {
        setNeedsFilePick(true);
        return t(lang, "กดเลือกไฟล์แมพได้เลยค่ะ", "Tap Choose map file to continue.");
      }
      setNeedsFilePick(true);
      return t(lang, "กดเลือกไฟล์แมพได้เลยค่ะ", "Tap Choose map file to continue.");
    }
  }

  async function chooseMapFromGesture() {
    const line = await connectStudio(true);
    await botRef.current?.speakLine(line);
  }

  const botPrefs = loadBotPrefs();
  const selectedMeta = selected ? AGENT_META[selected] : null;
  const selectedOutput = selected ? outputs[selected] : undefined;

  function updateBotPref(patch: Partial<ReturnType<typeof loadBotPrefs>>) {
    saveBotPrefs({ ...loadBotPrefs(), ...patch, name: botName });
    setPrefsEpoch((value) => value + 1);
  }

  async function speakConnect() {
    setZone("map");
    const line = await connectStudio(true);
    await botRef.current?.speakLine(line);
  }

  function sendMapIdea(idea: NovaMapIdea) {
    const key = `${idea.name}|${idea.prompt}`;
    if (lastMapIdeaRef.current === key) {
      setZone("map");
      setToast(t(lang, "แนวคิดนี้ส่งไปแล้ว ตรวจแล้วกดสร้างแมพได้เลย", "This idea is already in the Map Builder. Review it, then build when ready."));
      return;
    }
    lastMapIdeaRef.current = key;
    if (idea.name) setMapName(idea.name);
    if (idea.prompt) setPrompt(idea.prompt);
    setZone("map");
    setToast(t(lang, "ส่งแนวคิดไปโซนสร้างแมพแล้ว ตรวจแล้วกดสร้างแมพได้เลย", "Idea sent to the Map Builder. Review it, then build when ready."));
  }

  function exportPrimary() {
    if (!artifacts) return;
    if (canOverwrite && mergedFile) void saveBackToFile();
    else downloadUpdatedMap();
  }

  function startMapBuild() {
    if ((!prompt.trim() && !mapName.trim() && !refUrl.trim() && !refImages.length) || quotaPause || refBusy || runningRef.current) return;
    void runWorkflow();
  }

  async function prepareReference(signal?: AbortSignal) {
    setRefBusy(true);
    setRefNote("");
    try {
      const openaiKey = settings.demoForced ? "" : keyForProvider(settings, "openai");
      const grokKey = settings.demoForced ? "" : keyForProvider(settings, "grok");
      const pulled = await pullReference({
        url: refUrl.trim(),
        images: refImages.map((image) => image.dataUrl),
        provider: openaiKey ? "openai" : grokKey ? "grok" : undefined,
        model: openaiKey ? settings.astraModel || "gpt-6.3-astra" : grokKey ? routeModel("artist", settings.tokenMode, "grok") : undefined,
        apiKey: openaiKey || grokKey || undefined,
        referenceFocus: normalizeReferenceFocus(refFocusText, refFocusChips).label,
        signal,
      });
      setReference(pulled.blueprint);
      setRefTitle(pulled.title);
      setRefThumb(pulled.thumbnail);
      setRefNote(pulled.note);
      if (!mapName.trim()) setMapName(deriveMapName({ title: pulled.title, blueprint: pulled.blueprint, prompt }));
      return pulled;
    } catch (err) {
      if (isAbortError(err)) throw err;
      if (isQuotaError(err)) {
        setRefNote(quotaPauseText(keyForProvider(settings, "openai") ? "codex" : "grok", lang));
        throw err;
      }
      setRefNote(referenceFailNote(err, lang));
      return null;
    } finally {
      setRefBusy(false);
    }
  }

  async function addReferenceFiles(files: FileList | File[] | null) {
    const incoming = [...(files || [])].filter((file) => /^image\/(png|jpeg|webp)$/.test(file.type));
    if (!incoming.length) return;
    const room = Math.max(0, 3 - refImages.length);
    const next: ReferenceImage[] = [];
    for (const file of incoming.slice(0, room)) {
      try {
        next.push({ id: `${file.name}-${file.size}-${Date.now()}`, name: file.name, dataUrl: await fileToDataUrl(file) });
      } catch {
        setRefNote(t(lang, "ใช้ได้เฉพาะ PNG JPG หรือ WEBP ไม่เกิน 2 MB", "Use PNG, JPG, or WEBP up to 2 MB"));
      }
    }
    if (!next.length) return;
    const images = [...refImages, ...next].slice(0, 3);
    setRefImages(images);
    setRefThumb(images[0]?.dataUrl || "");
    try {
      setRefBusy(true);
      const openaiKey = settings.demoForced ? "" : keyForProvider(settings, "openai");
      const grokKey = settings.demoForced ? "" : keyForProvider(settings, "grok");
      const pulled = await pullReference({
        url: refUrl.trim(),
        images: images.map((image) => image.dataUrl),
        provider: openaiKey ? "openai" : grokKey ? "grok" : undefined,
        model: openaiKey ? settings.astraModel || "gpt-6.3-astra" : grokKey ? routeModel("artist", settings.tokenMode, "grok") : undefined,
        apiKey: openaiKey || grokKey || undefined,
        referenceFocus: normalizeReferenceFocus(refFocusText, refFocusChips).label,
      });
      setReference(pulled.blueprint);
      setRefTitle(pulled.title);
      setRefThumb(pulled.thumbnail || images[0].dataUrl);
      if (!mapName.trim()) setMapName(deriveMapName({ title: pulled.title, blueprint: pulled.blueprint, prompt }));
    } catch (err) {
      if (isQuotaError(err)) {
        setRefNote(quotaPauseText(keyForProvider(settings, "openai") ? "codex" : "grok", lang));
      } else {
        setRefNote(referenceFailNote(err, lang));
      }
    } finally {
      setRefBusy(false);
    }
  }

  function applyStyleChip(label: string) {
    setPrompt((current) => {
      const base = current.trim();
      if (!base) return label;
      if (base.includes(label)) return base;
      return `${base} · ${label}`;
    });
  }

  return (
    <div className="site studio-shell">
      <header className="topbar">
        <div className="brand-lockup">
          <AetherforgeMark />
          <div className="brand-copy">
            <strong>AETHERFORGE</strong>
            <small>AI Enterprise · Live Divisions</small>
          </div>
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
          <DeviceBadge lang={lang} />
          <a className="connect-pill world-studio-link" href="/Aetherforge.html">
            {t(lang, "World Studio", "World Studio")}
          </a>
          <button className="icon-quiet" type="button" onClick={openSettings} aria-label={t(lang, "ตั้งค่า", "Settings")}>
            ⚙
          </button>
          <button
            className={`connect-pill ${studioConnected ? "on" : ""}`}
            type="button"
            onClick={() => void speakConnect()}
            aria-label={t(lang, "เชื่อมต่อ Roblox Studio", "Connect Roblox Studio")}
          >
            <i />
            {studioConnected && uploadedMap
              ? t(lang, `เชื่อมต่อแล้ว · ${uploadedMap.fileName}`, `Connected · ${uploadedMap.fileName}`)
              : (
                <>
                  <span className="connect-full">{t(lang, "เชื่อมต่อ Roblox Studio", "Connect Roblox Studio")}</span>
                  <span className="connect-short">{t(lang, "เชื่อมต่อ", "Connect")}</span>
                </>
              )}
          </button>
        </div>
      </header>

      <PcTelemetryHud lang={lang} onOpenSetup={() => setZone("apps")} />

      <EnterpriseOrgChart lang={lang} active={zone} onOpen={setZone} />

      <nav className="zone-switch" aria-label={t(lang, "สลับแผนกบริษัท", "Switch corporation division")}>
        <button
          type="button"
          className={zone === "map" ? "on" : ""}
          aria-pressed={zone === "map"}
          onClick={() => setZone("map")}
        >
          <b>{t(lang, "🎮 แผนกสร้างเกม", "🎮 Game Forge")}</b>
          <span>{t(lang, "Roblox Studio ไฟล์ แนวทาง และทีมผลิต", "Roblox Studio files, direction, and production team")}</span>
        </button>
        <button
          type="button"
          className={zone === "nova" ? "on" : ""}
          aria-pressed={zone === "nova"}
          onClick={() => setZone("nova")}
        >
          <b>{t(lang, "💬 แผนก AI พูดคุย", "💬 NOVA Companion")}</b>
          <span>{t(lang, "คุยเล่น ปรึกษา และสั่งงานด้วยเสียง", "Casual talk, advice, and voice commands")}</span>
        </button>
        <button
          type="button"
          className={zone === "research" ? "on" : ""}
          aria-pressed={zone === "research"}
          onClick={() => setZone("research")}
        >
          <b>{t(lang, "🔎 แผนก AI ค้นหาข้อมูล", "🔎 Deep Search")}</b>
          <span>{t(lang, "ค้นเว็บลึก ตรวจแหล่ง และสรุปคำตอบ", "Deep web research, source checks, and answers")}</span>
        </button>
        <button
          type="button"
          className={zone === "apps" ? "on" : ""}
          aria-pressed={zone === "apps"}
          onClick={() => setZone("apps")}
        >
          <b>{t(lang, "💻 แผนกแอปในเครื่อง", "💻 Local Apps")}</b>
          <span>{t(lang, "เปิดแอปในเครื่องและสถานะเครื่องกับเครือข่าย", "Local app launchers and device network status")}</span>
        </button>
        <button
          type="button"
          className={zone === "sheet" ? "on" : ""}
          aria-pressed={zone === "sheet"}
          onClick={() => setZone("sheet")}
        >
          <b>{t(lang, "📊 ชีตสรุปเรียลไทม์", "📊 Summary Sheet")}</b>
          <span>{t(lang, "ตารางสดของทุกแผนก ตัวแทน และสถานะเครื่อง", "Live sheet of every division, agent, and device")}</span>
        </button>
      </nav>

      <nav className="mobile-dock" aria-label={t(lang, "เมนูมือถือ", "Mobile navigation")}>
        <button type="button" className={zone === "map" ? "on" : ""} onClick={() => setZone("map")}>
          {t(lang, "สร้างเกม", "Forge")}
        </button>
        <button type="button" className={zone === "nova" ? "on" : ""} onClick={() => setZone("nova")}>
          {t(lang, "พูดคุย", "NOVA")}
        </button>
        <button type="button" className={zone === "research" ? "on" : ""} onClick={() => setZone("research")}>
          {t(lang, "ค้นหา", "Search")}
        </button>
        <button type="button" className={zone === "apps" ? "on" : ""} onClick={() => setZone("apps")}>
          {t(lang, "แอป", "Apps")}
        </button>
        <button type="button" className={zone === "sheet" ? "on" : ""} onClick={() => setZone("sheet")}>
          {t(lang, "ชีต", "Sheet")}
        </button>
      </nav>

      {quotaPause ? (
        <div className="quota-banner" role="status">
          <p>{quotaPauseText(quotaPause.studio, lang)}</p>
          {quotaLeft != null ? (
            <span>{t(lang, `ลองใหม่ได้ใน ${quotaLeft} วินาที`, `Retry in ${quotaLeft}s`)}</span>
          ) : null}
          <button className="primary-export" type="button" onClick={resumeAfterQuota} disabled={running || (quotaLeft != null && quotaLeft > 0)}>
            {t(lang, "ทำต่อเมื่อโควต้ารีเซ็ต", "Resume when quota resets")}
          </button>
        </div>
      ) : null}

      {zone === "map" ? (
        <AiStatusStrip lang={lang} status={aiStatus} busy={aiStatusBusy} onRefresh={() => void refreshAiStatus()} />
      ) : null}

      <main className={`workspace-grid map-workspace${zone === "map" ? "" : " is-hidden"}`}>
        <section className="zone zone-builder">
          <div className="nova-scroll">
          {uploadedMap ? (
            <div className="file-card">
              <div className="file-row">
                <span>{uploadedMap.fileName}</span>
                <button
                  type="button"
                  className="icon-quiet"
                  onClick={() => {
                    sourceFileRef.current = null;
                    fileHandleRef.current = null;
                    setCanOverwrite(false);
                    setUploadedMap(null);
                    setMergedFile(null);
                    setUploadNote("");
                  }}
                  aria-label={t(lang, "เอาไฟล์ออก", "Remove file")}
                >
                  ×
                </button>
              </div>
              <label className="check">
                <input type="checkbox" checked={autoSave} onChange={(e) => setAutoSave(e.target.checked)} />
                {t(lang, "บันทึกอัตโนมัติเมื่อสร้างเสร็จ", "Save automatically when generation finishes")}
              </label>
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
                void onMapFile(e.dataTransfer.files?.[0]);
              }}
            >
              <button type="button" onClick={() => void chooseMapFromGesture()}>
                {t(lang, "+ วางไฟล์แมป (.rbxl / .rbxlx / .rbxm / .rbxmx)", "+ Drop map file (.rbxl / .rbxlx / .rbxm / .rbxmx)")}
              </button>
            </div>
          )}
          {needsFilePick ? (
            <button className="pick-file" type="button" onClick={() => void chooseMapFromGesture()}>
              {t(lang, "เลือกไฟล์แมพ (.rbxl / .rbxlx / .rbxm / .rbxmx)", "Choose map file (.rbxl / .rbxlx / .rbxm / .rbxmx)")}
            </button>
          ) : null}
          {uploadNote ? <p className="upload-note">{uploadNote}</p> : null}

          <div className="map-fields">
            <label>
              {t(lang, "ชื่อแมพ", "Map name")}
              <input
                value={mapName}
                onChange={(e) => setMapName(e.target.value)}
                placeholder={t(lang, "เมืองอนาคต", "Cyber City Obby")}
              />
            </label>
            <label>
              {t(lang, "Prompt สร้างแมพ / แนวทางของแมพ", "Map creation prompt / direction")}
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={t(lang, "เช่น Obby ลอยฟ้าในเมืองอนาคต มีจุดเซฟและแสงนีออน", "e.g. A floating Obby through a neon future city")}
                rows={3}
              />
            </label>
            <div
              className="reference-box"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void addReferenceFiles(e.dataTransfer.files);
              }}
              onPaste={(e) => {
                const files = [...e.clipboardData.files].filter((file) => file.type.startsWith("image/"));
                if (files.length) {
                  e.preventDefault();
                  void addReferenceFiles(files);
                }
              }}
            >
              <span>{t(lang, "ภาพ / ลิงก์อ้างอิง (ไม่บังคับ)", "Reference image / link (optional)")}</span>
              <div className="reference-link">
                <input
                  value={refUrl}
                  onChange={(e) => setRefUrl(e.target.value)}
                  placeholder={t(lang, "วางลิงก์ TikTok, YouTube, Instagram, X หรือภาพ", "Paste a TikTok, YouTube, Instagram, X, or image link")}
                />
                <button type="button" className="pill" onClick={() => void prepareReference().catch(() => undefined)} disabled={refBusy || (!refUrl.trim() && !refImages.length)}>
                  {t(lang, "ดึงข้อมูล", "Fetch")}
                </button>
              </div>
              <div className="reference-actions">
                <button type="button" className="pill" onClick={() => refInputRef.current?.click()}>
                  {t(lang, "อัปโหลดภาพ", "Upload image")}
                </button>
                <input
                  ref={refInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  multiple
                  hidden
                  onChange={(e) => {
                    void addReferenceFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
                {refImages.map((image) => (
                  <span key={image.id} className="ref-chip">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={image.dataUrl} alt="" />
                    <button
                      type="button"
                      aria-label={t(lang, "เอาภาพออก", "Remove image")}
                      onClick={() => {
                        const next = refImages.filter((item) => item.id !== image.id);
                        setRefImages(next);
                        if (!next.length && !refUrl.trim()) {
                          setReference(null);
                          setRefThumb("");
                        }
                      }}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
              {refUrl.trim() || refImages.length ? (
                <div className="reference-focus">
                  <label>
                    {t(lang, "อยากได้อะไรจากรูป/วิดีโอนี้ (ไม่บังคับ)", "What do you want from this image or video (optional)")}
                    <input
                      value={refFocusText}
                      onChange={(e) => setRefFocusText(e.target.value)}
                      placeholder={t(lang, "เช่น เอาแค่ตึกตรงกลางกับแสงนีออน หรือ เอาเอฟเฟกต์กับท่าทาง", "e.g. only the center tower and neon light, or the effects and poses")}
                    />
                  </label>
                  <div className="style-chips">
                    {REFERENCE_FOCUS_CHIPS.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        className={`pill ${refFocusChips.includes(chip) ? "on" : ""}`}
                        onClick={() => {
                          setRefFocusChips((current) => {
                            if (chip === "เอาทั้งฉาก") return current.includes(chip) ? [] : ["เอาทั้งฉาก"];
                            const withoutFull = current.filter((item) => item !== "เอาทั้งฉาก");
                            return withoutFull.includes(chip) ? withoutFull.filter((item) => item !== chip) : [...withoutFull, chip];
                          });
                        }}
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              {reference ? (
                <div className="ref-summary">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {refThumb ? <img src={refThumb} alt="" /> : null}
                  <span className="ref-swatches">
                    {reference.colorPalette.map((color) => (
                      <i key={color} style={{ background: color }} />
                    ))}
                  </span>
                  <span>{reference.summaryTh}</span>
                </div>
              ) : null}
              {refNote ? <p className="upload-note">{refNote}</p> : null}
            </div>
            <div className="style-chips">
              {["Obby", "RPG แฟนตาซี", "Sci-Fi / อนาคต", "เมือง / RP", "สยองขวัญ", "Tycoon"].map((chip) => (
                <button key={chip} type="button" className="pill" onClick={() => applyStyleChip(chip)}>
                  {chip}
                </button>
              ))}
            </div>
            <div className="build-actions">
              <button className="primary-export build-map" type="button" onClick={startMapBuild} disabled={(!prompt.trim() && !mapName.trim() && !refUrl.trim() && !refImages.length) || running || refBusy}>
                {t(lang, "สร้างแมพ", "Build map")}
              </button>
              {running ? (
                <button className="stop-build" type="button" onClick={stopRun}>
                  {t(lang, "🛑 หยุดการสร้าง (Stop Build)", "🛑 Stop Build")}
                </button>
              ) : null}
            </div>
          </div>
          </div>
        </section>

        <section className="zone zone-pipeline" aria-label={t(lang, "ทีม AI", "AI team")}>
          <BuildTracker
            lang={lang}
            statuses={statuses}
            enabled={settings.enabled}
            running={running}
            paused={paused}
            clock={buildClock}
            hasArtifacts={Boolean(artifacts)}
            dualLanes={dualLanes}
            onStop={stopRun}
          />
          <div className="forge-units">
            <p className="nova-kicker">{t(lang, "GAME FORGE DIVISION", "GAME FORGE DIVISION")}</p>
            <h3>{t(lang, "หน่วยผลิตเกมเฉพาะทาง", "Specialized game-dev units")}</h3>
            <ul>
              {FORGE_UNITS.map((unit) => (
                <li key={unit.id}>
                  <b>{lang === "th" ? unit.titleTh : unit.titleEn}</b>
                  <em className="astra-badge">{t(lang, "Grok + GPT 6.3 Astra", "Grok + GPT 6.3 Astra")}</em>
                </li>
              ))}
            </ul>
          </div>
          <ol className="pipeline role-pipeline">
            {AGENT_ORDER.map((id) => {
              const meta = AGENT_META[id];
              const status = statuses[id];
              return (
                <li key={id} className={`${status === "running" || status === "waiting" ? "active" : ""} ${selected === id ? "selected" : ""}`}>
                  <button type="button" onClick={() => setSelected(id)}>
                    <span>{lang === "th" ? meta.titleTh : meta.titleEn}</span>
                    <em className={`studio-badge ${meta.studio}`}>{t(lang, "Grok + Astra", "Grok + Astra")}</em>
                    <em className="role-version">{versionLabel(evolution[id])}</em>
                    <em className="quota-tag">{meta.critical ? t(lang, "สำคัญ", "Critical") : t(lang, "ไม่ใช้โควต้า · งานเสริม", "No quota · supporting")}</em>
                  </button>
                </li>
              );
            })}
          </ol>
          {selected && selectedMeta ? (
            <div className="role-detail">
              <header>
                <strong>{lang === "th" ? selectedMeta.titleTh : selectedMeta.titleEn}</strong>
                <em className={`studio-badge ${selectedMeta.studio}`}>{t(lang, "Grok + GPT 6.3 Astra", "Grok + GPT 6.3 Astra")}</em>
              </header>
              <p>{lang === "th" ? selectedMeta.roleTh : selectedMeta.roleEn}</p>
              <p className="evolution-summary">
                {versionLabel(evolution[selected])}
                {" · "}
                {t(lang, "คะแนน", "Score")} {evolution[selected].qualityScore}
                {" · "}
                {t(lang, "แทนที่", "Replaced")} {evolution[selected].replacedCount}
              </p>
              <ul className="evolution-rules">
                {evolution[selected].learnedRules.slice(-4).map((rule) => <li key={rule}>{rule}</li>)}
              </ul>
              {evolution[selected].history.length ? (
                <ol className="evolution-history">
                  {evolution[selected].history.slice(-4).map((event) => (
                    <li key={`${event.at}-${event.note}`}>{event.note}</li>
                  ))}
                </ol>
              ) : null}
              {selectedOutput ? (
                <>
                  {selectedOutput.recoveryNote ? (
                    <em className="replace-badge">{selectedOutput.recoveryNote}</em>
                  ) : (
                    <em className="replace-badge">{t(lang, "ผ่านการตรวจสอบ", "Passed validation")}</em>
                  )}
                  <p>{selectedOutput.summary}</p>
                  <pre>{JSON.stringify(selectedOutput.json, null, 2)}</pre>
                  {selected === "sculptor" && artifacts?.blenderPlaceholders?.length ? (
                    <ul className="blender-markers">
                      {artifacts.blenderPlaceholders.map((part) => (
                        <li key={part.id}>
                          {part.name} · Size {part.size.join(" × ")} · CFrame {part.position.join(", ")}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {selected === "sculptor" && artifacts?.blenderScript ? (
                    <pre className="blender-script">{artifacts.blenderScript}</pre>
                  ) : null}
                </>
              ) : (
                <p className="muted">{t(lang, "ยังไม่มีผลลัพธ์ของบทบาทนี้", "This role has no output yet")}</p>
              )}
            </div>
          ) : null}
        </section>

        <section className="zone zone-preview">
          <div className="viewport">
            <MapPreview map={artifacts?.map ?? uploadedMap?.preview ?? null} lang={lang} />
            <p className="viewport-hint">{t(lang, "ลากเพื่อหมุน", "Drag to rotate")}</p>
          </div>
          <div className="export-bar">
            <button className="primary-export" type="button" onClick={exportPrimary} disabled={!artifacts || saving}>
              {canOverwrite && mergedFile
                ? t(lang, "บันทึกทับไฟล์เดิม", "Save over original file")
                : t(lang, "ดาวน์โหลดไฟล์ใหม่", "Download new file")}
            </button>
            {canOverwrite && mergedFile ? (
              <button className="secondary-export" type="button" onClick={downloadUpdatedMap} disabled={!artifacts}>
                {t(lang, "ดาวน์โหลดไฟล์ใหม่", "Download new file")}
              </button>
            ) : null}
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
                      downloadUpdatedMap();
                    }}
                  >
                    {t(lang, "ดาวน์โหลดไฟล์ใหม่", "Download new file")}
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
                  <button
                    type="button"
                    disabled={!artifacts}
                    onClick={() => {
                      setExportMenu(false);
                      downloadBlenderScript();
                    }}
                  >
                    {t(lang, "ดาวน์โหลดสคริปต์ Blender 5.3 (.py)", "Download Blender 5.3 script (.py)")}
                  </button>
                  <button
                    type="button"
                    disabled={!artifacts}
                    onClick={() => {
                      setExportMenu(false);
                      downloadBlenderBat();
                    }}
                  >
                    {t(lang, "ดาวน์โหลดตัวรัน Blender 5.3 (.bat)", "Download Blender 5.3 runner (.bat)")}
                  </button>
                </div>
              ) : null}
            </div>
          </div>
          {artifacts ? (
            <p className="support-note">{t(lang, "ไม่ใช้โควต้า · งานเสริม — แพ็กไฟล์ XML/binary ในเครื่อง", "No quota · supporting task — local XML/binary packaging")}</p>
          ) : null}
          {syncNote ? <p className="sync-note">{syncNote}</p> : null}
          <ZeroErrorLog lang={lang} entries={auditLog} />
        </section>
      </main>

      <section className={`nova-studio${zone === "nova" ? "" : " is-hidden"}`} aria-label={t(lang, "แผนก AI พูดคุย", "NOVA Companion Division")}>
        <BotAssistant
          ref={botRef}
          lang={lang}
          settings={settings}
          botName={botName}
          mapSummary={uploadedMap ? `${uploadedMap.fileName} ${JSON.stringify(uploadedMap.summary)}` : ""}
          mapFileName={uploadedMap?.fileName || ""}
          mapName={mapName}
          prefsEpoch={prefsEpoch}
          onBotName={(name) => setBotName(cleanBotName(name))}
          onConnectCommand={async () => {
            setZone("map");
            return connectStudio(false);
          }}
          onMapName={(name) => setMapName(name)}
          onSendMapIdea={sendMapIdea}
          onSwitchZone={(next) => setZone(next)}
          onResearch={(query) => {
            setResearchSeed(query);
            setZone("research");
          }}
          onAudit={recordAudit}
          onActivity={(event) => {
            setNovaBusy(Boolean(event.busy));
            if (event.busy || event.result === "ready" || event.result === "working") return;
            setLastNovaAt(Date.now());
            recordOps({ division: "พูดคุย", action: event.action, result: event.result });
          }}
        />
        <ZeroErrorLog lang={lang} entries={auditLog.filter((entry) => entry.division === "nova" || entry.division === "forge")} />
      </section>

      <section className={`research-studio${zone === "research" ? "" : " is-hidden"}`} aria-label={t(lang, "แผนก AI ค้นหาข้อมูล", "Deep Search Division")}>
        <ResearchDivision
          lang={lang}
          settings={settings}
          seedQuery={researchSeed}
          onAudit={recordAudit}
          onActivity={(event) => {
            setResearchBusy(Boolean(event.busy));
            if (event.busy || event.result === "working") return;
            setLastResearchAt(Date.now());
            recordOps({ division: "ค้นหาข้อมูล", action: event.action, result: event.result });
          }}
        />
      </section>

      <section className={`apps-studio${zone === "apps" ? "" : " is-hidden"}`} aria-label={t(lang, "แผนกแอปในเครื่อง", "Local Apps Launcher")}>
        <LocalAppsZone lang={lang} />
      </section>

      <section className={`sheet-studio${zone === "sheet" ? "" : " is-hidden"}`} aria-label={t(lang, "ชีตสรุปเรียลไทม์", "Real-Time Summary Sheet")}>
        <SummarySheet
          lang={lang}
          statuses={statuses}
          outputs={outputs}
          evolution={evolution}
          audit={auditLog}
          timeline={timeline}
          ops={ops}
          quotaAgent={quotaPause?.agent ?? null}
          novaBusy={novaBusy}
          researchBusy={researchBusy}
          lastNovaAt={lastNovaAt}
          lastResearchAt={lastResearchAt}
          buildClock={buildClock}
          buildRunning={running}
          buildPaused={paused}
          buildEnabled={settings.enabled}
          hasArtifacts={Boolean(artifacts)}
          dualLanes={dualLanes}
          aiStatus={aiStatus}
          aiStatusBusy={aiStatusBusy}
          onRefreshAiStatus={() => void refreshAiStatus()}
        />
      </section>

      {artifacts && zone === "map" ? (
        <div className="mobile-export">
          <button className="primary-export" type="button" onClick={exportPrimary} disabled={saving}>
            {canOverwrite && mergedFile
              ? t(lang, "บันทึกทับไฟล์เดิม", "Save over original file")
              : t(lang, "ดาวน์โหลดไฟล์ใหม่", "Download new file")}
          </button>
          {canOverwrite && mergedFile ? (
            <button className="secondary-export" type="button" onClick={downloadUpdatedMap}>
              {t(lang, "ดาวน์โหลดไฟล์ใหม่", "Download new file")}
            </button>
          ) : null}
          <button className="secondary-export" type="button" onClick={downloadBlenderScript}>
            {t(lang, "ดาวน์โหลดสคริปต์ Blender 5.3 (.py)", "Download Blender 5.3 script (.py)")}
          </button>
          <button className="secondary-export" type="button" onClick={downloadBlenderBat}>
            {t(lang, "ดาวน์โหลดตัวรัน Blender 5.3 (.bat)", "Download Blender 5.3 runner (.bat)")}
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
              <h3>{t(lang, "สถานะเครื่องและเครือข่าย", "Device and network")}</h3>
              <PcTelemetryHud lang={lang} />
            </section>

            <section>
              <h3>{t(lang, "ธีม", "Theme")}</h3>
              <div className="theme-switch" role="radiogroup" aria-label={t(lang, "ธีมของเว็บ", "Site theme")}>
                {UI_THEMES.map((theme) => {
                  const meta = UI_THEME_META[theme];
                  const active = settings.uiTheme === theme;
                  return (
                    <button
                      key={theme}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={`theme-option ${active ? "on" : ""}`}
                      onClick={() => updateSettings({ uiTheme: theme })}
                    >
                      <span className={`theme-swatch ${theme}`} aria-hidden="true" />
                      <span>
                        <b>{lang === "th" ? meta.nameTh : meta.nameEn}</b>
                        <small>{lang === "th" ? meta.hintTh : meta.hintEn}</small>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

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
                {t(lang, "ชื่อ Bot", "Bot name")}
                <input
                  value={botName}
                  maxLength={24}
                  onChange={(e) => setBotName(e.target.value)}
                  onBlur={() => {
                    const next = cleanBotName(botName);
                    setBotName(next);
                    updateBotPref({ name: next });
                  }}
                />
              </label>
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
                  checked={botPrefs.liveVoice}
                  onChange={(e) => updateBotPref({ liveVoice: e.target.checked, wakeMode: e.target.checked ? false : botPrefs.wakeMode })}
                />
                {t(lang, "โหมดคุยด้วยเสียงต่อเนื่อง", "Hands-free live voice")}
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={botPrefs.wakeMode}
                  onChange={(e) => updateBotPref({ wakeMode: e.target.checked, liveVoice: e.target.checked ? false : botPrefs.liveVoice })}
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
              <h3>{t(lang, "การพัฒนาเอเจนต์", "Agent evolution")}</h3>
              <ul className="evolution-list">
                {AGENT_ORDER.map((id) => (
                  <li key={id}>
                    <b>{lang === "th" ? AGENT_META[id].titleTh : AGENT_META[id].titleEn}</b>
                    <span>{versionLabel(evolution[id])} · {evolution[id].qualityScore} · {t(lang, "แทนที่", "replaced")} {evolution[id].replacedCount}</span>
                    <small>{evolution[id].learnedRules.slice(-1)[0]}</small>
                  </li>
                ))}
              </ul>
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

      {toast ? <div className="toast" role="status">{toast}</div> : null}
    </div>
  );
}

async function runWatchedLive(opts: {
  agent: AgentId;
  cfg: ProviderConfig;
  prompt: string;
  handoff: Record<string, unknown>;
  mode: TokenMode;
  lang: Lang;
  reference: ReferenceBlueprint | null;
  peers: Record<string, unknown>;
  signal?: AbortSignal;
  onRecover: (mode: "consult" | "replace", reasons: string[]) => void;
}): Promise<AgentOutput> {
  let lastReasons: string[] = [];
  return runWithWatchdog({
    agent: opts.agent,
    lang: opts.lang,
    reference: opts.reference,
    onRecover: (mode, reasons) => {
      lastReasons = reasons;
      opts.onRecover(mode, reasons);
    },
    execute: async (_attempt, mode) => {
      const base = autonomousSystemPrompt(opts.agent, SYSTEM_PROMPTS[opts.agent]);
      const system =
        mode === "consult"
          ? consultSystemPrompt(opts.agent, base, lastReasons, opts.peers)
          : mode === "replace"
            ? stricterSystemPrompt(opts.agent, base, lastReasons, opts.peers)
            : base;
      const handoff = mode === "original" ? opts.handoff : { ...opts.handoff, peers: opts.peers, recovery: mode };
      return withTimeout(
        runLive(opts.agent, opts.cfg, opts.prompt, handoff, opts.mode, system, opts.lang, opts.signal),
        50000,
        opts.signal,
      );
    },
  });
}

async function runLive(
  agent: AgentId,
  cfg: ProviderConfig,
  prompt: string,
  handoff: Record<string, unknown>,
  mode: TokenMode,
  system: string,
  lang: Lang,
  signal?: AbortSignal,
): Promise<AgentOutput> {
  const user = agentUserPayload(agent, prompt, handoff, mode);
  const result = await callModel({
    config: cfg,
    system,
    user,
    maxTokens: AGENT_META[agent].budget[mode],
    signal,
  });
  const json = parseModelJson(result.text);
  return {
    summary: summarizeLive(agent, json, lang),
    json,
    tokensIn: result.tokensIn || estimateTokens(user),
    tokensOut: result.tokensOut || estimateTokens(result.text),
    provider: cfg.provider,
    model: cfg.model,
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number, signal?: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      reject(new Error("role_timeout"));
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(abortError());
    }
    signal?.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        reject(err);
      },
    );
  });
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
  const geminiKey = keyForProvider(draft, "gemini");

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
            {t(lang, "Grok + GPT 6.3 Astra Co-op", "Grok + GPT 6.3 Astra Co-op")}
          </button>
          <p className="muted">
            {t(
              lang,
              "ทุกขั้นมี Grok และ GPT 6.3 Astra ร่วมงาน ถ้าโควต้าเต็มจะหยุดงานสำคัญทันทีและไม่ลดรุ่นโมเดล",
              "Every stage is co-piloted by Grok and GPT 6.3 Astra. If quota is exhausted, critical builds pause without downgrading the model.",
            )}
          </p>
          <label>
            {t(lang, "โมเดล Codex สำหรับงานสำคัญ", "Codex model for critical steps")}
            <select
              value={draft.astraModel}
              onChange={(e) => setDraft({ ...draft, astraModel: e.target.value })}
            >
              <option value="gpt-6.3-astra">{ASTRA_LABEL} (gpt-6.3-astra)</option>
              <option value="codex-mini-latest">codex-mini-latest</option>
            </select>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={draft.pauseOnQuota}
              onChange={(e) => setDraft({ ...draft, pauseOnQuota: e.target.checked })}
            />
            {t(lang, "หยุดทันทีเมื่อโควต้า Grok หรือ GPT 6.3 Astra เต็ม และไม่ลดรุ่นโมเดล", "Pause immediately when Grok or GPT 6.3 Astra quota is exhausted, without downgrading the model")}
          </label>
          <p className="muted">
            {t(
              lang,
              "งานสำคัญต้องใช้ Grok หรือ GPT 6.3 Astra · งานเสริม เช่น แพ็กไฟล์ในเครื่อง ใช้ป้าย ไม่ใช้โควต้า · งานเสริม",
              "Critical steps need Grok or GPT 6.3 Astra. Supporting tasks such as local packaging use the No quota badge.",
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
            <label>
              {t(lang, "คีย์ Google Gemini", "Google Gemini API key")}
              <input
                type="password"
                value={geminiKey}
                placeholder="AIza..."
                onChange={(e) => setDraft(withProviderKey(draft, "gemini", e.target.value))}
              />
            </label>
            <label>
              {t(lang, "คีย์ Google Custom Search", "Google Custom Search API key")}
              <input
                type="password"
                value={draft.googleCseKey || ""}
                placeholder="AIza..."
                onChange={(e) => setDraft({ ...draft, googleCseKey: e.target.value })}
              />
            </label>
            <label>
              {t(lang, "รหัสเสิร์ชเอนจิน Google CSE", "Google CSE engine ID")}
              <input
                value={draft.googleCseCx || ""}
                placeholder="cx..."
                onChange={(e) => setDraft({ ...draft, googleCseCx: e.target.value })}
              />
            </label>
            <label>
              {t(lang, "คีย์ Serper", "Serper API key")}
              <input
                type="password"
                value={draft.serperKey || ""}
                placeholder="serper..."
                onChange={(e) => setDraft({ ...draft, serperKey: e.target.value })}
              />
            </label>
          </div>
          <p className="muted">
            {t(
              lang,
              "NOVA ใช้คีย์จากช่องนี้เท่านั้น ถ้ายังไม่มีคีย์ จะใช้สมองสำรองพร้อมผลค้นเว็บสด",
              "NOVA uses keys from these fields only. Without a key, the fallback brain still uses live web findings.",
            )}
          </p>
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
              onChange(draft.coopPreset ? applyGrokCodexCoop(draft) : draft);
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

function DeviceBadge({ lang }: { lang: Lang }) {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const refresh = () => setOnline(navigator.onLine);
    refresh();
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    return () => {
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
    };
  }, []);
  return (
    <span className={`status-pill pc-link-pill ${online ? "on" : ""}`} title={t(lang, "สถานะเครือข่ายของเครื่องนี้", "This device network status")}>
      <i />
      {online ? t(lang, "ออนไลน์", "Online") : t(lang, "ออฟไลน์", "Offline")}
    </span>
  );
}

function referenceFailNote(err: unknown, lang: Lang) {
  const message = err instanceof Error ? err.message : "";
  if (message === "unsupported_image" || message === "image_too_large") {
    return t(lang, "ใช้ได้เฉพาะ PNG JPG หรือ WEBP ไม่เกิน 2 MB", "Use PNG, JPG, or WEBP up to 2 MB");
  }
  return t(lang, "วิเคราะห์ภาพหรือลิงก์ไม่สำเร็จ ลองอีกครั้ง", "Could not analyze the image or link. Try again.");
}

function abortError() {
  const err = new Error("build_stopped");
  err.name = "AbortError";
  return err;
}

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(abortError());
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function safeDownloadName(value: string) {
  const cleaned = value.replace(/[^\p{L}\p{M}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 48);
  return cleaned || "studio-flow-map";
}
