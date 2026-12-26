import type {
  AgentId,
  AppSettings,
  DepartmentId,
  Lang,
  ProviderConfig,
  ProviderId,
  TokenMode,
} from "./types";

export const GROK_COOP_AGENTS: AgentId[] = ["director", "planner", "artist", "vfx", "playtester"];
export const CODEX_COOP_AGENTS: AgentId[] = ["builder", "sculptor", "animator", "scripter", "hunter", "packager"];
export const PIPELINE_REV = 4;
export { ASTRA_MODEL } from "./quota";

export const AGENT_ORDER: AgentId[] = [
  "director",
  "planner",
  "artist",
  "vfx",
  "builder",
  "sculptor",
  "animator",
  "scripter",
  "hunter",
  "playtester",
  "packager",
];

export const DEPARTMENTS: {
  id: DepartmentId;
  agents: AgentId[];
  gate?: "G0" | "G1" | "G2";
}[] = [
  { id: "plan", agents: ["director"] },
  { id: "design", agents: ["planner"], gate: "G0" },
  { id: "art", agents: ["artist", "vfx"], gate: "G1" },
  { id: "code", agents: ["builder", "sculptor", "animator", "scripter"] },
  { id: "verify", agents: ["hunter", "playtester", "packager"], gate: "G2" },
];

export const AGENT_META: Record<
  AgentId,
  {
    dept: DepartmentId;
    studio: "grok" | "codex";
    critical: boolean;
    titleTh: string;
    titleEn: string;
    roleTh: string;
    roleEn: string;
    shortTh: string;
    shortEn: string;
    doingTh: string;
    doingEn: string;
    budget: Record<TokenMode, number>;
  }
