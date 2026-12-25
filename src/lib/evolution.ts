import { AGENT_ORDER } from "./catalog";
import type { AgentId, AgentOutput } from "./types";

export const STAGNANT_REPLACE_NOTE_TH = "ลบตัวที่ไม่พัฒนาออก · สร้างตัวใหม่แทน";
export const STAGNANT_REPLACE_NOTE_EN = "Removed the stagnant agent and spawned a fresh replacement";
export const STAGNANT_LIMIT = 2;
const MAX_RULES = 8;
const MAX_HISTORY = 12;

export type AgentEvolutionEvent = {
  at: number;
  kind: "upgrade" | "stagnant" | "replace";
  version: number;
  note: string;
};

export type AgentEvolutionRecord = {
  agentInstanceId: string;
  version: number;
  learnedRules: string[];
  qualityScore: number;
  stagnantRuns: number;
  replacedCount: number;
  history: AgentEvolutionEvent[];
};

export type AgentEvolutionState = Record<AgentId, AgentEvolutionRecord>;

export type RoleBuildResult = {
  output: Pick<AgentOutput, "summary" | "json"> | null;
  valid: boolean;
  skipped?: boolean;
};

const BASELINE_RULES: Record<AgentId, string> = {
  director: "ตั้งชื่อแมพ ธีม กติกา และเงื่อนไขชนะให้ครบก่อนส่งต่อ",
  planner: "วางโซน จุดเกิด และเส้นทางที่อ่านได้จากจุดเริ่มถึงจุดหมาย",
  artist: "ใช้พาร์ตและสีที่อ่าน silhouette ได้ และยึดพร็อพหลักไว้กับพื้น",
  vfx: "ตั้งแสง หมอก และพาร์ติเคิลให้อ่านทางเดินได้ทั้งกลางวันและกลางคืน",
  builder: "จัด Part ด้วย CFrame ที่ Anchored และไม่ให้ชิ้นส่วนซ้อนทับ",
  sculptor: "ปั้นโมเดลด้วยสเกล 1 stud = 0.28 เมตร แล้วส่งออก FBX และ GLB",
  animator: "ใช้ Motor6D และ AnimationController ให้ริกนิ่งก่อนเล่นคลิป",
  scripter: "ใส่ guard กัน nil และแยกสคริปต์บูตออกจากลูปเกม",
  hunter: "ตรวจ syntax จำนวนพาร์ต การซ้อนทับ และสคริปต์ที่ไม่มี parent",
  playtester: "เดินเส้นทางจริงจากจุดเกิดถึงจุดหมายและบันทึกจุดติด",
  packager: "แพ็ก AI_Generated_Map, AI_VFX, AI_Scripts และ AI_Animations ให้ครบ",
};

