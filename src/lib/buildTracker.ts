import { AGENT_META, AGENT_ORDER } from "./catalog";
import type { AgentId, Lang, NodeStatus } from "./types";

export type BuildStageId = "layout" | "sculpt" | "environment" | "motion" | "luau" | "qa";
export type BuildPhase = "ready" | "running" | "paused" | "done" | "stopped";
export type StageStatus = "done" | "active" | "queued" | "stopped";

export type BuildStageDef = {
  id: BuildStageId;
  agents: AgentId[];
  titleTh: string;
  titleEn: string;
  estimateMs: number;
};

export type BuildClock = {
  startedAt: number | null;
  finishedAt: number | null;
  pausedAt: number | null;
  pausedMs: number;
  stageDurations: Partial<Record<BuildStageId, number>>;
  stageStartedAt: Partial<Record<BuildStageId, number>>;
  agentStartedAt: number | null;
  activeStageId: BuildStageId | null;
  merging: boolean;
  stopped: boolean;
  stoppedStageId: BuildStageId | null;
};

export type BuildStageView = {
  id: BuildStageId;
  index: number;
  title: string;
  status: StageStatus;
  statusLabel: string;
  durationMs: number | null;
  durationLabel: string;
};

export type BuildTrackerView = {
  phase: BuildPhase;
  percent: number;
  step: number;
  stepCount: number;
  stepLabel: string;
  stages: BuildStageView[];
  activeAgentId: AgentId | null;
  activeAgentName: string;
  copilot: string;
  action: string;
  elapsedMs: number;
  elapsedLabel: string;
  etaMs: number | null;
  etaLabel: string;
  estimateTotalMs: number;
  estimateTotalLabel: string;
  totalMs: number | null;
  totalLabel: string;
  headline: string;
};

export const BUILD_STAGES: BuildStageDef[] = [
  {
    id: "layout",
    agents: ["director", "planner"],
    titleTh: "วางโครงสร้างและผังแมพ",
    titleEn: "Layout & Architecture",
    estimateMs: 12_000,
  },
  {
    id: "sculpt",
    agents: ["artist", "sculptor"],
    titleTh: "ปั้นโมเดล 3D ด้วย Blender 5.3",
    titleEn: "3D Sculpting",
    estimateMs: 16_000,
  },
  {
    id: "environment",
    agents: ["vfx", "builder"],
    titleTh: "จัดฉาก สภาพแวดล้อม และแสงสี",
    titleEn: "Environment & Lighting",
    estimateMs: 14_000,
  },
  {
    id: "motion",
    agents: ["animator"],
    titleTh: "ใส่ VFX และแอนิเมชันตัวละคร",
    titleEn: "VFX & Animation",
    estimateMs: 10_000,
  },
  {
    id: "luau",
    agents: ["scripter"],
    titleTh: "เขียนระบบเกมและสคริปต์ Luau",
    titleEn: "Gameplay & Luau",
    estimateMs: 14_000,
  },
  {
    id: "qa",
    agents: ["hunter", "playtester", "packager"],
    titleTh: "ตรวจหาและแก้บั๊ก + รวมไฟล์ .rbxl",
    titleEn: "QA, Bug Fix & Merge",
    estimateMs: 16_000,
  },
];

const ACTION_TH: Record<AgentId, string> = {
  director: "กำลังวางคอนเซปต์ ธีม และกติกาของแมพ",
  planner: "กำลังวางโซนภูมิประเทศ จุดเกิด และเส้นทางหลัก",
  artist: "กำลังออกแบบโมเดลฮีโร่ พร็อพ และโทนฉาก",
  vfx: "กำลังจัดแสง เงา บรรยากาศ และเอฟเฟกต์ฉาก",
  builder: "กำลังวางโครงสร้างและพาร์ทลงในแมพ",
  sculptor: "กำลังปั้นแลนด์มาร์กหลักด้วย Blender 5.3",
  animator: "กำลังใส่แอนิเมชัน ท่าทาง และการเคลื่อนไหวของตัวละคร",
  scripter: "กำลังเขียนระบบเกมและลูปเควสต์ด้วย Luau",
  hunter: "กำลังตรวจหาบั๊ก พาร์ทชนกัน และจุดที่โค้ดพัง",
  playtester: "กำลังทดสอบการเล่น จุดติดขัด และความสนุกของแมพ",
  packager: "กำลังแก้บั๊กที่พบ แล้วแพ็กไฟล์แมพ",
};

