import type {
  AgentId,
  AppSettings,
  DepartmentId,
  Lang,
  ProviderConfig,
  ProviderId,
  TokenMode,
} from "./types";

export const GROK_COOP_AGENTS: AgentId[] = ["director", "designer", "architect", "modeler", "vfx"];
export const CODEX_COOP_AGENTS: AgentId[] = ["scripter", "qa"];

export const AGENT_ORDER: AgentId[] = [
  "director",
  "designer",
  "architect",
  "modeler",
  "vfx",
  "scripter",
  "qa",
  "packager",
];

export const DEPARTMENTS: {
  id: DepartmentId;
  agents: AgentId[];
  gate?: "G0" | "G1" | "G2";
}[] = [
  { id: "plan", agents: ["director", "designer"] },
  { id: "design", agents: ["architect"], gate: "G0" },
  { id: "art", agents: ["modeler", "vfx"], gate: "G1" },
  { id: "code", agents: ["scripter"] },
  { id: "verify", agents: ["qa", "packager"], gate: "G2" },
];

export const AGENT_META: Record<
  AgentId,
  {
    dept: DepartmentId;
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
    titleTh: "Studio Director",
    titleEn: "Studio Director",
    roleTh: "แตกพรอมต์เป็นพิมพ์เขียว JSON สั้น ประสานงาน และคุมงบ Token",
    roleEn: "Turns the prompt into a compact JSON blueprint, coordinates handoffs, and enforces the token budget.",
    shortTh: "วางแผนและแบ่งงาน",
    shortEn: "Plans and splits the work",
    doingTh: "กำลังวางแผนและแบ่งงาน...",
    doingEn: "Planning and splitting the work...",
    budget: { eco: 420, balanced: 700, quality: 1100 },
  },
  designer: {
    dept: "plan",
    titleTh: "Game Designer",
    titleEn: "Game Designer",
    roleTh: "กำหนดธีมแมพ ลูปเกม โซน และลำดับความคืบหน้า",
    roleEn: "Defines map theme, gameplay loop, zones, and progression.",
    shortTh: "ออกแบบธีมและวิธีเล่น",
    shortEn: "Designs theme and gameplay",
    doingTh: "กำลังออกแบบธีมและวิธีเล่น...",
    doingEn: "Designing the theme and gameplay...",
    budget: { eco: 380, balanced: 640, quality: 1000 },
  },
  architect: {
    dept: "design",
    titleTh: "Map Architect",
    titleEn: "Map Architect",
    roleTh: "ออกแบบเลย์เอาต์ พิกัด จุดสังเกต และลำดับชั้น Workspace",
    roleEn: "Designs spatial layout, coordinates, landmarks, and the Roblox Workspace hierarchy.",
    shortTh: "ออกแบบโครงสร้างแมพ",
    shortEn: "Designs the map layout",
    doingTh: "กำลังออกแบบโครงสร้างแมพ...",
    doingEn: "Designing the map layout...",
    budget: { eco: 520, balanced: 860, quality: 1300 },
  },
  modeler: {
    dept: "art",
    titleTh: "3D Model Artist",
    titleEn: "3D Model Artist",
    roleTh: "สร้างแอสเซ็ต 3D พร้อมใช้ใน Roblox ทั้งสคริปต์ Part/Mesh และต่อ Meshy/Tripo ได้",
    roleEn: "Builds Roblox-ready 3D assets with procedural Luau and optional Meshy/Tripo text-to-3D.",
    shortTh: "สร้างโมเดล 3 มิติ",
    shortEn: "Builds 3D models",
    doingTh: "กำลังสร้างโมเดล 3 มิติ...",
    doingEn: "Building 3D models...",
    budget: { eco: 560, balanced: 920, quality: 1400 },
  },
  vfx: {
    dept: "art",
    titleTh: "VFX & Lighting",
    titleEn: "VFX & Lighting",
    roleTh: "สร้าง ParticleEmitter, Beam, Trail, แสง, Atmosphere และโพสต์เอฟเฟกเป็น Luau",
    roleEn: "Writes ready-to-run Luau for particles, beams, trails, lights, atmosphere, and post effects.",
    shortTh: "ใส่แสงและเอฟเฟก",
    shortEn: "Adds lights and effects",
    doingTh: "กำลังใส่แสงและเอฟเฟก...",
    doingEn: "Adding lights and effects...",
    budget: { eco: 480, balanced: 800, quality: 1200 },
  },
  scripter: {
    dept: "code",
    titleTh: "Luau Scripter",
    titleEn: "Luau Scripter",
    roleTh: "เขียน ServerScript, LocalScript และ ModuleScript สำหรับกลไกแมพ",
    roleEn: "Writes modular ServerScript, LocalScript, and ModuleScript code for map mechanics.",
    shortTh: "เขียนโค้ดระบบเกม",
    shortEn: "Writes game scripts",
    doingTh: "กำลังเขียนโค้ดระบบเกม...",
    doingEn: "Writing game scripts...",
    budget: { eco: 780, balanced: 1400, quality: 2200 },
  },
  qa: {
    dept: "verify",
    titleTh: "QA & Debugger",
    titleEn: "QA & Debugger",
    roleTh: "ตรวจไวยากรณ์ ประสิทธิภาพ จำนวนพาร์ต และความถูกต้องของ Roblox API",
    roleEn: "Audits Luau syntax, performance, part count, and Roblox API correctness.",
    shortTh: "ตรวจบั๊ก/ความเร็ว",
    shortEn: "Checks bugs and speed",
    doingTh: "กำลังตรวจบั๊กและความเร็ว...",
    doingEn: "Checking bugs and performance...",
    budget: { eco: 280, balanced: 480, quality: 800 },
  },
  packager: {
    dept: "verify",
    titleTh: "Studio Packager",
    titleEn: "Studio Packager",
    roleTh: "แพ็กไฟล์ .rbxmx และสคริปต์ Command Bar สำหรับวางใน Roblox Studio",
    roleEn: "Bundles a downloadable .rbxmx model and a one-click Command Bar installer.",
    shortTh: "แพ็กไฟล์ส่งเข้า Roblox",
    shortEn: "Packs files for Roblox",
    doingTh: "กำลังแพ็กไฟล์ส่งเข้า Roblox...",
    doingEn: "Packing files for Roblox...",
    budget: { eco: 80, balanced: 80, quality: 80 },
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
    models: ["codex-mini-latest", "gpt-4o-mini", "o4-mini", "gpt-4.1-mini"],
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
    "You are Studio Director of a Roblox map studio. If handoff.existingMap is present, extend that uploaded map and keep its zones. Return ONLY compact JSON: {title, theme, goal, constraints, tokenPlan, zones:string[]}. No markdown.",
  designer:
    "You are a Roblox Game Designer. Input is compact JSON. Return ONLY JSON: {loop, winCondition, zones:[{id,name,purpose}], progression:string[]}.",
  architect:
    "You are a Roblox Map Architect. Return ONLY JSON: {hierarchy, spawn:[x,y,z], landmarks:[{name,pos}], notes}. Keep part budget under 120.",
  modeler:
    "You are a Roblox 3D Model Artist. Return ONLY JSON: {assets:[{name,kind,notes}], builderHint}. Prefer Parts/MeshParts that Roblox Studio can build.",
  vfx: "You are a Roblox VFX & Lighting Artist. Return ONLY JSON: {mood, effects:string[], lightingNotes}.",
  scripter:
    "You are a Roblox Luau scripter. Return ONLY JSON: {scripts:[{name,className,parent,purpose}]}. Do not include markdown fences.",
  qa: "You are Roblox QA. Return ONLY JSON: {ok:boolean, issues:string[], checks:string[]}.",
  packager:
    "You are Studio Packager. Packaging is deterministic; return JSON {ready:true}.",
};

