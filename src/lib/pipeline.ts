import { preMergeValidate } from "./audit";
import { AGENT_META, keyForProvider, routeModel, SYSTEM_PROMPTS } from "./catalog";
import { buildAnimationScripts, buildScripts, commandBarInstaller, modelBuilderScript, vfxSource } from "./luau";
import { buildMap, detectTheme, themeTitle } from "./maps";
import { blenderBatName, blenderPlaceholders, blenderScriptName, buildBlenderBat, buildBlenderScript, designHeroModels } from "./blender";
import { applyReference, normalizeReferenceFocus, referenceTheme, type ReferenceFocus } from "./reference";
import { buildRbxmx } from "./rbxmx";
import { compactJson, estimateTokens } from "./tokens";
import { thoroughThaiSummary } from "./watchdog";
import type {
  AgentId,
  AgentOutput,
  AppSettings,
  ArtifactBundle,
  Lang,
  ProviderConfig,
  ProviderId,
  ReferenceBlueprint,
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
  const reference = asReference(prior.reference);
  const focus = normalizeReferenceFocus(typeof prior.referenceFocus === "string" ? prior.referenceFocus : "");
  const theme = themeForReference(prompt, reference, focus);
  const named = typeof prior.mapName === "string" ? prior.mapName.trim() : "";
  const title = named || themeTitle(theme, lang);
  const map = applyReference(buildMap(theme, title.replace(/\s/g, "")), reference, focus);
  const scripts = buildScripts(map, theme);
  const json = demoJson(agent, prompt, title, theme, map.parts.length, scripts.length, prior);
  const summary = demoSummary(agent, lang, title, theme, map.parts.length, reference, focus.label);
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
        goal: `${prompt.slice(0, 180)}${referenceLine(prior)}`.slice(0, 320),
        rules: ["อ่านเส้นทางได้ทันที", "มีจุดเกิดและจุดหมาย"],
        loop: theme === "cyber" ? "drive-deliver-return" : theme === "dungeon" ? "explore-survive-boss" : "jump-checkpoint-finish",
        winCondition: theme === "dungeon" ? "defeat boss core" : "reach finish pad",
        zones,
        existingMap: existing?.fileName ?? null,
      };
    }
    case "planner":
      return {
        zones: ((asReference(prior.reference)?.landmarks.length
          ? asReference(prior.reference)!.landmarks
          : (prior.zones as string[] | undefined)?.length
            ? (prior.zones as string[])
            : theme === "cyber" ? ["plaza", "avenue", "garage"] : theme === "dungeon" ? ["altar", "bridge", "dais"] : ["spawn", "skyway", "finish"])
        ).map((id) => ({ id, name: id, purpose: "progress" })),
        spawn: theme === "cyber" ? [-52, 3, 0] : theme === "dungeon" ? [-32, 3, 0] : [0, 4, 0],
        routes: ["spawn", "mid", "goal"],
        scale: "readable",
      };
    case "artist":
      return {
        style: asReference(prior.reference)?.style || theme,
        palette: asReference(prior.reference)?.colorPalette?.length
          ? asReference(prior.reference)!.colorPalette
          : theme === "cyber" ? ["#55e6ff", "#1b2430"] : theme === "dungeon" ? ["#c45c26", "#2a211c"] : ["#c9b6ff", "#7dcea0"],
        props: (asReference(prior.reference)?.props.length
          ? asReference(prior.reference)!.props.map((name) => ({ name, notes: "matched from the reference" }))
          : [
              { name: "HeroProp", notes: "built from Parts" },
              { name: "Landmark", notes: "readable silhouette" },
            ]),
        models: designHeroModels(title, { palette: asReference(prior.reference)?.colorPalette, props: asReference(prior.reference)?.props }, buildMap("fantasy", title), asReference(prior.reference)),
        mood: asReference(prior.reference)?.mood || title,
      };
    case "vfx":
      return {
        mood: asReference(prior.reference)?.mood || theme,
        effects: asReference(prior.reference)?.vfxHints.length
          ? asReference(prior.reference)!.vfxHints
          : ["ParticleEmitter", "PointLight", "Atmosphere", "BloomEffect", "ColorCorrectionEffect"],
        lightingNotes: asReference(prior.reference)
          ? `${asReference(prior.reference)!.timeOfDay} lighting from the reference`
          : "Readable gameplay lighting with themed fog",
      };
    case "builder":
      return {
        hierarchy: `Workspace/AI_Generated_Map`,
        parts: [{ name: "SpawnPad", pos: [0, 1, 0], size: [12, 1, 12] }],
        notes: `${parts} planned parts${referenceLine(prior)}`,
      };
    case "sculptor": {
      const models = designHeroModels(title, prior, buildMap("fantasy", title), asReference(prior.reference));
      return {
        scriptName: blenderScriptName(title),
        collection: title,
        studMeters: 0.28,
        models,
        exports: ["fbx", "glb"],
        batName: blenderBatName(title),
      };
    }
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

