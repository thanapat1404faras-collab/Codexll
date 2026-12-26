import type { ArtifactBundle, LuauScript, MapSpec } from "./types";

const BLOCKED = ["loadstring", "getfenv", "setfenv", "HttpService:PostAsync"];

export function auditBundle(map: MapSpec, scripts: LuauScript[]) {
  const issues: string[] = [];
  if (map.parts.length === 0) issues.push("ไม่มีพาร์ตในแมพ");
  if (map.parts.length > 180) issues.push(`จำนวนพาร์ตสูงเกินไป (${map.parts.length})`);
  if (!map.parts.some((p) => p.name.toLowerCase().includes("spawn"))) {
    issues.push("ไม่พบจุด Spawn");
  }
  issues.push(...collisionIssues(map));

  const names = new Set(scripts.map((script) => script.name));
  if (![...names].some((name) => name === "MapBootstrap")) issues.push("ขาด MapBootstrap ใน ServerScriptService");
  if (![...names].some((name) => name === "MapConfig")) issues.push("ขาด MapConfig ใน ReplicatedStorage");
  if (![...names].some((name) => name === "ClientAmbience")) issues.push("ขาด ClientAmbience ใน StarterPlayerScripts");

  for (const script of scripts) {
    const src = script.source;
    if (!src.trim()) issues.push(`${script.name}: สคริปต์ว่าง`);
    if (!balanced(src, "(", ")")) issues.push(`${script.name}: วงเล็บไม่สมดุล`);
    if (!balanced(src, "{", "}")) issues.push(`${script.name}: ปีกกาไม่สมดุล`);
    if (!balancedLuaStrings(src)) issues.push(`${script.name}: เครื่องหมายคำพูดไม่สมดุล`);
    for (const word of BLOCKED) {
      if (src.includes(word)) issues.push(`${script.name}: พบคำสั่งเสี่ยง ${word}`);
    }
    if (script.className !== "ModuleScript" && !src.includes("game:GetService") && !src.includes("workspace")) {
      issues.push(`${script.name}: ควรใช้ game:GetService หรือ workspace`);
    }
    if (script.className === "ModuleScript" && script.parent !== "ReplicatedStorage" && script.parent !== "AI_Animations") {
      issues.push(`${script.name}: ModuleScript ต้องอยู่ใน ReplicatedStorage`);
    }
    if (script.className === "LocalScript" && script.parent !== "StarterPlayerScripts") {
      issues.push(`${script.name}: LocalScript ต้องอยู่ใน StarterPlayerScripts`);
    }
    if (script.className === "Script" && script.parent !== "ServerScriptService" && script.parent !== "AI_Animations") {
      issues.push(`${script.name}: Script ต้องอยู่ใน ServerScriptService`);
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

export function preMergeValidate(bundle: ArtifactBundle) {
  const qa = auditBundle(bundle.map, bundle.scripts);
  const issues = [...qa.issues];
  if (!bundle.vfxScript.includes("Atmosphere") || !bundle.vfxScript.includes("BloomEffect")) {
    issues.push("สคริปต์แสงยังไม่มี Atmosphere หรือ BloomEffect");
  }
  if (!bundle.blenderScript.includes("5.3") && !bundle.blenderScript.includes("STUD = 0.28")) {
    issues.push("ยังไม่มีรายการปั้นโมเดล Blender 5.3");
  }
  if (bundle.map.parts.filter((part) => part.canCollide !== false).length < 4) {
    issues.push("พาร์ตที่ชนกันได้มีน้อยเกินไป");
  }
  return {
    ...qa,
    ok: issues.length === 0,
    issues,
  };
}

function collisionIssues(map: MapSpec) {
  const issues: string[] = [];
  const solid = map.parts.filter((part) => part.canCollide !== false && part.anchored);
  for (let i = 0; i < solid.length; i += 1) {
    for (let j = i + 1; j < solid.length; j += 1) {
      const a = solid[i];
      const b = solid[j];
      if (overlaps(a, b) && a.name !== b.name && sameCenter(a, b)) {
        issues.push(`พาร์ตซ้อนทับที่จุดเดียวกัน: ${a.name} / ${b.name}`);
      }
    }
  }
  return issues.slice(0, 8);
}

function overlaps(a: MapSpec["parts"][number], b: MapSpec["parts"][number]) {
  return (
    Math.abs(a.position[0] - b.position[0]) * 2 < a.size[0] + b.size[0] &&
    Math.abs(a.position[1] - b.position[1]) * 2 < a.size[1] + b.size[1] &&
    Math.abs(a.position[2] - b.position[2]) * 2 < a.size[2] + b.size[2]
  );
}

function sameCenter(a: MapSpec["parts"][number], b: MapSpec["parts"][number]) {
  return a.position[0] === b.position[0] && a.position[1] === b.position[1] && a.position[2] === b.position[2];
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

function balancedLuaStrings(src: string) {
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (ch === "\\" && quote) {
      i += 1;
      continue;
    }
    if (!quote && (ch === '"' || ch === "'")) quote = ch;
    else if (quote && ch === quote) quote = null;
  }
  return quote == null;
}