> = {
  director: {
    dept: "plan",
    studio: "grok",
    critical: true,
    titleTh: "ผู้กำกับและออกแบบเกม",
    titleEn: "Director & Game Designer",
    roleTh: "วางคอนเซปต์ ธีม แนวทางแมพ และกติกาเกม",
    roleEn: "Sets the concept, theme, map direction, and game rules.",
    shortTh: "คอนเซปต์และกติกา",
    shortEn: "Concept and rules",
    doingTh: "กำลังวางคอนเซปต์และกติกาเกม...",
    doingEn: "Setting the concept and game rules...",
    budget: { eco: 440, balanced: 700, quality: 1040 },
  },
  planner: {
    dept: "design",
    studio: "grok",
    critical: true,
    titleTh: "วางผังและสถาปัตยกรรม",
    titleEn: "Layout / Architecture Planner",
    roleTh: "วางโซน จุดสปอว์น เส้นทาง และสัดส่วนโครงสร้างหลัก",
    roleEn: "Plans zones, spawn points, routes, and the main structure.",
    shortTh: "โซนและเส้นทาง",
    shortEn: "Zones and routes",
    doingTh: "กำลังวางผังและโครงสร้าง...",
    doingEn: "Planning zones and structure...",
    budget: { eco: 400, balanced: 640, quality: 960 },
  },
  artist: {
    dept: "art",
    studio: "grok",
    critical: true,
    titleTh: "ออกแบบฉากและโมเดล 3D",
    titleEn: "3D Art & Environment",
    roleTh: "ออกแบบโมเดลฮีโร่ พร็อพ ซิลูเอต สัดส่วนเป็น stud และวัสดุ PBR",
    roleEn: "Designs hero models, props, silhouette, stud proportions, and PBR materials.",
    shortTh: "ฉากและโทนสี",
    shortEn: "Scenery and color",
    doingTh: "กำลังออกแบบฉากและโมเดล 3D...",
    doingEn: "Designing scenery and 3D models...",
    budget: { eco: 420, balanced: 680, quality: 1000 },
  },
  vfx: {
    dept: "art",
    studio: "grok",
    critical: true,
    titleTh: "ผู้เชี่ยวชาญแสงและเอฟเฟกต์",
    titleEn: "VFX & Lighting Specialist",
    roleTh: "ออกแบบเอฟเฟกต์ พาร์ติเคิล แสง เงา และบรรยากาศ",
    roleEn: "Designs effects, particles, light, shadow, and atmosphere.",
    shortTh: "แสงและบรรยากาศ",
    shortEn: "Light and atmosphere",
    doingTh: "กำลังออกแบบเอฟเฟกต์และแสง...",
    doingEn: "Designing effects and lighting...",
    budget: { eco: 380, balanced: 600, quality: 900 },
  },
  builder: {
    dept: "code",
    studio: "codex",
    critical: true,
    titleTh: "สร้างโครงสร้างในแมพ",
    titleEn: "Technical Builder",
    roleTh: "สร้างพาร์ท โมเดล ตำแหน่ง CFrame และโครงสร้างลงใน Workspace",
    roleEn: "Builds parts, models, CFrame positions, and Workspace structure.",
    shortTh: "วางพาร์ทในแมพ",
    shortEn: "Places map parts",
    doingTh: "กำลังสร้างโครงสร้างในแมพ...",
    doingEn: "Building the map structure...",
    budget: { eco: 360, balanced: 560, quality: 840 },
  },
  sculptor: {
    dept: "code",
    studio: "codex",
    critical: true,
    titleTh: "ปั้นโมเดล Blender 5.3",
    titleEn: "Blender 5.3 3D Sculptor",
    roleTh: "สร้างสคริปต์ bpy ตัวรัน Blender 5.3 และวางจุดยึด AI_Blender_Models ให้โมเดลลงตำแหน่งเดิม",
    roleEn: "Writes the bpy script and Blender 5.3 runner, then places anchored AI_Blender_Models markers.",
    shortTh: "ปั้นโมเดล Blender",
    shortEn: "Sculpts Blender models",
    doingTh: "กำลังปั้นโมเดล Blender 5.3...",
    doingEn: "Sculpting Blender 5.3 models...",
    budget: { eco: 420, balanced: 680, quality: 1000 },
  },
  animator: {
    dept: "code",
    studio: "codex",
    critical: true,
    titleTh: "หัวหน้าแอนิเมชันและท่าทาง",
    titleEn: "Character Animation / Pose Lead",
    roleTh: "สร้างระบบแอนิเมชั่น ท่าทางตัวละคร และการเคลื่อนไหว",
    roleEn: "Builds animation, character poses, and movement systems.",
    shortTh: "ท่าทางและการเคลื่อนไหว",
    shortEn: "Poses and motion",
    doingTh: "กำลังสร้างแอนิเมชั่นและท่าทาง...",
    doingEn: "Building animations and poses...",
    budget: { eco: 400, balanced: 640, quality: 960 },
  },
  scripter: {
    dept: "code",
    studio: "codex",
    critical: true,
    titleTh: "วิศวกรระบบ Luau",
    titleEn: "Luau Systems Engineer",
    roleTh: "เขียนสคริปต์ Luau ระบบเกมและอีเวนต์ทั้งหมด",
    roleEn: "Writes the Luau gameplay systems and events.",
    shortTh: "ระบบเกมและอีเวนต์",
    shortEn: "Gameplay and events",
    doingTh: "กำลังเขียนสคริปต์ระบบเกม...",
    doingEn: "Writing gameplay scripts...",
    budget: { eco: 600, balanced: 1060, quality: 1580 },
  },
  hunter: {
    dept: "verify",
    studio: "codex",
    critical: true,
    titleTh: "นักล่าบัค",
    titleEn: "Bug Hunter",
    roleTh: "ตรวจสอบหาบัค โค้ดพัง พาร์ทชนกันหรือลอย และเช็ก Performance",
    roleEn: "Hunts bugs, broken code, overlapping or floating parts, and performance issues.",
    shortTh: "หาบัคและเช็กความเร็ว",
    shortEn: "Finds bugs and checks speed",
    doingTh: "กำลังเทสหาบัค...",
    doingEn: "Hunting for bugs...",
    budget: { eco: 260, balanced: 400, quality: 600 },
  },
  playtester: {
    dept: "verify",
    studio: "grok",
    critical: true,
    titleTh: "ผู้ทดสอบการเล่น",
    titleEn: "Playtester",
    roleTh: "ทดสอบความสนุก จุดติดขัด และประสบการณ์ผู้เล่น",
    roleEn: "Checks fun, friction, and the player experience.",
    shortTh: "ความสนุกและจุดติดขัด",
    shortEn: "Fun and friction",
    doingTh: "กำลังทดสอบการเล่น...",
    doingEn: "Playtesting the map...",
    budget: { eco: 300, balanced: 460, quality: 680 },
  },
  packager: {
    dept: "verify",
    studio: "codex",
    critical: true,
    titleTh: "คนแก้บัค",
    titleEn: "Bug Fixer",
    roleTh: "แก้บัคที่พบ แล้วแพ็กไฟล์ .rbxl / .rbxlx ให้เปิดเล่นใน Roblox Studio",
    roleEn: "Fixes the bugs that were found, then packs a .rbxl / .rbxlx file for Roblox Studio.",
    shortTh: "แก้บัคและแพ็กไฟล์",
    shortEn: "Fixes bugs and packs the file",
    doingTh: "กำลังแก้บัคและแพ็กไฟล์...",
    doingEn: "Fixing bugs and packing the file...",
    budget: { eco: 240, balanced: 320, quality: 440 },
  },
};

