import { auditBundle } from "./audit";
import { AGENT_META, keyForProvider, routeModel, SYSTEM_PROMPTS } from "./catalog";
import { buildScripts, commandBarInstaller, modelBuilderScript, vfxSource } from "./luau";
import { buildMap, detectTheme, themeSlug, themeTitle } from "./maps";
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
        constraints: { parts: 120, tokenMode: "compact-json" },
        zones,
        existingMap: existing?.fileName ?? null,
      };
    }
    case "designer":
      return {
        loop: theme === "cyber" ? "drive-deliver-return" : theme === "dungeon" ? "explore-survive-boss" : "jump-checkpoint-finish",
        winCondition: theme === "dungeon" ? "defeat boss core" : "reach finish pad",
        zones: (prior.zones as string[] | undefined)?.map((id) => ({ id, name: id, purpose: "progress" })) ?? [],
        progression: ["spawn", "mid", "goal"],
      };
    case "architect":
      return {
        hierarchy: `Workspace/${title.replace(/\s/g, "")}`,
        spawn: theme === "cyber" ? [-52, 3, 0] : theme === "dungeon" ? [-32, 3, 0] : [0, 4, 0],
        landmarks: [{ name: "Goal", pos: theme === "fantasy" ? [108, 16, 0] : [30, 4, 0] }],
        partBudget: parts,
      };
    case "modeler":
      return {
        assets: [
          { name: "HeroProp", kind: "procedural-part", notes: "built from Parts" },
          { name: "Landmark", kind: "neon-accent", notes: "readable silhouette" },
        ],
        builderHint: "Use anchored Parts + Neon trim",
      };
    case "vfx":
      return {
        mood: theme,
        effects: ["ParticleEmitter", "PointLight", "Atmosphere", "BloomEffect", "ColorCorrectionEffect"],
        lightingNotes: "Readable gameplay lighting with themed fog",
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
    case "qa":
      return { ok: true, issues: [], checks: ["syntax", "part-count", "api"] };
    default:
      return { ready: true, export: ["rbxmx", "command-bar"] };
  }
}

function demoSummary(agent: AgentId, lang: Lang, title: string, theme: string, parts: number) {
  const th: Record<AgentId, string> = {
    director: `แตกงานเป็นพิมพ์เขียว “${title}” ธีม ${theme} และล็อกงบ Token แบบ JSON สั้น`,
    designer: `กำหนดลูปเกม โซน และเงื่อนไขชนะของแมพ ${title}`,
    architect: `วางเลย์เอาต์ ${parts} พาร์ต พร้อมจุดเกิดและจุดสังเกตใน Workspace`,
    modeler: `สร้างแอสเซ็ต 3D แบบ procedural พร้อมสคริปต์ Part/Mesh สำหรับ Studio`,
    vfx: `ใส่พาร์ติเคิล แสง Atmosphere และ Bloom ให้เข้ากับธีม ${theme}`,
    scripter: `เขียน ServerScript / LocalScript / ModuleScript สำหรับกลไกแมพ`,
    qa: `ตรวจไวยากรณ์ จำนวนพาร์ต และ API แล้ว ผ่านเกณฑ์ส่งออก`,
    packager: `แพ็กไฟล์ .rbxmx และสคริปต์ Command Bar พร้อมลากเข้า Roblox Studio`,
  };
  const en: Record<AgentId, string> = {
    director: `Split the brief into a compact “${title}” blueprint (${theme}) and locked a JSON token budget.`,
    designer: `Defined the gameplay loop, zones, and win condition for ${title}.`,
    architect: `Laid out ${parts} parts with spawn and landmarks in Workspace.`,
    modeler: `Generated procedural 3D assets and a Part/Mesh builder script.`,
    vfx: `Added particles, lights, Atmosphere, and Bloom for the ${theme} theme.`,
    scripter: `Wrote ServerScript, LocalScript, and ModuleScript gameplay code.`,
    qa: `Audited syntax, part count, and Roblox API usage. Ready to export.`,
    packager: `Packed a .rbxmx file and Command Bar installer for Roblox Studio.`,
  };
  return lang === "th" ? th[agent] : en[agent];
}

export function assembleArtifacts(
  prompt: string,
  lang: Lang,
  outputs: Partial<Record<AgentId, AgentOutput>>,
  model3dUrl?: string,
  model3dNote?: string,
): ArtifactBundle {
  const theme = detectTheme(prompt);
  const title =
    (outputs.director?.json.title as string | undefined) || themeTitle(theme, lang);
  const map = buildMap(theme, themeSlug(theme));
  const scripts = buildScripts(map, theme);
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
    design: outputs.designer?.json ?? {},
    layout: outputs.architect?.json ?? {},
    map,
    modelNotes: outputs.modeler?.summary ?? "",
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