function asReference(value: unknown): ReferenceBlueprint | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Partial<ReferenceBlueprint>;
  if (!record.style || !Array.isArray(record.colorPalette)) return null;
  return {
    style: String(record.style),
    mood: String(record.mood || ""),
    timeOfDay: String(record.timeOfDay || "day"),
    colorPalette: record.colorPalette.map(String),
    landmarks: Array.isArray(record.landmarks) ? record.landmarks.map(String) : [],
    props: Array.isArray(record.props) ? record.props.map(String) : [],
    vfxHints: Array.isArray(record.vfxHints) ? record.vfxHints.map(String) : [],
    summaryTh: String(record.summaryTh || ""),
  };
}

function themeForReference(prompt: string, reference: ReferenceBlueprint | null, focus: ReferenceFocus) {
  const useScene = Boolean(reference) && (focus.full || focus.structure);
  const fallback = detectTheme(`${prompt} ${useScene ? reference?.summaryTh || "" : ""}`);
  return useScene ? referenceTheme(reference, fallback) : fallback;
}

function referenceLine(prior: Record<string, unknown>) {
  const reference = asReference(prior.reference);
  const focus = typeof prior.referenceFocus === "string" && prior.referenceFocus.trim() ? prior.referenceFocus.trim() : "เอาทั้งฉาก";
  return reference ? ` · อ้างอิง ${reference.style} ${reference.colorPalette[0] || ""} · โฟกัส ${focus}` : "";
}

function demoSummary(agent: AgentId, lang: Lang, title: string, theme: string, parts: number, reference?: ReferenceBlueprint | null, focusLabel = "") {
  const th: Record<AgentId, string> = {
    director: `ตัดสินใจธีม ${theme} กติกา และเงื่อนไขชนะของ “${title}” · สร้างคอนเซปต์ โซนหลัก และลูปเกม · ผ่านการตรวจสอบแล้ว`,
    planner: `ตัดสินใจผังของ “${title}” · สร้างโซน จุดสปอว์น และเส้นทางจากจุดเริ่มถึงจุดหมาย · ผ่านการตรวจสอบแล้ว`,
    artist: `ตัดสินใจสไตล์และโทนสีของ “${title}” · สร้างรายการพร็อพ 3D และจุดสังเกตที่อ่าน silhouette ได้ · ผ่านการตรวจสอบแล้ว`,
    vfx: `ตัดสินใจบรรยากาศธีม ${theme} · สร้างพาร์ติเคิล แสง หมอก และโทนสีของฉาก · ผ่านการตรวจสอบแล้ว`,
    builder: `ตัดสินใจลำดับชั้น Workspace/AI_Generated_Map · สร้าง ${parts} พาร์ตพร้อมตำแหน่งและขนาด · ผ่านการตรวจสอบแล้ว`,
    sculptor: `ตัดสินใจปั้นโมเดลฮีโร่ด้วยสเกล 1 stud = 0.28 เมตร · สร้างสคริปต์ Blender 5.3 ตัวรัน และจุดยึด AI_Blender_Models · ผ่านการตรวจสอบแล้ว`,
    animator: `ตัดสินใจใช้ Motor6D, Keyframe, Tween และ AnimationController · สร้างคลิป IdleBob และ GateSwing · ผ่านการตรวจสอบแล้ว`,
    scripter: `ตัดสินใจแยกสคริปต์บูต ค่าคงที่ และลูปเกม · สร้าง Luau ใน ServerScriptService และ ReplicatedStorage · ผ่านการตรวจสอบแล้ว`,
    hunter: `ตัดสินใจตรวจ syntax จำนวนพาร์ต การซ้อนทับ และ Performance · สร้างรายการตรวจและไม่พบบัคค้าง · ผ่านการตรวจสอบแล้ว`,
    playtester: `ตัดสินใจว่าเส้นทางของ “${title}” อ่านง่ายและมีจุดหมายชัด · สร้างบันทึกการเล่นโดยไม่พบจุดติด · ผ่านการตรวจสอบแล้ว`,
    packager: `ตัดสินใจแพ็กงานที่ผ่านการตรวจแล้ว · สร้างไฟล์ .rbxl / .rbxlx พร้อม AI_Generated_Map, AI_VFX, AI_Scripts, AI_Animations และ AI_Blender_Models · ผ่านการตรวจสอบแล้ว`,
  };
  const en: Record<AgentId, string> = {
    director: `Set the concept, theme, and rules for “${title}”.`,
    planner: `Planned zones, spawn, and routes for ${title}.`,
    artist: `Designed scenery, models, and color for ${title}.`,
    vfx: `Designed effects, lighting, and atmosphere for the ${theme} theme.`,
    builder: `Built ${parts} parts into Workspace.`,
    sculptor: `Sculpted hero models in Blender 5.3 and exported FBX and GLB.`,
    animator: `Built animation, poses, and movement for the map.`,
    scripter: `Wrote Luau gameplay systems and events.`,
    hunter: `Checked for bugs, broken code, overlapping parts, and performance.`,
    playtester: `Playtested fun and friction on ${title}.`,
    packager: `Fixed bugs and packed a .rbxl / .rbxlx file with AI_Animations.`,
  };
  const base = lang === "th" ? th[agent] : en[agent];
  if (!reference) return base;
  return `${base} · อ้างอิง ${reference.style} ${reference.mood} ${reference.colorPalette[0] || ""} · โฟกัส ${focusLabel || "เอาทั้งฉาก"}`;
}