export const PROVIDERS: {
  id: ProviderId;
  name: string;
  free: boolean;
  models: string[];
  keyHint: string;
}[] = [
  {
    id: "openai",
    name: "OpenAI / Codex",
    free: false,
    models: ["gpt-6.3-astra", "codex-mini-latest", "gpt-4o-mini", "o4-mini", "gpt-4.1-mini"],
    keyHint: "sk-...",
  },
  {
    id: "grok",
    name: "Grok (xAI)",
    free: false,
    models: ["grok-3-mini", "grok-3", "grok-4.7"],
    keyHint: "xai-...",
  },
  {
    id: "gemini",
    name: "Google Gemini (Free Tier)",
    free: true,
    models: ["gemini-2.5-flash", "gemini-2.0-flash"],
    keyHint: "AIza...",
  },
  {
    id: "groq",
    name: "Groq (Free Tier)",
    free: true,
    models: [
      "llama-3.3-70b-versatile",
      "deepseek-r1-distill-llama-70b",
      "qwen-qwq-32b",
    ],
    keyHint: "gsk_...",
  },
  {
    id: "openrouter",
    name: "OpenRouter (Free Models)",
    free: true,
    models: [
      "meta-llama/llama-3.3-70b-instruct:free",
      "google/gemma-3-27b-it:free",
      "qwen/qwen3-8b:free",
      "deepseek/deepseek-r1:free",
    ],
    keyHint: "sk-or-...",
  },
  {
    id: "huggingface",
    name: "Hugging Face Inference",
    free: true,
    models: [
      "meta-llama/Llama-3.1-8B-Instruct",
      "Qwen/Qwen2.5-7B-Instruct",
      "mistralai/Mistral-7B-Instruct-v0.3",
    ],
    keyHint: "hf_...",
  },
  {
    id: "custom",
    name: "Ollama / OpenAI-Compatible",
    free: true,
    models: ["llama3.2", "qwen2.5", "mistral", "custom"],
    keyHint: "optional",
  },
  {
    id: "demo",
    name: "Demo / Simulation",
    free: true,
    models: ["studio-sim"],
    keyHint: "",
  },
];

export const TEMPLATES: { id: string; th: string; en: string }[] = [
  {
    id: "obby",
    th: "แมพ Obby แฟนตาซีลอยฟ้า + เอฟเฟกแสงเวทมนตร์",
    en: "Floating fantasy Obby map with magic light VFX",
  },
  {
    id: "cyber",
    th: "แมพเมือง Cyberpunk + ป้ายนีออน + ระบบรถ",
    en: "Cyberpunk city map with neon signs and a vehicle loop",
  },
  {
    id: "dungeon",
    th: "แมพดันเจี้ยนบอสไฟต์ + พาร์ติเคิลไฟและหมอก",
    en: "Boss-fight dungeon with fire particles and fog",
  },
];

