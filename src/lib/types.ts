export type Lang = "th" | "en";

export type UiTheme = "obsidian" | "platinum" | "crimson";

export type AgentId =
  | "director"
  | "planner"
  | "artist"
  | "vfx"
  | "builder"
  | "sculptor"
  | "animator"
  | "scripter"
  | "hunter"
  | "playtester"
  | "packager";

export type DepartmentId = "plan" | "design" | "art" | "code" | "verify";

export type NodeStatus = "idle" | "running" | "done" | "error" | "waiting" | "skipped";

export type TokenMode = "eco" | "balanced" | "quality";

export type ProviderId =
  | "openai"
  | "grok"
  | "gemini"
  | "groq"
  | "openrouter"
  | "huggingface"
  | "custom"
  | "demo";

export type ThemeId = "fantasy" | "cyber" | "dungeon";

export type MaterialName =
  | "SmoothPlastic"
  | "Neon"
  | "Slate"
  | "Grass"
  | "Metal"
  | "Glass"
  | "Wood"
  | "Concrete"
  | "Basalt";

export type MapPart = {
  id: string;
  name: string;
  shape: "block" | "wedge" | "cylinder" | "ball";
  size: [number, number, number];
  position: [number, number, number];
  rotationY?: number;
  color: string;
  material: MaterialName;
  anchored: boolean;
  transparency?: number;
  canCollide?: boolean;
};

export type MapLight = {
  name: string;
  position: [number, number, number];
  color: string;
  brightness: number;
  range: number;
};

export type MapEmitter = {
  name: string;
  position: [number, number, number];
  color: string;
  rate: number;
  kind: "sparkle" | "fire" | "fog" | "neon";
};

export type MapSpec = {
  name: string;
  theme: ThemeId;
  ambient: string;
  fog: string;
  clockTime?: number;
  parts: MapPart[];
  lights: MapLight[];
  emitters: MapEmitter[];
};

export type ReferenceBlueprint = {
  style: string;
  mood: string;
  timeOfDay: string;
  colorPalette: string[];
  landmarks: string[];
  props: string[];
  vfxHints: string[];
  summaryTh: string;
};

export type LuauScript = {
  name: string;
  className: "Script" | "LocalScript" | "ModuleScript";
  parent: string;
  source: string;
};

export type AgentOutput = {
  summary: string;
  json: Record<string, unknown>;
  tokensIn: number;
  tokensOut: number;
  provider: ProviderId;
  model: string;
  cached?: boolean;
  replacements?: number;
  recovery?: "consult" | "replace";
  recoveryNote?: string;
};

export type ArtifactBundle = {
  title: string;
  prompt: string;
  theme: ThemeId;
  blueprint: Record<string, unknown>;
  design: Record<string, unknown>;
  layout: Record<string, unknown>;
  map: MapSpec;
  modelNotes: string;
  modelScript: string;
  blenderScript: string;
  blenderBat: string;
  blenderModels: Record<string, unknown>[];
  blenderPlaceholders: MapPart[];
  vfxScript: string;
  scripts: LuauScript[];
  qa: {
    ok: boolean;
    issues: string[];
    partCount: number;
    scriptCount: number;
  };
  rbxmx: string;
  commandBar: string;
  model3dUrl?: string;
  model3dNote?: string;
};

export type TimelineEvent = {
  id: string;
  at: number;
  agent?: AgentId;
  kind: "info" | "handoff" | "gate" | "error" | "export";
  text: string;
};

export type ProviderConfig = {
  provider: ProviderId;
  model: string;
  apiKey: string;
  baseUrl: string;
};

export type AppSettings = {
  lang: Lang;
  uiTheme: UiTheme;
  tokenMode: TokenMode;
  tokenBudget: number;
  cacheEnabled: boolean;
  gatePause: boolean;
  demoForced: boolean;
  global: ProviderConfig;
  perAgent: Partial<Record<AgentId, ProviderConfig>>;
  providerKeys: Partial<Record<ProviderId, string>>;
  coopPreset: boolean;
  pipelineRev: number;
  astraModel: string;
  pauseOnQuota: boolean;
  enabled: Record<AgentId, boolean>;
  meshyKey: string;
  tripoKey: string;
  prefer3d: "auto" | "meshy" | "tripo" | "procedural";
  googleCseKey: string;
  googleCseCx: string;
  serperKey: string;
};

export type UsageTotals = {
  tokensIn: number;
  tokensOut: number;
  tokensSaved: number;
  costUsd: number;
  contextPct: number;
};
