import { looksFaultyReply, makeReplacement, type ZeroErrorEntry } from "./zeroError";
import type { NovaSource } from "./novaSearchShared";

export function plainResearchText(value: string) {
  return String(value || "")
    .replace(/!\[[^\]]*\]\([^)]+\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/[#*_`>|]/g, " ")
    .replace(/-{3,}/g, " ")
    .replace(/\s+,/g, ",")
    .replace(/\s+/g, " ")
    .trim();
}

export function clipAtWord(text: string, max: number) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const at = Math.max(cut.lastIndexOf(" "), cut.lastIndexOf("."), cut.lastIndexOf("。"));
  return `${(at > 80 ? cut.slice(0, at) : cut).trim()}…`;
}

export function queryBreakdown(query: string) {
  const clean = query.replace(/\s+/g, " ").trim();
  const parts = [
    clean,
    /[\u0E00-\u0E7F]/.test(clean) ? `${clean} ล่าสุด` : `${clean} latest`,
    `${clean} site:.com`,
  ].filter((item, index, all) => item && all.indexOf(item) === index);
  return parts.slice(0, 3);
}

export function executiveResearchAnswer(query: string, sources: NovaSource[], lang: "th" | "en") {
  const top = sources.slice(0, 3);
  if (!top.length) {
    return lang === "th"
      ? `ยังไม่เจอแหล่งที่ยืนยันได้สำหรับ “${query}” ลองเปลี่ยนคำค้นหรือใส่ชื่อเว็บ .com`
      : `No verified sources yet for “${query}”. Try a different query or a .com site.`;
  }
  const facts = top
    .map((source) => plainResearchText(source.snippet || source.title))
    .filter(Boolean)
    .slice(0, 2)
    .join(" ");
  if (lang === "th") {
    return clipAtWord(`สรุปจากแหล่งที่ยืนยันแล้ว ${top.length} รายการ: ${facts}`, 420);
  }
  return clipAtWord(`From ${top.length} verified sources: ${facts}`, 420);
}

export function superviseResearchAnswer(query: string, sources: NovaSource[], lang: "th" | "en", draft: string) {
  const audit: ZeroErrorEntry[] = [];
  let reply = draft.trim();
  const fault = looksFaultyReply(reply);
  if (fault) {
    audit.push(
      makeReplacement({
        division: "research",
        role: "Research",
        generation: 1,
        reason: fault,
      }),
    );
    reply = executiveResearchAnswer(query, sources, lang);
  }
  return { reply, audit };
}
