import type { LuauScript, MapSpec } from "./types";

const BLOCKED = ["loadstring", "getfenv", "setfenv", "HttpService:PostAsync"];

export function auditBundle(map: MapSpec, scripts: LuauScript[]) {
  const issues: string[] = [];
  if (map.parts.length === 0) issues.push("ไม่มีพาร์ตในแมพ");
  if (map.parts.length > 180) issues.push(`จำนวนพาร์ตสูงเกินไป (${map.parts.length})`);
  if (!map.parts.some((p) => p.name.toLowerCase().includes("spawn"))) {
    issues.push("ไม่พบจุด Spawn");
  }

  for (const script of scripts) {
    const src = script.source;
    if (!src.trim()) issues.push(`${script.name}: สคริปต์ว่าง`);
    if (!balanced(src, "(", ")")) issues.push(`${script.name}: วงเล็บไม่สมดุล`);
    if (!balanced(src, "{", "}")) issues.push(`${script.name}: ปีกกาไม่สมดุล`);
    for (const word of BLOCKED) {
      if (src.includes(word)) issues.push(`${script.name}: พบคำสั่งเสี่ยง ${word}`);
    }
    if (script.className !== "ModuleScript" && !src.includes("game:GetService") && !src.includes("workspace")) {
      issues.push(`${script.name}: ควรใช้ game:GetService หรือ workspace`);
    }
    const openFn = (src.match(/\bfunction\b/g) || []).length;
    const endCount = (src.match(/\bend\b/g) || []).length;
    if (openFn > 0 && endCount < openFn) {
      issues.push(`${script.name}: จำนวน end น้อยกว่า function`);
    }
  }

  return {
    ok: issues.length === 0,
    issues,
    partCount: map.parts.length,
    scriptCount: scripts.length,
  };
}

function balanced(src: string, a: string, b: string) {
  let n = 0;
  for (const ch of src) {
    if (ch === a) n += 1;
    if (ch === b) n -= 1;
    if (n < 0) return false;
  }
  return n === 0;
}
