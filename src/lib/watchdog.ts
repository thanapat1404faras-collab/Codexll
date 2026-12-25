import { AGENT_META } from "./catalog";
import { isQuotaError } from "./quota";
import type { AgentId, AgentOutput, Lang } from "./types";

export const MAX_REPLACEMENTS = 2;

const REQUIRED: Record<AgentId, string[]> = {
  director: ["title", "theme", "goal", "rules", "loop", "winCondition"],
  planner: ["zones", "spawn", "routes"],
  artist: ["style", "palette", "props"],
  vfx: ["mood", "effects"],
  builder: ["hierarchy", "parts"],
  animator: ["rigs", "clips"],
  scripter: ["scripts"],
  hunter: ["ok", "issues", "checks"],
  playtester: ["fun", "notes"],
  packager: ["ready", "export", "folders"],
};

const REFUSAL =
  /(ขอโทษ|ไม่สามารถ|ทำไม่ได้|as an ai|i cannot|i can't|i am unable|sorry[, ]|placeholder|lorem ipsum|\bTODO\b|\bTBD\b|ยังไม่พร้อม)/i;

export type WatchResult = { ok: boolean; reasons: string[] };

export function expandBrief(mapName: string, prompt: string, lang: Lang) {
  const name = mapName.trim();
  const topic = prompt.trim();
  if (!name && !topic) return "";
  const seed = [name ? `ชื่อแมพ: ${name}` : "", topic ? `แนวทาง: ${topic}` : ""].filter(Boolean).join(" · ");
  if (lang === "en") {
    return `${seed}. Expand this short brief into a complete Roblox map plan and finish every step: zones, landmarks, architecture, 3D props, VFX and lighting, character animations and poses, Luau gameplay scripts, bug checks, bug fixes, and playtest verification. Do not ask follow-up questions and finish every deliverable.`;
  }
  return `${seed}. ขยายโจทย์สั้นนี้เป็นแผนแมพ Roblox ที่ครบและลงมือทำให้จบทุกขั้น: โซน จุดสังเกต สถาปัตยกรรม พร็อพ 3D แสงและเอฟเฟกต์ แอนิเมชันและท่าทาง สคริปต์ Luau การหาบัค การแก้บัค และการทดสอบการเล่น ห้ามถามคำถามเพิ่ม และต้องส่งมอบงานให้ครบ`;
}

export function looksLikeRefusal(text: string) {
  return REFUSAL.test(text);
}

export function shouldReplaceRole(error: unknown, validation?: WatchResult) {
  if (error && isQuotaError(error)) return false;
  if (error) return true;
  return Boolean(validation && !validation.ok);
}

export function validateAgentOutput(agent: AgentId, output: Pick<AgentOutput, "summary" | "json">): WatchResult {
  const reasons: string[] = [];
  const summary = output.summary?.trim() || "";
  const json = output.json;
  if (!summary) reasons.push("สรุปว่าง");
  if (!json || typeof json !== "object" || Array.isArray(json) || Object.keys(json).length === 0) {
    reasons.push("JSON ว่าง");
  }
  if ("raw" in (json || {}) && Object.keys(json).length <= 2) reasons.push("JSON ไม่สมบูรณ์");
  const blob = `${summary}\n${JSON.stringify(json ?? {})}`;
  if (looksLikeRefusal(blob)) reasons.push("พบข้อความปฏิเสธหรือตัวยึดตำแหน่ง");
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
  execute: (attempt: number) => Promise<T>;
  onReplace?: (replacement: number, reasons: string[]) => void;
}): Promise<T & { replacements: number }> {
  let lastReasons: string[] = [];
  let lastError: unknown = null;
  for (let attempt = 0; attempt <= MAX_REPLACEMENTS; attempt += 1) {
    if (attempt > 0) opts.onReplace?.(attempt, lastReasons);
    try {
      const output = await opts.execute(attempt);
      const check = validateAgentOutput(opts.agent, output);
      if (check.ok) {
        const passed = { ...output, replacements: attempt };
        if (attempt > 0) passed.summary = `${replacementNote(attempt, opts.lang)} · ${output.summary}`;
        return passed;
      }
      lastReasons = check.reasons;
      lastError = new Error(check.reasons.join("; ") || "invalid_output");
      if (!shouldReplaceRole(null, check) || attempt === MAX_REPLACEMENTS) break;
    } catch (err) {
      if (isQuotaError(err)) throw err;
      lastError = err;
      lastReasons = [err instanceof Error ? err.message : "live_failed"];
      if (!shouldReplaceRole(err) || attempt === MAX_REPLACEMENTS) break;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("role_failed");
}

export function replacementNote(replacement: number, lang: Lang) {
  if (lang === "en") return `Replaced agent #${replacement} · passed validation`;
  return `เปลี่ยนตัวแทนใหม่ #${replacement} · ผ่านการตรวจสอบ`;
}

export function stricterSystemPrompt(agent: AgentId, base: string, reasons: string[]) {
  return [
    base,
    "This is a replacement run. The previous agent failed validation.",
    `Validation errors: ${reasons.join("; ") || "incomplete output"}.`,
    "Return ONLY complete JSON for this role. Do not refuse, apologize, ask questions, or leave unfinished stubs.",
    `Required keys: ${REQUIRED[agent].join(", ")}, summary.`,
    "Write summary in Thai: what you decided, what you built, and what passed validation.",
  ].join(" ");
}

export function autonomousSystemPrompt(agent: AgentId, base: string) {
  return [
    base,
    "The user brief may be only a short map name or topic. Expand it yourself into concrete deliverables.",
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