const UPGRADE_RULES: Record<AgentId, string[]> = {
  director: [
    "ขยายโจทย์สั้นเป็นเป้าหมายที่วัดผลได้ก่อนส่งต่อทีม",
    "ล็อกธีมและกติกาไว้ใน handoff เพื่อไม่ให้บทบาทถัดไปหลุดแนว",
    "ระบุโซนหลักและเงื่อนไขชนะให้ตรงกับชื่อแมพ",
  ],
  planner: [
    "เว้นระยะจุดเกิดกับจุดหมายให้อ่านเส้นทางได้ทันที",
    "แยกโซนพักกับโซนท้าทายไม่ให้ผู้เล่นหลง",
    "กำหนดขนาดโซนให้พอสำหรับทางเดินและจุดสังเกต",
  ],
  artist: [
    "ใช้สีหลักไม่เกินสามสีและให้จุดสังเกตเด่นกว่าพื้น",
    "วางพร็อพซ้ำเป็นจังหวะแทนการกระจายแบบสุ่ม",
    "เก็บ silhouette ของอาคารหลักให้เห็นจากจุดเกิด",
  ],
  vfx: [
    "ลดความหนาแน่นหมอกตรงทางเดินหลัก",
    "ใช้แสงเน้นเฉพาะจุดหมายและจุดอันตราย",
    "ตั้ง ClockTime ให้ตรงกับมู้ดของฉากก่อนใส่พาร์ติเคิล",
  ],
  builder: [
    "จัด Part ด้วย CFrame.fromMatrix และปัดตำแหน่งให้ลงกริด",
    "ตั้ง CanCollide ตามหน้าที่ของพาร์ต ไม่เปิดชนทุกชิ้น",
    "รวมชิ้นตกแต่งเล็กไว้ใต้โมเดลเดียวเพื่อลดจำนวนอินสแตนซ์",
  ],
  sculptor: [
    "ใส่ Bevel และ Subdivision ก่อน unwrap UV",
    "ใช้ Principled BSDF ให้ตรงกับสีฐาน ความหยาบ โลหะ และการเรืองแสง",
    "ส่งออกทีละโมเดลเข้าโฟลเดอร์ exports",
  ],
  animator: [
    "รีเซ็ต Motor6D.Transform ก่อนเริ่มคลิปใหม่",
    "ใช้ Tween ที่ Anchored สำหรับประตูและแพลตฟอร์มแทนการขยับทั้งโมเดล",
    "จำกัดคลิปวนซ้ำไม่ให้ริกสั่นเมื่อผู้เล่นยืนนิ่ง",
  ],
  scripter: [
    "กันสคริปต์บูตทำงานซ้ำด้วยธงใน ServerStorage",
    "ตรวจ FindFirstChild ก่อนใช้ลูกของตัวละคร",
    "ตัดการเชื่อมต่อ event เมื่อผู้เล่นออกจากเกม",
  ],
  hunter: [
    "จับพาร์ตที่ตำแหน่งซ้ำและสคริปต์ที่ไม่มี parent",
    "ตรวจว่าจุดเกิดไม่ได้อยู่ในชิ้นส่วนทึบ",
    "รายงานสคริปต์ที่เรียก WaitForChild โดยไม่มี timeout",
  ],
  playtester: [
    "ทดสอบเส้นทางจากจุดเกิดถึงจุดหมายโดยไม่กระโดดข้ามโซน",
    "บันทึกจุดที่ผู้เล่นมองไม่เห็นเป้าหมายถัดไป",
    "ยืนยันว่าจุดอันตรายมีสัญญาณแสงหรือสีที่อ่านได้",
  ],
  packager: [
    "คงของเดิมในไฟล์และใส่ของใหม่เฉพาะโฟลเดอร์ AI_",
    "ตรวจว่าทุกสคริปต์มี parent ก่อนแพ็กไฟล์",
    "ใส่ชื่อแมพใน metadata ของโฟลเดอร์ที่สร้าง",
  ],
};

export function versionLabel(record: Pick<AgentEvolutionRecord, "version">) {
  return `v${Math.max(1, Math.floor(record.version) || 1)}`;
}

export function createEvolutionState(now = Date.now(), makeId: IdFactory = defaultId): AgentEvolutionState {
  return Object.fromEntries(AGENT_ORDER.map((agent) => [agent, freshRecord(agent, now, makeId)])) as AgentEvolutionState;
}

