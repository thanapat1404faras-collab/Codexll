import { auditBundle } from "./audit";
import { AGENT_META, keyForProvider, routeModel, SYSTEM_PROMPTS } from "./catalog";
import { buildAnimationScripts, buildScripts, commandBarInstaller, modelBuilderScript, vfxSource } from "./luau";
import { buildMap, detectTheme, themeTitle } from "./maps";
import { buildRbxmx } from "./rbxmx";
import { compactJson, estimateTokens } from "./tokens";
import type {
  AgentId,
  AgentOutput,
  AppSettings,
  ArtifactBundle,
  Lang,
  ProviderConfig,
  ProviderId,
} from "./types";

export function resolveProvider(settings: AppSettings, agent: AgentId): ProviderConfig {
  const override = settings.perAgent[agent];
  const base = override ?? settings.global;
  const apiKey = base.apiKey.trim() || keyForProvider(settings, base.provider);
  const hasKey =
    base.provider === "demo" ||
    base.provider === "custom" ||
    Boolean(apiKey);
  const useDemo =
    settings.demoForced ||
    base.provider === "demo" ||
    (!hasKey && base.provider !== "custom");
  if (useDemo) {
    return { provider: "demo", model: "studio-sim", apiKey: "", baseUrl: "" };
  }
  const model =
    base.model && base.model !== "custom"
      ? base.model
      : routeModel(agent, settings.tokenMode, base.provider);
  return { ...base, apiKey, model };
}

export function anyLiveProvider(settings: AppSettings): boolean {
  if (settings.demoForced) return false;
  if (
    settings.global.provider !== "demo" &&
    (settings.global.apiKey || keyForProvider(settings, settings.global.provider) || settings.global.provider === "custom")
  ) {
    return true;
  }
  return Object.values(settings.perAgent).some(
    (cfg) =>
      cfg &&
      cfg.provider !== "demo" &&
      (cfg.apiKey || keyForProvider(settings, cfg.provider) || cfg.provider === "custom"),
  );
}

export function demoOutput(
  agent: AgentId,
  prompt: string,
  lang: Lang,
  prior: Record<string, unknown>,
): AgentOutput {
  const theme = detectTheme(prompt);
  const title = themeTitle(theme, lang);
  const map = buildMap(theme, title.replace(/\s/g, ""));
  const scripts = buildScripts(map, theme);
  const json = demoJson(agent, prompt, title, theme, map.parts.length, scripts.length, prior);
  const summary = demoSummary(agent, lang, title, theme, map.parts.length);
  const text = compactJson(json);
  return {
    summary,
    json,
    tokensIn: estimateTokens(prompt) + 80,
    tokensOut: estimateTokens(text),
    provider: "demo",
    model: "studio-sim",
  };
}

function demoJson(
  agent: AgentId,
  prompt: string,
  title: string,
  theme: string,
  parts: number,
  scripts: number,
  prior: Record<string, unknown>,
) {
  switch (agent) {
    case "director": {
      const existing = prior.existingMap as { zones?: string[]; fileName?: string } | null | undefined;
      const zones = existing?.zones?.length
        ? existing.zones.slice(0, 8)
        : theme === "cyber" ? ["plaza", "avenue", "garage"] : theme === "dungeon" ? ["altar", "bridge", "dais"] : ["spawn", "skyway", "finish"];
      return {
        title,
        theme,
        goal: prompt.slice(0, 140),
        rules: ["อ่านเส้นทางได้ทันที", "มีจุดเกิดและจุดหมาย"],
        loop: theme === "cyber" ? "drive-deliver-return" : theme === "dungeon" ? "explore-survive-boss" : "jump-checkpoint-finish",
        winCondition: theme === "dungeon" ? "defeat boss core" : "reach finish pad",
        zones,
        existingMap: existing?.fileName ?? null,
      };
    }
    case "planner":
      return {
        zones: (prior.zones as string[] | undefined)?.map((id) => ({ id, name: id, purpose: "progress" })) ?? [],
        spawn: theme === "cyber" ? [-52, 3, 0] : theme === "dungeon" ? [-32, 3, 0] : [0, 4, 0],
        routes: ["spawn", "mid", "goal"],
        scale: "readable",
      };
    case "artist":
      return {
        style: theme,
        palette: theme === "cyber" ? ["#55e6ff", "#1b2430"] : theme === "dungeon" ? ["#c45c26", "#2a211c"] : ["#c9b6ff", "#7dcea0"],
        props: [
          { name: "HeroProp", notes: "built from Parts" },
          { name: "Landmark", notes: "readable silhouette" },
        ],
        mood: title,
      };
    case "vfx":
      return {
        mood: theme,
        effects: ["ParticleEmitter", "PointLight", "Atmosphere", "BloomEffect", "ColorCorrectionEffect"],
        lightingNotes: "Readable gameplay lighting with themed fog",
      };
    case "builder":
      return {
        hierarchy: `Workspace/AI_Generated_Map`,
        parts: [{ name: "SpawnPad", pos: [0, 1, 0], size: [12, 1, 12] }],
        notes: `${parts} planned parts`,
      };
    case "animator":
      return {
        rigs: ["Motor6D", "AnimationController"],
        clips: [
          { name: "IdleBob", kind: "Tween" },
          { name: "GateSwing", kind: "Keyframe" },
        ],
        movers: ["TweenService"],
      };
    case "scripter":
      return {
        scripts: [
          { name: "MapBootstrap", className: "Script", parent: "ServerScriptService", purpose: "ensure map" },
          { name: "MapConfig", className: "ModuleScript", parent: "ReplicatedStorage", purpose: "shared config" },
          { name: "Mechanic", className: "Script", parent: "ServerScriptService", purpose: "gameplay loop" },
        ],
        count: scripts,
      };
    case "hunter":
      return { ok: true, issues: [], checks: ["syntax", "part-count", "overlap", "performance"] };
    case "playtester":
      return { fun: true, bottlenecks: [], notes: `เส้นทางของ ${title} อ่านง่ายและมีจุดหมายชัด` };
    default:
      return {
        fixed: [],
        ready: true,
        export: ["rbxl", "rbxlx"],
        folders: ["AI_Generated_Map", "AI_VFX", "AI_Scripts", "AI_Animations"],
      };
  }
}