export function assembleArtifacts(
  prompt: string,
  lang: Lang,
  outputs: Partial<Record<AgentId, AgentOutput>>,
  model3dUrl?: string,
  model3dNote?: string,
  mapName?: string,
  reference?: ReferenceBlueprint | null,
  focus?: ReferenceFocus | null,
): ArtifactBundle {
  const plan = focus ?? normalizeReferenceFocus();
  const theme = themeForReference(`${prompt} ${reference?.style || ""}`, reference ?? null, plan);
  const title = mapName?.trim() || (outputs.director?.json.title as string | undefined) || themeTitle(theme, lang);
  const map = applyReference(buildMap(theme, title), reference, plan);
  const scripts = [...buildScripts(map, theme), ...buildAnimationScripts(map, theme)];
  const vfx = vfxSource(map, theme);
  const modelScript = modelBuilderScript(map);
  const artistModels = Array.isArray(outputs.artist?.json?.models) ? outputs.artist.json : null;
  const sculptorModels = Array.isArray(outputs.sculptor?.json?.models) ? outputs.sculptor.json : null;
  const blenderModels = designHeroModels(String(title), artistModels ?? sculptorModels ?? outputs.artist?.json ?? {}, map, reference);
  const blenderScript = buildBlenderScript({ mapName: String(title), models: blenderModels });
  const blenderBat = buildBlenderBat(String(title));
  const placeholders = blenderPlaceholders(blenderModels);
  const qa = preMergeValidate({
    title: String(title),
    prompt,
    theme,
    blueprint: outputs.director?.json ?? {},
    design: outputs.artist?.json ?? {},
    layout: outputs.planner?.json ?? {},
    map,
    modelNotes: "",
    modelScript,
    blenderScript,
    blenderBat,
    blenderModels,
    blenderPlaceholders: placeholders,
    vfxScript: vfx,
    scripts,
    qa: { ok: true, issues: [], partCount: map.parts.length, scriptCount: scripts.length },
    rbxmx: "",
    commandBar: "",
  });
  const rbxmx = buildRbxmx(map, scripts, vfx, placeholders);
  const commandBar = commandBarInstaller(map, scripts, vfx, placeholders);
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
    blenderScript,
    blenderBat,
    blenderModels,
    blenderPlaceholders: placeholders,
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
    prompt: prompt.slice(0, 1200),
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
  const modelSummary = typeof json.summary === "string" ? json.summary.trim() : "";
  if (lang === "th") {
    if (modelSummary && /[\u0E00-\u0E7F]/.test(modelSummary) && !/ขอโทษ|ไม่สามารถ|TODO|TBD/i.test(modelSummary)) {
      return modelSummary.slice(0, 280);
    }
    return thoroughThaiSummary(agent, json, modelSummary || AGENT_META[agent].roleTh);
  }
  if (modelSummary) return modelSummary.slice(0, 280);
  const title = typeof json.title === "string" ? json.title : "";
  return `${AGENT_META[agent].titleEn} handed off compact JSON${title ? ` · ${title}` : ""}`;
}

export function providerLabel(id: ProviderId) {
  if (id === "grok") return "Grok";
  if (id === "openai") return "Codex";
  return id;
}
