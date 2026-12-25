export type ZeroErrorDivision = "forge" | "nova" | "research";

export type ZeroErrorEntry = {
  id: string;
  at: number;
  division: ZeroErrorDivision;
  role: string;
  terminated: string;
  replacement: string;
  reason: string;
};

const KEY = "aetherforge:zero-error-log";

export function loadZeroErrorLog(): ZeroErrorEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || "[]") as ZeroErrorEntry[];
    return Array.isArray(parsed) ? parsed.slice(0, 40) : [];
  } catch {
    return [];
  }
}

export function saveZeroErrorLog(entries: ZeroErrorEntry[]) {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEY, JSON.stringify(entries.slice(0, 40)));
}

export function nextAgentLabel(role: string, generation: number) {
  const safe = role.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "Agent";
  return `${safe}-Agent-${String(generation).padStart(2, "0")}`;
}

export function makeReplacement(opts: {
  division: ZeroErrorDivision;
  role: string;
  generation: number;
  reason: string;
}): ZeroErrorEntry {
  return {
    id: `${opts.division}-${opts.role}-${opts.generation}-${Date.now()}`,
    at: Date.now(),
    division: opts.division,
    role: opts.role,
    terminated: `${nextAgentLabel(opts.role, opts.generation)} [TERMINATED]`,
    replacement: `${nextAgentLabel(opts.role, opts.generation + 1)} [ACTIVE]`,
    reason: opts.reason.slice(0, 180),
  };
}

export function looksFaultyReply(text: string) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "empty";
  if (/(ไม่สามารถทำ|ทำไม่ได้|as an ai|i cannot|i can't|i am unable|placeholder|lorem ipsum|ขอโทษ ไม่)/i.test(clean)) {
    return "refusal";
  }
  return "";
}