export function normalizeEvolutionState(value: unknown, now = Date.now(), makeId: IdFactory = defaultId): AgentEvolutionState {
  const base = createEvolutionState(now, makeId);
  if (!value || typeof value !== "object") return base;
  const raw = value as Partial<Record<AgentId, Partial<AgentEvolutionRecord>>>;
  for (const agent of AGENT_ORDER) {
    const item = raw[agent];
    if (!item || typeof item !== "object") continue;
    const rules = Array.isArray(item.learnedRules)
      ? item.learnedRules.map((rule) => String(rule).trim()).filter(Boolean).slice(-MAX_RULES)
      : base[agent].learnedRules;
    base[agent] = {
      agentInstanceId: String(item.agentInstanceId || base[agent].agentInstanceId).slice(0, 80),
      version: Math.max(1, Math.floor(Number(item.version) || 1)),
      learnedRules: rules.length ? rules : [BASELINE_RULES[agent]],
      qualityScore: clampScore(Number(item.qualityScore)),
      stagnantRuns: Math.max(0, Math.floor(Number(item.stagnantRuns) || 0)),
      replacedCount: Math.max(0, Math.floor(Number(item.replacedCount) || 0)),
      history: Array.isArray(item.history) ? item.history.slice(-MAX_HISTORY).flatMap(normalizeEvent) : [],
    };
  }
  return base;
}

export function scoreRoleOutput(output: Pick<AgentOutput, "summary" | "json"> | null, valid: boolean) {
  if (!output || !valid) return 18;
  let score = 52;
  const summary = output.summary?.trim() || "";
  if (summary.length >= 36) score += 14;
  if (summary.includes("ผ่านการตรวจสอบ") || /passed validation/i.test(summary)) score += 12;
  const keys = output.json && typeof output.json === "object" ? Object.keys(output.json).length : 0;
  score += Math.min(16, keys * 2);
  if (keys > 0 && !("raw" in output.json)) score += 6;
  return clampScore(score);
}

export function learnedRuleFromOutput(
  agent: AgentId,
  output: Pick<AgentOutput, "summary" | "json">,
  version: number,
  known: string[] = [],
) {
  const concrete = concreteRule(agent, output);
  if (concrete && !known.includes(concrete)) return concrete;
  const unused = UPGRADE_RULES[agent].find((rule) => !known.includes(rule));
  if (unused) return unused;
  return `${UPGRADE_RULES[agent][Math.max(0, version - 1) % UPGRADE_RULES[agent].length]} · รอบที่ ${version + 1}`;
}

export function evolutionPromptLine(state: AgentEvolutionState, agent?: AgentId) {
  const agents = agent ? [agent] : AGENT_ORDER;
  return agents
    .map((id) => {
      const record = state[id];
      const latest = (record.learnedRules[record.learnedRules.length - 1] || "").slice(0, 42);
      return `${id} ${versionLabel(record)}: ${latest}`;
    })
    .join(" | ");
}

export function evolutionHandoff(state: AgentEvolutionState, agent: AgentId) {
  const record = state[agent];
  return {
    agentInstanceId: record.agentInstanceId,
    version: versionLabel(record),
    learnedRules: record.learnedRules.slice(-MAX_RULES),
    qualityScore: record.qualityScore,
    stagnantRuns: record.stagnantRuns,
    replacedCount: record.replacedCount,
  };
}

export function evolveAfterBuild(
  state: AgentEvolutionState,
  results: Partial<Record<AgentId, RoleBuildResult>>,
  now = Date.now(),
  makeId: IdFactory = defaultId,
): { state: AgentEvolutionState; events: { agent: AgentId; text: string }[] } {
  const next = normalizeEvolutionState(state, now, makeId);
  const events: { agent: AgentId; text: string }[] = [];
  for (const agent of AGENT_ORDER) {
    const result = results[agent];
    if (!result || result.skipped) continue;
    const current = next[agent];
    const quality = scoreRoleOutput(result.output, result.valid);
    const rule = result.valid && result.output ? learnedRuleFromOutput(agent, result.output, current.version, current.learnedRules) : "";
    const improved = Boolean(rule) && !current.learnedRules.includes(rule) && quality >= current.qualityScore;
    if (improved) {
      const version = current.version + 1;
      next[agent] = {
        ...current,
        version,
        learnedRules: [...current.learnedRules, rule].slice(-MAX_RULES),
        qualityScore: quality,
        stagnantRuns: 0,
        history: pushHistory(current.history, {
          at: now,
          kind: "upgrade",
          version,
          note: `${versionLabel({ version })} · ${rule}`,
        }),
      };
      events.push({ agent, text: `${agent} ${versionLabel({ version })} · ${rule}` });
      continue;
    }

    const stagnantRuns = current.stagnantRuns + 1;
    const qualityDropped = quality < current.qualityScore;
    const stagnant: AgentEvolutionRecord = {
      ...current,
      qualityScore: quality,
      stagnantRuns,
      history: pushHistory(current.history, {
        at: now,
        kind: "stagnant",
        version: current.version,
        note: qualityDropped ? "คุณภาพลดลง" : "ไม่พบบทเรียนใหม่",
      }),
    };
    if (!result.valid || qualityDropped || stagnantRuns >= STAGNANT_LIMIT) {
      next[agent] = replaceRecord(agent, stagnant, now, makeId);
      events.push({ agent, text: STAGNANT_REPLACE_NOTE_TH });
    } else {
      next[agent] = stagnant;
    }
  }
  return { state: next, events };
}