export const SYSTEM_PROMPTS: Record<AgentId, string> = {
  director:
    "You are Grok, Director and Game Designer for a Roblox map. If handoff.mapName is present, use it as title. If handoff.reference is present, match that reference blueprint. If handoff.referenceFocus is present and is not the full scene, prioritize only those requested elements. If handoff.existingMap is present, extend that map. Expand a short brief or a reference-only brief yourself. Return ONLY compact JSON: {title, theme, goal, rules:string[], loop, winCondition, summary}. summary must be Thai and say what you decided, what you produced, and that validation passed. No markdown.",
  planner:
    "You are Grok, Level and Structure Planner. If handoff.referenceFocus asks for structures or the full scene, plan those buildings and the reference layout first. Return ONLY JSON: {zones:[{id,name,purpose}], spawn:[x,y,z], routes:string[], scale, summary}. summary must be Thai.",
  artist:
    "You are Grok, 3D Art and Environment designer. If handoff.reference is present, use its palette, landmarks, and props. If handoff.referenceFocus asks for specific elements, extract and design only those elements. Design hero models and props with silhouette, proportions, Roblox stud dimensions, placement, and PBR values. Return ONLY JSON: {style, palette:string[], props:[{name,notes}], models:[{name,silhouette,sizeStuds:[x,y,z],positionStuds:[x,y,z],baseColor,roughness,metallic,emission}], mood, summary}. summary must be Thai.",
  vfx: "You are Grok, VFX and Lighting designer. If handoff.reference is present, match its mood, time of day, and VFX hints. If handoff.referenceFocus asks for colors, lighting, or effects, prioritize those. Return ONLY JSON: {mood, effects:string[], lightingNotes, summary}. summary must be Thai.",
  builder:
    "You are Codex, Technical Builder. If handoff.referenceFocus asks for structures or the full scene, build those reference landmarks first. Return ONLY JSON: {hierarchy, parts:[{name,pos,size}], notes, summary}. summary must be Thai. Keep part budget under 120.",
  sculptor:
    "You are Codex, Blender 5.3 model sculptor. Use handoff artist models, palette, and any reference colors. Return ONLY JSON: {scriptName, collection, studMeters:0.28, models:[{name,kind,sizeStuds,positionStuds,baseColor,roughness,metallic,emission}], exports:[\"fbx\",\"glb\"], summary}. summary must be Thai. The app writes the runnable bpy script and matching anchored AI_Blender_Models placeholders from these specs.",
  animator:
    "You are Codex, Animation and Poses engineer. If handoff.referenceFocus asks for animation, poses, or the full scene, prioritize those movements from the reference. Return ONLY JSON: {rigs:string[], clips:[{name,kind}], movers:string[], summary}. summary must be Thai. Use Motor6D, Keyframe, Tween, AnimationController.",
  scripter:
    "You are Codex, Luau scripter. If handoff.referenceFocus is present, keep scripts aligned with those requested reference elements. Return ONLY JSON: {scripts:[{name,className,parent,purpose}], summary}. summary must be Thai. Do not include markdown fences.",
  hunter:
    "You are Codex, Bug Hunter. Check that the built map follows handoff.referenceFocus when it is present. Return ONLY JSON: {ok:boolean, issues:string[], checks:string[], summary}. summary must be Thai.",
  playtester:
    "You are Grok, Playtester. Confirm the playable map includes the elements named in handoff.referenceFocus when it is present. Return ONLY JSON: {fun:boolean, bottlenecks:string[], notes:string, summary}. summary must be Thai.",
  packager:
    "You are Codex, Bug Fixer and Packager. Keep the packaged map aligned with handoff.referenceFocus when it is present. Return ONLY JSON: {fixed:string[], ready:true, export:[\"rbxl\",\"rbxlx\"], folders:[\"AI_Generated_Map\",\"AI_VFX\",\"AI_Scripts\",\"AI_Animations\"], summary}. summary must be Thai.",
};

export function defaultSettings(): AppSettings {
  const enabled = Object.fromEntries(AGENT_ORDER.map((id) => [id, true])) as Record<
    AgentId,
    boolean
  >;
  const base: AppSettings = {
    lang: "th",
    uiTheme: "obsidian",
    tokenMode: "eco",
    tokenBudget: 8000,
    cacheEnabled: true,
    gatePause: false,
    demoForced: false,
    global: {
      provider: "demo",
      model: "studio-sim",
      apiKey: "",
      baseUrl: "http://127.0.0.1:11434/v1",
    },
    perAgent: {},
    providerKeys: {},
    coopPreset: true,
    pipelineRev: PIPELINE_REV,
    astraModel: "gpt-6.3-astra",
    pauseOnQuota: true,
    enabled,
    meshyKey: "",
    tripoKey: "",
    prefer3d: "auto",
    googleCseKey: "",
    googleCseCx: "",
    serperKey: "",
  };
  return applyGrokCodexCoop(base);
}