export function defaultSettings(): AppSettings {
  const enabled = Object.fromEntries(AGENT_ORDER.map((id) => [id, true])) as Record<
    AgentId,
    boolean
  >;
  return {
    lang: "th",
    tokenMode: "eco",
    tokenBudget: 6000,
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
    coopPreset: false,
    enabled,
    meshyKey: "",
    tripoKey: "",
    prefer3d: "auto",
  };
}

export function routeModel(
  agent: AgentId,
  mode: TokenMode,
  provider: ProviderId,
): string {
  if (provider === "demo") return "studio-sim";
  const heavy = agent === "scripter" || agent === "modeler";
  if (provider === "openai") {
    if (mode === "quality") return heavy ? "codex-mini-latest" : "gpt-4o-mini";
    if (mode === "balanced") return heavy ? "gpt-4o-mini" : "gpt-4o-mini";
    return "gpt-4o-mini";
  }
  if (provider === "grok") {
    if (mode === "quality") return "grok-3";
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
  const perAgent: Partial<Record<AgentId, ProviderConfig>> = { ...settings.perAgent };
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
      model: id === "scripter" ? "codex-mini-latest" : routeModel(id, settings.tokenMode, "openai"),
      apiKey: openaiKey,
      baseUrl: "",
    };
  }
  perAgent.packager = {
    provider: "grok",
    model: grokModel,
    apiKey: grokKey,
    baseUrl: "",
  };
  return {
    ...settings,
    demoForced: false,
    coopPreset: true,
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