type IdFactory = (agent: AgentId, now: number) => string;

function defaultId(agent: AgentId, now: number) {
  const rand = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `${agent}-${now.toString(36)}-${rand}`;
}

function freshRecord(agent: AgentId, now: number, makeId: IdFactory, previous?: AgentEvolutionRecord): AgentEvolutionRecord {
  const kept = previous?.learnedRules.filter((rule) => rule !== BASELINE_RULES[agent]).slice(-2) ?? [];
  return {
    agentInstanceId: makeId(agent, now),
    version: previous ? previous.version + 1 : 1,
    learnedRules: unique([BASELINE_RULES[agent], UPGRADE_RULES[agent][0], ...kept]).slice(-MAX_RULES),
    qualityScore: previous ? Math.max(64, previous.qualityScore) : 60,
    stagnantRuns: 0,
    replacedCount: previous ? previous.replacedCount + 1 : 0,
    history: previous
      ? pushHistory(previous.history, {
          at: now,
          kind: "replace",
          version: previous.version + 1,
          note: STAGNANT_REPLACE_NOTE_TH,
        })
      : [],
  };
}

function replaceRecord(agent: AgentId, previous: AgentEvolutionRecord, now: number, makeId: IdFactory) {
  return freshRecord(agent, now, makeId, previous);
}

function concreteRule(agent: AgentId, output: Pick<AgentOutput, "summary" | "json">) {
  const summary = output.summary.replace(/\s+/g, " ").trim();
  const decided = summary.split("·")[0]?.replace(/^.*?ตัดสินใจ/, "").trim() || "";
  if (decided.length >= 12 && decided.length <= 90 && !/TODO|TBD|placeholder/i.test(decided)) {
    return decided.slice(0, 120);
  }
  const keys = Object.keys(output.json || {}).slice(0, 3).join(", ");
  if (!keys) return "";
  return `${UPGRADE_RULES[agent][0]} (${keys})`.slice(0, 120);
}

function pushHistory(history: AgentEvolutionEvent[], event: AgentEvolutionEvent) {
  return [...history, event].slice(-MAX_HISTORY);
}

function normalizeEvent(value: unknown): AgentEvolutionEvent[] {
  if (!value || typeof value !== "object") return [];
  const item = value as Partial<AgentEvolutionEvent>;
  const kind = item.kind === "replace" || item.kind === "stagnant" || item.kind === "upgrade" ? item.kind : null;
  if (!kind) return [];
  return [{
    at: Number(item.at) || 0,
    kind,
    version: Math.max(1, Math.floor(Number(item.version) || 1)),
    note: String(item.note || "").slice(0, 180),
  }];
}

function unique(values: string[]) {
  return values.map((value) => value.trim()).filter((value, index, all) => value && all.indexOf(value) === index);
}

function clampScore(value: number) {
  if (!Number.isFinite(value)) return 60;
  return Math.max(0, Math.min(100, Math.round(value)));
}
