import { AGENT_META, keyForProvider, routeModel } from "./catalog";
import type { BuildStageId } from "./buildTracker";
import type { AgentId, AppSettings, Lang, ProviderConfig, TokenMode } from "./types";

export const MAX_PERFORMANCE_GROK_MODEL = "grok-4.7";
export const MAX_PERFORMANCE_CODEX_MODEL = "gpt-6.3-astra";
export const MAX_PERFORMANCE_TOKEN_FLOOR = 24_000;

export type DualLaneId = "grok" | "codex";

export type DualStagePlan = {
  id: BuildStageId;
  grok: AgentId[];
  codex: AgentId[];
  grokActionTh: string;
  grokActionEn: string;
  codexActionTh: string;
  codexActionEn: string;
};

export type DualLaneLive = {
  grokAction: string;
  codexAction: string;
  grokBusy: boolean;
  codexBusy: boolean;
  grokModel: string;
  codexModel: string;
};

export const DUAL_STAGES: DualStagePlan[] = [
  {
    id: "layout",
    grok: ["director", "planner"],
    codex: [],
    grokActionTh: "วางคอนเซปต์ โซนหลายชั้น และเส้นทางหลัก",
    grokActionEn: "Writing the concept, multi-zone layout, and main routes",
    codexActionTh: "จัดต้นไม้ Instance จุดเกิด และการชนของโซน",
    codexActionEn: "Serializing the instance tree, spawn, and zone collisions",
  },
  {
    id: "sculpt",
    grok: ["artist"],
    codex: ["sculptor"],
    grokActionTh: "ออกแบบพิมพ์เขียวโมเดลฮีโร่และพร็อพ 3D",
    grokActionEn: "Designing hero-asset and 3D prop blueprints",
    codexActionTh: "ปั้นสเปก Blender 5.3 และจุดยึดโมเดล",
    codexActionEn: "Sculpting Blender 5.3 specs and model anchors",
  },
  {
    id: "environment",
    grok: ["vfx"],
    codex: ["builder"],
    grokActionTh: "จัดบรรยากาศ แสง Atmosphere และ VFX",
    grokActionEn: "Setting atmosphere, lighting, and VFX",
    codexActionTh: "วางพาร์ต ลำดับชั้น และคุณสมบัติแบบตรงตาม Roblox",
    codexActionEn: "Placing parts, hierarchy, and exact Roblox properties",
  },
  {
    id: "motion",
    grok: [],
    codex: ["animator"],
    grokActionTh: "กำกับจังหวะแอนิเมชัน ท่าทาง และเอฟเฟกต์การเคลื่อนไหว",
    grokActionEn: "Directing animation timing, poses, and motion VFX",
    codexActionTh: "สร้าง Motor6D, Keyframe และสคริปต์การเคลื่อนไหว",
    codexActionEn: "Building Motor6D, Keyframe, and movement scripts",
  },
  {
    id: "luau",
    grok: [],
    codex: ["scripter"],
    grokActionTh: "ออกแบบลูปเกม เควสต์ และจังหวะการเล่น",
    grokActionEn: "Designing the gameplay loop, quests, and play pacing",
    codexActionTh: "เขียน Luau ฝั่งเซิร์ฟเวอร์ ไคลเอนต์ และโมดูล",
    codexActionEn: "Writing server, client, and module Luau scripts",
  },
  {
    id: "qa",
    grok: ["playtester"],
    codex: ["hunter", "packager"],
    grokActionTh: "วิจารณ์ความสนุก จุดติด และความชัดของเส้นทาง",
    grokActionEn: "Critiquing fun, friction, and route readability",
    codexActionTh: "ตรวจฟิสิกส์ ชนกัน แก้บั๊ก และแพ็กไฟล์",
    codexActionEn: "Checking physics and collisions, patching bugs, and packing the file",
  },
];

export function emptyDualLaneLive(): DualLaneLive {
  return {
    grokAction: "",
    codexAction: "",
    grokBusy: false,
    codexBusy: false,
    grokModel: MAX_PERFORMANCE_GROK_MODEL,
    codexModel: MAX_PERFORMANCE_CODEX_MODEL,
  };
}

export function dualStageById(id: BuildStageId) {
  return DUAL_STAGES.find((stage) => stage.id === id) || DUAL_STAGES[0];
}

export function laneAction(stage: DualStagePlan, lane: DualLaneId, lang: Lang) {
  if (lane === "grok") return lang === "th" ? stage.grokActionTh : stage.grokActionEn;
  return lang === "th" ? stage.codexActionTh : stage.codexActionEn;
}

export function maxPerformanceMode(): TokenMode {
  return "quality";
}

export function resolveLaneProvider(settings: AppSettings, lane: DualLaneId): ProviderConfig {
  if (settings.demoForced) {
    return { provider: "demo", model: "studio-sim", apiKey: "", baseUrl: "" };
  }
  if (lane === "grok") {
    const apiKey = keyForProvider(settings, "grok");
    if (!apiKey) return { provider: "demo", model: "studio-sim", apiKey: "", baseUrl: "" };
    return { provider: "grok", model: MAX_PERFORMANCE_GROK_MODEL, apiKey, baseUrl: "" };
  }
  const apiKey = keyForProvider(settings, "openai");
  if (!apiKey) return { provider: "demo", model: "studio-sim", apiKey: "", baseUrl: "" };
  return {
    provider: "openai",
    model: settings.astraModel?.trim() || MAX_PERFORMANCE_CODEX_MODEL,
    apiKey,
    baseUrl: "",
  };
}

export function companionSystemPrompt(stage: DualStagePlan, lane: DualLaneId) {
  if (lane === "grok") {
    return `You are Grok in maximum-performance Game Forge mode. Work in parallel with Codex gpt-6.3-astra. Stage: ${stage.id}. Task: ${stage.grokActionEn}. Return ONLY compact JSON: {focus, notes:string[], beats:string[], summary}. summary must be Thai.`;
  }
  return `You are Codex running gpt-6.3-astra in maximum-performance Game Forge mode. Work in parallel with Grok. Stage: ${stage.id}. Task: ${stage.codexActionEn}. Return ONLY compact JSON: {hierarchy, checks:string[], patches:string[], summary}. summary must be Thai.`;
}

export function demoCompanionJson(stage: DualStagePlan, lane: DualLaneId, mapName: string) {
  if (lane === "grok") {
    return {
      focus: stage.id,
      notes: [`${mapName} · ${stage.grokActionTh}`],
      beats: ["อ่านโซนได้ทันที", "มีจุดหมายชัด"],
      summary: `Grok ทำงานคู่ขนานขั้น ${stage.id} · ${stage.grokActionTh} · ผ่านการตรวจสอบแล้ว`,
    };
  }
  return {
    hierarchy: "Workspace/AI_Generated_Map",
    checks: ["spawn", "collision", "syntax", "lighting"],
    patches: [],
    summary: `Codex gpt-6.3-astra ทำงานคู่ขนานขั้น ${stage.id} · ${stage.codexActionTh} · ผ่านการตรวจสอบแล้ว`,
  };
}

export function laneBudget(lane: DualLaneId) {
  return lane === "codex" ? AGENT_META.scripter.budget.quality : AGENT_META.director.budget.quality;
}

export function grokQualityModel(mode: TokenMode) {
  return mode === "quality" ? MAX_PERFORMANCE_GROK_MODEL : routeModel("director", mode, "grok");
}