const ACTION_EN: Record<AgentId, string> = {
  director: "Setting the map concept, theme, and game rules",
  planner: "Laying out terrain zones, spawn points, and main routes",
  artist: "Designing the hero model, props, and scene tone",
  vfx: "Setting lighting, shadows, atmosphere, and scene effects",
  builder: "Placing the map structure and parts",
  sculptor: "Sculpting the hero landmark in Blender 5.3",
  animator: "Adding character animation, poses, and movement",
  scripter: "Writing the gameplay systems and Luau quest loop",
  hunter: "Checking for bugs, overlapping parts, and broken code",
  playtester: "Playtesting friction, flow, and how fun the map feels",
  packager: "Fixing the bugs that were found, then packing the map file",
};

export function emptyBuildClock(): BuildClock {
  return {
    startedAt: null,
    finishedAt: null,
    pausedAt: null,
    pausedMs: 0,
    stageDurations: {},
    stageStartedAt: {},
    agentStartedAt: null,
    activeStageId: null,
    merging: false,
    stopped: false,
    stoppedStageId: null,
  };
}

export function formatClock(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${String(hours).padStart(2, "0")}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function stageForAgent(agent: AgentId): BuildStageDef {
  return BUILD_STAGES.find((stage) => stage.agents.includes(agent)) || BUILD_STAGES[0];
}

export function elapsedMs(clock: BuildClock, now = Date.now()) {
  if (!clock.startedAt) return 0;
  const end = clock.finishedAt ?? now;
  const pauseNow = clock.pausedAt && !clock.finishedAt ? Math.max(0, end - clock.pausedAt) : 0;
  return Math.max(0, end - clock.startedAt - clock.pausedMs - pauseNow);
}

export function startBuildClock(now = Date.now()): BuildClock {
  return { ...emptyBuildClock(), startedAt: now };
}

export function pauseBuildClock(clock: BuildClock, now = Date.now()): BuildClock {
  if (!clock.startedAt || clock.finishedAt || clock.pausedAt) return clock;
  return { ...clock, pausedAt: now };
}

export function resumeBuildClock(clock: BuildClock, now = Date.now()): BuildClock {
  const pausedMs = clock.pausedAt ? clock.pausedMs + Math.max(0, now - clock.pausedAt) : clock.pausedMs;
  return { ...clock, pausedMs, pausedAt: null, finishedAt: null };
}

export function markStageStart(clock: BuildClock, agent: AgentId, now = Date.now()): BuildClock {
  const closed = closeAgentSlice(clock, now);
  const stage = stageForAgent(agent);
  return {
    ...closed,
    activeStageId: stage.id,
    agentStartedAt: now,
    stageStartedAt: { ...closed.stageStartedAt, [stage.id]: closed.stageStartedAt[stage.id] ?? now },
  };
}

export function markStageProgress(
  clock: BuildClock,
  statuses: Record<AgentId, NodeStatus>,
  enabled: Record<AgentId, boolean>,
  now = Date.now(),
): BuildClock {
  const next = closeAgentSlice(clock, now);
  for (const stage of BUILD_STAGES) {
    if (!stageComplete(stage, statuses, enabled)) continue;
    if (next.stageDurations[stage.id] == null) next.stageDurations[stage.id] = 0;
  }
  return next;
}

function closeAgentSlice(clock: BuildClock, now: number): BuildClock {
  if (!clock.agentStartedAt || !clock.activeStageId) return { ...clock, stageDurations: { ...clock.stageDurations } };
  const stageId = clock.activeStageId;
  const added = Math.max(0, now - clock.agentStartedAt);
  return {
    ...clock,
    agentStartedAt: null,
    stageDurations: {
      ...clock.stageDurations,
      [stageId]: (clock.stageDurations[stageId] || 0) + added,
    },
  };
}

export function startMergeClock(clock: BuildClock, now = Date.now()): BuildClock {
  const closed = closeAgentSlice(clock, now);
  return {
    ...closed,
    merging: true,
    activeStageId: "qa",
    agentStartedAt: now,
    stageStartedAt: { ...closed.stageStartedAt, qa: closed.stageStartedAt.qa ?? now },
  };
}

export function finishBuildClock(clock: BuildClock, statuses: Record<AgentId, NodeStatus>, enabled: Record<AgentId, boolean>, now = Date.now()): BuildClock {
  const progressed = markStageProgress(resumeBuildClock(clock, now), statuses, enabled, now);
  return { ...progressed, finishedAt: now, merging: false, pausedAt: null, agentStartedAt: null, activeStageId: null, stopped: false, stoppedStageId: null };
}

export function stopBuildClock(clock: BuildClock, now = Date.now()): BuildClock {
  const stoppedStageId = clock.activeStageId ?? (clock.startedAt ? "layout" : null);
  const closed = closeAgentSlice(resumeBuildClock(clock, now), now);
  return {
    ...closed,
    finishedAt: now,
    merging: false,
    pausedAt: null,
    agentStartedAt: null,
    stopped: true,
    stoppedStageId,
  };
}

export function deriveBuildTracker(opts: {
  lang: Lang;
  statuses: Record<AgentId, NodeStatus>;
  enabled: Record<AgentId, boolean>;
  running: boolean;
  paused: boolean;
  clock: BuildClock;
  hasArtifacts: boolean;
  now?: number;
}): BuildTrackerView {
  const now = opts.now ?? Date.now();
  const lang = opts.lang;
  const enabledAgents = AGENT_ORDER.filter((id) => opts.enabled[id] !== false);
  const doneCount = enabledAgents.filter((id) => isSettled(opts.statuses[id])).length;
  const activeAgentId =
    AGENT_ORDER.find((id) => opts.statuses[id] === "running" || opts.statuses[id] === "waiting") || null;
  const merging = opts.clock.merging && opts.running;
  const stopped = Boolean(opts.clock.stopped && !opts.running);
  const completed = Boolean(opts.clock.finishedAt && opts.hasArtifacts && !opts.running && !stopped);
  const phase: BuildPhase = opts.running
    ? opts.paused || opts.statuses[activeAgentId || "director"] === "waiting"
      ? "paused"
      : "running"
    : completed
      ? "done"
      : stopped || opts.clock.startedAt
        ? "stopped"
        : "ready";

  const stages = BUILD_STAGES.map((stage, index) => {
    const status = stageStatus(stage, opts.statuses, opts.enabled, activeAgentId, merging, completed, stopped ? opts.clock.stoppedStageId : null);
    const liveSlice =
      status === "active" && opts.clock.activeStageId === stage.id && opts.clock.agentStartedAt
        ? Math.max(0, now - opts.clock.agentStartedAt)
        : 0;
    const recorded = opts.clock.stageDurations[stage.id];
    const durationMs = recorded != null || liveSlice ? (recorded || 0) + liveSlice : status === "done" ? 0 : null;
    return {
      id: stage.id,
      index: index + 1,
      title: lang === "th" ? stage.titleTh : stage.titleEn,
      status,
      statusLabel: statusLabel(status, lang),
      durationMs,
      durationLabel: durationMs != null ? formatClock(durationMs) : "—",
    };
  });

  const currentStage =
    stages.find((stage) => stage.status === "stopped") ||
    stages.find((stage) => stage.status === "active") ||
    (completed ? stages[stages.length - 1] : stages.find((stage) => stage.status !== "done") || stages[0]);
  const step = completed ? BUILD_STAGES.length : currentStage.index;
  const percent = completed
    ? 100
    : enabledAgents.length
      ? Math.min(99, Math.round((doneCount / enabledAgents.length) * 100))
      : 0;

  const elapsed = elapsedMs(opts.clock, now);
  const estimateTotalMs = estimateTotal(opts.clock, opts.enabled);
  const remainingAgents = enabledAgents.filter((id) => !isSettled(opts.statuses[id])).length;
  const etaMs =
    phase === "running" || phase === "paused"
      ? Math.max(0, estimateTotalMs - elapsed, remainingAgents * 4_000)
      : null;
  const totalMs = completed && opts.clock.startedAt && opts.clock.finishedAt ? elapsedMs(opts.clock, opts.clock.finishedAt) : null;

  const activeAgentName = merging
    ? lang === "th"
      ? "คนแก้บัค"
      : "Bug Fixer"
    : activeAgentId
      ? lang === "th"
        ? AGENT_META[activeAgentId].titleTh
        : AGENT_META[activeAgentId].titleEn
      : completed
        ? lang === "th"
          ? "คนแก้บัค"
          : "Bug Fixer"
        : lang === "th"
          ? "ยังไม่มีตัวแทนที่กำลังทำงาน"
          : "No specialist is working yet";

  const action = merging
    ? lang === "th"
      ? "กำลังรวมงาน AI เข้าไฟล์ .rbxl"
      : "Merging the AI work into the .rbxl file"
    : activeAgentId
      ? lang === "th"
        ? ACTION_TH[activeAgentId]
        : ACTION_EN[activeAgentId]
      : completed
        ? lang === "th"
          ? "สร้างแมพเสร็จแล้ว พร้อมตรวจไฟล์และดาวน์โหลด"
          : "The map build is finished and ready to review or download"
        : phase === "stopped"
          ? lang === "th"
            ? "หยุดการสร้างแล้ว ไฟล์แมพที่โหลดไว้ยังอยู่ครบ กดสร้างแมพเพื่อเริ่มใหม่ได้"
            : "Build stopped. The loaded map file is unchanged. Start a new build when ready."
          : lang === "th"
            ? "พร้อมเริ่มสร้างแมพ กดสร้างแมพเพื่อเริ่มขั้นตอนแรก"
            : "Ready to build. Press Build map to start the first stage.";

  return {
    phase,
    percent: phase === "ready" ? 0 : percent,
    step: phase === "ready" ? 0 : step,
    stepCount: BUILD_STAGES.length,
    stepLabel: lang === "th" ? `ขั้นที่ ${phase === "ready" ? 0 : step} / ${BUILD_STAGES.length}` : `Step ${phase === "ready" ? 0 : step} / ${BUILD_STAGES.length}`,
    stages,
    activeAgentId: merging ? "packager" : activeAgentId,
    activeAgentName,
    copilot: "Grok + GPT 6.3 Astra Co-Pilot",
    action,
    elapsedMs: elapsed,
    elapsedLabel: formatClock(elapsed),
    etaMs,
    etaLabel:
      etaMs == null
        ? "—"
        : lang === "th"
          ? `เหลืออีกประมาณ ${formatClock(etaMs)}`
          : `About ${formatClock(etaMs)} left`,
    estimateTotalMs,
    estimateTotalLabel: formatClock(estimateTotalMs),
    totalMs,
    totalLabel: totalMs != null ? formatClock(totalMs) : "—",
    headline:
      phase === "running"
        ? lang === "th"
          ? "กำลังสร้างแมพ"
          : "Building the map"
        : phase === "paused"
          ? lang === "th"
            ? "พักการสร้างไว้ชั่วคราว"
            : "Build paused"
          : phase === "done"
            ? lang === "th"
              ? "สร้างเสร็จแล้ว"
              : "Build complete"
            : phase === "stopped"
              ? lang === "th"
                ? "หยุดการสร้างแล้ว"
                : "Build stopped"
              : lang === "th"
                ? "พร้อมเริ่มสร้าง"
                : "Ready to build",
  };
}

function isSettled(status: NodeStatus) {
  return status === "done" || status === "skipped";
}

function stageComplete(stage: BuildStageDef, statuses: Record<AgentId, NodeStatus>, enabled: Record<AgentId, boolean>) {
  return stage.agents.every((id) => enabled[id] === false || isSettled(statuses[id]));
}

function stageStatus(
  stage: BuildStageDef,
  statuses: Record<AgentId, NodeStatus>,
  enabled: Record<AgentId, boolean>,
  activeAgentId: AgentId | null,
  merging: boolean,
  completed: boolean,
  stoppedStageId: BuildStageId | null,
): StageStatus {
  if (stoppedStageId && stage.id === stoppedStageId) return "stopped";
  if (completed || stageComplete(stage, statuses, enabled)) return "done";
  if (merging && stage.id === "qa") return "active";
  if (activeAgentId && stage.agents.includes(activeAgentId)) return "active";
  if (stage.agents.some((id) => statuses[id] === "running" || statuses[id] === "waiting" || statuses[id] === "error")) return "active";
  return "queued";
}

function statusLabel(status: StageStatus, lang: Lang) {
  if (status === "done") return lang === "th" ? "เสร็จแล้ว" : "Done";
  if (status === "active") return lang === "th" ? "กำลังทำ" : "In progress";
  if (status === "stopped") return lang === "th" ? "หยุดการสร้างแล้ว" : "Stopped";
  return lang === "th" ? "รอคิว" : "Queued";
}

function estimateTotal(clock: BuildClock, enabled: Record<AgentId, boolean>) {
  return BUILD_STAGES.reduce((sum, stage) => {
    if (stage.agents.every((id) => enabled[id] === false)) return sum;
    return sum + (clock.stageDurations[stage.id] ?? stage.estimateMs);
  }, 0);
}