function demoSummary(agent: AgentId, lang: Lang, title: string, theme: string, parts: number) {
  const th: Record<AgentId, string> = {
    director: `วางคอนเซปต์ ธีม และกติกาของแมพ “${title}”`,
    planner: `วางโซน จุดสปอว์น และเส้นทางของแมพ ${title}`,
    artist: `ออกแบบสไตล์ฉาก โมเดล และโทนสีของแมพ ${title}`,
    vfx: `ออกแบบเอฟเฟกต์ แสง และบรรยากาศธีม ${theme}`,
    builder: `สร้างโครงสร้าง ${parts} พาร์ตลงใน Workspace`,
    animator: `สร้างแอนิเมชั่น ท่าทาง และการเคลื่อนไหวของแมพ`,
    scripter: `เขียนสคริปต์ Luau ระบบเกมและอีเวนต์`,
    hunter: `ตรวจหาบัค โค้ด พาร์ทชนกัน และ Performance แล้ว`,
    playtester: `ทดสอบความสนุกและจุดติดขัดของแมพ ${title}`,
    packager: `แก้บัคแล้วแพ็กไฟล์ .rbxl / .rbxlx พร้อมโฟลเดอร์ AI_Animations`,
  };
  const en: Record<AgentId, string> = {
    director: `Set the concept, theme, and rules for “${title}”.`,
    planner: `Planned zones, spawn, and routes for ${title}.`,
    artist: `Designed scenery, models, and color for ${title}.`,
    vfx: `Designed effects, lighting, and atmosphere for the ${theme} theme.`,
    builder: `Built ${parts} parts into Workspace.`,
    animator: `Built animation, poses, and movement for the map.`,
    scripter: `Wrote Luau gameplay systems and events.`,
    hunter: `Checked for bugs, broken code, overlapping parts, and performance.`,
    playtester: `Playtested fun and friction on ${title}.`,
    packager: `Fixed bugs and packed a .rbxl / .rbxlx file with AI_Animations.`,
  };
  return lang === "th" ? th[agent] : en[agent];
}

export function assembleArtifacts(
  prompt: string,
  lang: Lang,
  outputs: Partial<Record<AgentId, AgentOutput>>,
  model3dUrl?: string,
  model3dNote?: string,
  mapName?: string,
): ArtifactBundle {
  const theme = detectTheme(prompt);
  const title = mapName?.trim() || (outputs.director?.json.title as string | undefined) || themeTitle(theme, lang);
  const map = buildMap(theme, title);
  const scripts = [...buildScripts(map, theme), ...buildAnimationScripts(map, theme)];
  const vfx = vfxSource(map, theme);
  const modelScript = modelBuilderScript(map);
  const qa = auditBundle(map, scripts);
  const rbxmx = buildRbxmx(map, scripts, vfx);
  const commandBar = commandBarInstaller(map, scripts, vfx);
  return {
    title: String(title),
    prompt,
    theme,
    blueprint: outputs.director?.json ?? {},
    design: outputs.artist?.json ?? {},
    layout: outputs.planner?.json ?? {},
    map,
    modelNotes: outputs.builder?.summary ?? outputs.artist?.summary ?? "",
    modelScript,
    vfxScript: vfx,
    scripts,
    qa,
    rbxmx,
    commandBar,
    model3dUrl,
    model3dNote,
  };
}

export function agentUserPayload(
  agent: AgentId,
  prompt: string,
  handoff: Record<string, unknown>,
  mode: string,
) {
  return compactJson({
    task: agent,
    prompt: prompt.slice(0, 500),
    mode,
    handoff,
    budgetHint: AGENT_META[agent].budget.eco,
  });
}

export function systemFor(agent: AgentId) {
  return SYSTEM_PROMPTS[agent];
}

export function parseModelJson(text: string): Record<string, unknown> {
  const trimmed = text.trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(trimmed.slice(start, end + 1)) as Record<string, unknown>;
    } catch {
      /* fall through */
    }
  }
  return { raw: trimmed.slice(0, 800) };
}

export function summarizeLive(agent: AgentId, json: Record<string, unknown>, lang: Lang) {
  const title = typeof json.title === "string" ? json.title : "";
  if (lang === "th") {
    return `${AGENT_META[agent].titleTh} ส่งมอบ JSON สั้น${title ? ` · ${title}` : ""}`;
  }
  return `${AGENT_META[agent].titleEn} handed off compact JSON${title ? ` · ${title}` : ""}`;
}

export function providerLabel(id: ProviderId) {
  if (id === "grok") return "Grok";
  if (id === "openai") return "Codex";
  return id;
}