export function routeModel(
  agent: AgentId,
  mode: TokenMode,
  provider: ProviderId,
): string {
  if (provider === "demo") return "studio-sim";
  const heavy = agent === "scripter" || agent === "builder" || agent === "animator" || agent === "sculptor";
  if (provider === "openai") {
    return "gpt-6.3-astra";
  }
  if (provider === "grok") {
    if (mode === "quality") return "grok-4.7";
    if (mode === "balanced") return heavy ? "grok-3" : "grok-3-mini";
    return "grok-3-mini";
  }
  if (provider === "gemini") {
    return mode === "eco" ? "gemini-2.0-flash" : "gemini-2.5-flash";
  }
  if (provider === "groq") {
    if (mode === "quality" && heavy) return "deepseek-r1-distill-llama-70b";
    return "llama-3.3-70b-versatile";
  }
  if (provider === "openrouter") {
    return heavy && mode !== "eco"
      ? "deepseek/deepseek-r1:free"
      : "google/gemma-3-27b-it:free";
  }
  if (provider === "huggingface") {
    return heavy ? "Qwen/Qwen2.5-7B-Instruct" : "meta-llama/Llama-3.1-8B-Instruct";
  }
  return "llama3.2";
}

export function t(lang: Lang, th: string, en: string) {
  return lang === "th" ? th : en;
}

export function isFreeProvider(id: ProviderId) {
  return PROVIDERS.find((p) => p.id === id)?.free ?? true;
}

export function keyForProvider(settings: AppSettings, provider: ProviderId) {
  const stored = settings.providerKeys?.[provider]?.trim() || "";
  if (stored) return stored;
  if (settings.global.provider === provider) return settings.global.apiKey.trim();
  return "";
}

export function withProviderKey(settings: AppSettings, provider: ProviderId, apiKey: string): AppSettings {
  const providerKeys = { ...settings.providerKeys, [provider]: apiKey };
  const global =
    settings.global.provider === provider ? { ...settings.global, apiKey } : settings.global;
  const perAgent = { ...settings.perAgent };
  for (const id of Object.keys(perAgent) as AgentId[]) {
    const cfg = perAgent[id];
    if (cfg?.provider === provider) perAgent[id] = { ...cfg, apiKey };
  }
  return { ...settings, providerKeys, global, perAgent };
}

export function applyGrokCodexCoop(settings: AppSettings): AppSettings {
  const grokKey = keyForProvider(settings, "grok");
  const openaiKey = keyForProvider(settings, "openai");
  const grokModel = routeModel("director", settings.tokenMode, "grok");
  const perAgent: Partial<Record<AgentId, ProviderConfig>> = {};
  for (const id of GROK_COOP_AGENTS) {
    perAgent[id] = {
      provider: "grok",
      model: routeModel(id, settings.tokenMode, "grok"),
      apiKey: grokKey,
      baseUrl: "",
    };
  }
  for (const id of CODEX_COOP_AGENTS) {
    perAgent[id] = {
      provider: "openai",
      model: settings.astraModel?.trim() || "gpt-6.3-astra",
      apiKey: openaiKey,
      baseUrl: "",
    };
  }
  return {
    ...settings,
    demoForced: settings.demoForced,
    coopPreset: true,
    pipelineRev: PIPELINE_REV,
    providerKeys: { ...settings.providerKeys, grok: grokKey, openai: openaiKey },
    global: {
      provider: "grok",
      model: grokModel,
      apiKey: grokKey,
      baseUrl: settings.global.baseUrl,
    },
    perAgent,
  };
}

export function configuredProvider(settings: AppSettings, agent: AgentId): ProviderId {
  return (settings.perAgent[agent] ?? settings.global).provider;
}

export function providerBadge(id: ProviderId) {
  if (id === "grok") return "Grok";
  if (id === "openai") return "Codex";
  if (id === "demo") return "Demo";
  if (id === "gemini") return "Gemini";
  if (id === "groq") return "Groq";
  if (id === "openrouter") return "OpenRouter";
  if (id === "huggingface") return "Hugging Face";
  if (id === "custom") return "Custom";
  return id;
}
