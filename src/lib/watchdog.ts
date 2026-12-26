import { AGENT_META } from "./catalog";
import { isQuotaError } from "./quota";
import type { AgentId, AgentOutput, Lang, ReferenceBlueprint } from "./types";

export const MAX_REPLACEMENTS = 2;

const REQUIRED: Record<AgentId, string[]> = {
  director: ["title", "theme", "goal", "rules", "loop", "winCondition"],
  planner: ["zones", "spawn", "routes"],
  artist: ["style", "palette", "props"],
  vfx: ["mood", "effects"],
  builder: ["hierarchy", "parts"],
  sculptor: ["scriptName", "models", "exports"],
  animator: ["rigs", "clips"],
  scripter: ["scripts"],
  hunter: ["ok", "issues", "checks"],
  playtester: ["fun", "notes"],
  packager: ["ready", "export", "folders"],
};

const REFUSAL =
  /(ขอโทษ|ไม่สามารถ|ทำไม่ได้|as an ai|i cannot|i can't|i am unable|sorry[, ]|placeholder|lorem ipsum|\bTODO\b|\bTBD\b|ยังไม่พร้อม)/i;

const UNCERTAIN =
  /(ไม่แน่ใจ|ไม่เข้าใจ|ไม่ทราบ|ยังไม่ชัด|uncertain|not sure|i don't know|i do not understand|cannot tell|ไม่เข้าใจภาพอ้างอิง|ไม่เข้าใจโจทย์)/i;

export type WatchResult = { ok: boolean; reasons: string[] };

export function expandBrief(mapName: string, prompt: string, lang: Lang, referenceLine = "") {
  const name = mapName.trim();
  const topic = prompt.trim();
  const reference = referenceLine.trim();
  if (!name && !topic && !reference) return "";
  const seed = [
    name ? `ชื่อแมพ: ${name}` : "",
    topic ? `แนวทาง: ${topic}` : "",
    reference,
  ].filter(Boolean).join(" · ");
  if (lang === "en") {
    return `${seed}. Expand this short brief into a complete Roblox map plan and finish every step: zones, landmarks, architecture, 3D props, VFX and lighting, character animations and poses, Luau gameplay scripts, bug checks, bug fixes, and playtest verification. Do not ask follow-up questions and finish every deliverable.`;
  }
  return `${seed}. ขยายโจทย์สั้นนี้เป็นแผนแมพ Roblox ที่ครบและลงมือทำให้จบทุกขั้น: โซน จุดสังเกต สถาปัตยกรรม พร็อพ 3D แสงและเอฟเฟกต์ แอนิเมชันและท่าทาง สคริปต์ Luau การหาบัค การแก้บัค และการทดสอบการเล่น ห้ามถามคำถามเพิ่ม และต้องส่งมอบงานให้ครบ`;
}

export function looksLikeRefusal(text: string) {
  return REFUSAL.test(text);
}

export function isAbortError(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const name = "name" in error ? String(error.name) : "";
  const message = error instanceof Error ? error.message : "";
  return name === "AbortError" || message === "build_stopped";
}

export function shouldReplaceRole(error: unknown, validation?: WatchResult) {
  if (error && (isQuotaError(error) || isAbortError(error))) return false;
  if (error) return true;
  return Boolean(validation && !validation.ok);
}

export function validateAgentOutput(
  agent: AgentId,
  output: Pick<AgentOutput, "summary" | "json">,
  context?: { reference?: ReferenceBlueprint | null },
): WatchResult {
  const reasons: string[] = [];
  const summary = output.summary?.trim() || "";
  const json = output.json;
  if (!summary) reasons.push("สรุปว่าง");
  if (summary && summary.length < 12) reasons.push("สรุปสั้นหรือคลุมเครือ");
  if (!json || typeof json !== "object" || Array.isArray(json) || Object.keys(json).length === 0) {
    reasons.push("JSON ว่าง");
  }
  if ("raw" in (json || {}) && Object.keys(json).length <= 2) reasons.push("JSON ไม่สมบูรณ์");
  const blob = `${summary}\n${JSON.stringify(json ?? {})}`;
  if (looksLikeRefusal(blob)) reasons.push("พบข้อความปฏิเสธหรือตัวยึดตำแหน่ง");
  if (UNCERTAIN.test(blob)) reasons.push("เอเจนต์ไม่แน่ใจหรือไม่เข้าใจโจทย์");
  if (context?.reference && !mentionsReference(agent, blob, context.reference)) {
    reasons.push("ผลลัพธ์ไม่ได้อิงภาพหรือลิงก์อ้างอิง");
  }
  for (const key of REQUIRED[agent]) {
    const value = json?.[key];
    if (value == null || value === "") reasons.push(`ขาด ${key}`);
    if (Array.isArray(value) && value.length === 0 && key !== "issues" && key !== "fixed" && key !== "bottlenecks") {
      reasons.push(`${key} ว่าง`);
    }
  }
  return { ok: reasons.length === 0, reasons };
}

export async function runWithWatchdog<T extends Pick<AgentOutput, "summary" | "json">>(opts: {
  agent: AgentId;
  lang: Lang;
  reference?: ReferenceBlueprint | null;
  execute: (attempt: number, mode: "original" | "consult" | "replace") => Promise<T>;
  onRecover?: (mode: "consult" | "replace", reasons: string[]) => void;
}): Promise<T & { replacements: number; recovery?: "consult" | "replace"; recoveryNote?: string }> {
  let lastReasons: string[] = [];
  let lastError: unknown = null;
  for (let attempt = 0; attempt <= MAX_REPLACEMENTS; attempt += 1) {
    const mode = attempt === 0 ? "original" : "replace";
    if (mode !== "original") opts.onRecover?.(mode, lastReasons);
    try {
      const output = await opts.execute(attempt, mode);
      const check = validateAgentOutput(opts.agent, output, { reference: opts.reference });
      if (check.ok) {
        const recovery = mode === "original" ? undefined : mode;
        const recoveryNote = recovery ? recoveryNoteFor(recovery, opts.lang) : undefined;
        return {
          ...output,
          replacements: attempt,
          recovery,
          recoveryNote,
          summary: recoveryNote ? `${recoveryNote} · ${output.summary}` : output.summary,
        };
      }
      lastReasons = check.reasons;
      lastError = new Error(check.reasons.join("; ") || "invalid_output");
      if (!shouldReplaceRole(null, check) || attempt === MAX_REPLACEMENTS) break;
    } catch (err) {
      if (isQuotaError(err) || isAbortError(err)) throw err;
      lastError = err;
      lastReasons = [err instanceof Error ? err.message : "live_failed"];
      if (!shouldReplaceRole(err) || attempt === MAX_REPLACEMENTS) break;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("role_failed");
}

export function replacementNote(replacement: number, lang: Lang) {
  void replacement;
  return recoveryNoteFor("replace", lang);
}

export function recoveryNoteFor(mode: "consult" | "replace", lang: Lang) {
  if (mode === "consult") {
    return lang === "en" ? "Consulted peer agents · passed validation" : "ขอคำปรึกษาจากเพื่อนร่วมทีม · ผ่านการตรวจสอบ";
  }
  return lang === "en" ? "Exited and replaced the agent · passed validation" : "ถอนตัว · เปลี่ยนตัวใหม่แทน · ผ่านการตรวจสอบ";
}

export function consultSystemPrompt(agent: AgentId, base: string, reasons: string[], peers: Record<string, unknown>) {
  return [
    base,
    "Consult recovery. The previous output was uncertain, vague, refused, or missed the reference.",
    `Validation errors: ${reasons.join("; ") || "incomplete output"}.`,
    `Peer insights: ${JSON.stringify(peers).slice(0, 1800)}.`,
    "Use the reference blueprint, handoff.referenceFocus, and peer notes. Return ONLY complete JSON for this role.",
    `Required keys: ${REQUIRED[agent].join(", ")}, summary.`,
    "Write summary in Thai: what you decided, what you built, and what passed validation.",
  ].join(" ");
}

export function stricterSystemPrompt(agent: AgentId, base: string, reasons: string[], peers: Record<string, unknown> = {}) {
  return [
    base,
    "Exit and replace. Discard the previous agent and answer as a fresh replacement.",
    `Validation errors: ${reasons.join("; ") || "incomplete output"}.`,
    `Peer-clarified brief: ${JSON.stringify(peers).slice(0, 1800)}.`,
    "Follow handoff.referenceFocus when it is present. Return ONLY complete JSON for this role. Do not refuse, apologize, ask questions, or leave unfinished stubs.",
    `Required keys: ${REQUIRED[agent].join(", ")}, summary.`,
    "Write summary in Thai: what you decided, what you built, and what passed validation.",
  ].join(" ");
}

function mentionsReference(agent: AgentId, blob: string, reference: ReferenceBlueprint) {
  const haystack = blob.toLowerCase();
  const needles = [
    reference.style,
    reference.mood,
    reference.timeOfDay,
    ...reference.colorPalette,
    ...reference.landmarks,
    ...reference.props,
  ]
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item.length >= 3);
  if (!needles.length) return true;
  if (needles.some((item) => haystack.includes(item))) return true;
  return agent === "hunter" || agent === "packager" || agent === "animator" || agent === "scripter" || agent === "playtester" || agent === "sculptor";
}

export function autonomousSystemPrompt(agent: AgentId, base: string) {
  return [
    base,
    "The user brief may be only a short map name, a topic, or a reference image or video. Expand it yourself into concrete deliverables.",
    "If handoff.reference is present, match its palette, mood, landmarks, props, and lighting.",
    "If handoff.referenceFocus asks for specific elements, prioritize those elements.",
    "If handoff.evolution.learnedRules is present, apply those learned rules on this build.",
    "Do not ask follow-up questions. Do not leave unfinished stubs. Do not refuse.",
    "Include a Thai field summary covering the decision, the built result, and the validation that passed.",
    `Role: ${AGENT_META[agent].titleTh}.`,
  ].join(" ");
}

export function thoroughThaiSummary(agent: AgentId, json: Record<string, unknown>, fallback: string) {
  const decided = firstText(json, ["goal", "style", "mood", "hierarchy", "notes", "winCondition", "loop"]);
  const built = firstText(json, ["zones", "props", "effects", "parts", "clips", "scripts", "checks", "folders", "routes"]);
  const title = AGENT_META[agent].titleTh;
  const parts = [
    `${title} ตัดสินใจแล้ว: ${decided || fallback}`,
    built ? `สิ่งที่ทำ: ${built}` : "",
    "ผ่านการตรวจสอบผลลัพธ์แล้ว",
  ].filter(Boolean);
  return parts.join(" · ");
}

function firstText(json: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = json[key];
    if (typeof value === "string" && value.trim()) return value.trim().slice(0, 140);
    if (Array.isArray(value) && value.length) {
      return value
        .slice(0, 4)
        .map((item) => (typeof item === "string" ? item : JSON.stringify(item)))
        .join(", ")
        .slice(0, 140);
    }
  }
  return "";
}
