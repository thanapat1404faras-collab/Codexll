import { AGENT_META, AGENT_ORDER } from "./catalog";
import type { AgentEvolutionState } from "./evolution";
import type { PcSessionView, PcTelemetry } from "./pcLinkShared";
import type { AgentId, Lang, NodeStatus, TimelineEvent } from "./types";
import type { ZeroErrorEntry } from "./zeroError";

export type SheetDivision = "สร้างเกม" | "พูดคุย" | "ค้นหาข้อมูล" | "เชื่อมคอม" | "ควบคุมคุณภาพ";

export type OpsEvent = {
  id: string;
  at: number;
  division: SheetDivision;
  action: string;
  result: string;
};

export type RosterRow = {
  division: string;
  agentId: string;
  role: string;
  copilot: string;
  status: "Active" | "Working" | "Replaced" | "Quota Paused";
  tasksDone: number;
  errorCount: number;
  lastActive: string;
};

export type ActivityRow = {
  timestamp: string;
  division: SheetDivision;
  action: string;
  result: string;
};

export type PcSheetRow = {
  hostname: string;
  online: string;
  cpu: string;
  gpu: string;
  ram: string;
  disk: string;
  net: string;
  ping: string;
  apps: string;
};

export function bangkokStamp(at = Date.now()) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(new Date(at));
}

export function csvEscape(value: string) {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export function toCsv(headers: string[], rows: string[][]) {
  return [headers, ...rows].map((row) => row.map((cell) => csvEscape(String(cell ?? ""))).join(",")).join("\n");
}

export function toTsv(headers: string[], rows: string[][]) {
  return [headers, ...rows].map((row) => row.map((cell) => String(cell ?? "").replace(/\t/g, " ")).join("\t")).join("\n");
}

function metric(value: number | null | undefined, suffix = "") {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value}${suffix}`;
}

function forgeStatus(status: NodeStatus, quotaPaused: boolean, replaced: boolean): RosterRow["status"] {
  if (quotaPaused || status === "waiting") return "Quota Paused";
  if (status === "running") return "Working";
  if (replaced) return "Replaced";
  return "Active";
}

export function buildRosterRows(opts: {
  lang: Lang;
  statuses: Record<AgentId, NodeStatus>;
  outputs: Partial<Record<AgentId, unknown>>;
  evolution: AgentEvolutionState;
  audit: ZeroErrorEntry[];
  quotaAgent?: AgentId | null;
  novaBusy?: boolean;
  researchBusy?: boolean;
  pcOnline?: boolean;
  lastForgeAt?: number;
  lastNovaAt?: number;
  lastResearchAt?: number;
  lastPcAt?: number;
}): RosterRow[] {
  const copilot = "Grok + GPT 6.3 Astra";
  const replacedRoles = new Set(
    opts.audit.filter((entry) => entry.division === "forge").map((entry) => entry.role || entry.terminated),
  );
  const forge = AGENT_ORDER.map((id) => {
    const meta = AGENT_META[id];
    const replaced = replacedRoles.has(id) || (opts.evolution[id]?.replacedCount || 0) > 0;
    const errors = opts.audit.filter((entry) => entry.division === "forge" && (entry.role === id || entry.terminated.startsWith(`${id}-`))).length;
    return {
      division: opts.lang === "th" ? "สร้างเกม" : "Game Forge",
      agentId: id,
      role: opts.lang === "th" ? meta.titleTh : meta.titleEn,
      copilot,
      status: forgeStatus(opts.statuses[id], opts.quotaAgent === id, replaced && opts.statuses[id] !== "running"),
      tasksDone: opts.outputs[id] || opts.statuses[id] === "done" ? 1 : 0,
      errorCount: opts.statuses[id] === "error" ? Math.max(1, errors) : 0,
      lastActive: opts.statuses[id] === "idle" ? "—" : bangkokStamp(opts.lastForgeAt || Date.now()),
    };
  });

  const novaReplaced = opts.audit.some((entry) => entry.division === "nova");
  const researchReplaced = opts.audit.some((entry) => entry.division === "research");

  return [
    ...forge,
    {
      division: opts.lang === "th" ? "พูดคุย" : "Companion",
      agentId: "nova-companion",
      role: opts.lang === "th" ? "ผู้ช่วยสนทนา NOVA" : "NOVA Companion",
      copilot,
      status: opts.novaBusy ? "Working" : novaReplaced ? "Replaced" : "Active",
      tasksDone: opts.lastNovaAt ? 1 : 0,
      errorCount: 0,
      lastActive: opts.lastNovaAt ? bangkokStamp(opts.lastNovaAt) : "—",
    },
    {
      division: opts.lang === "th" ? "ค้นหาข้อมูล" : "Deep Search",
      agentId: "research-lead",
      role: opts.lang === "th" ? "นักวิจัยค้นเว็บลึก" : "Deep Search Lead",
      copilot,
      status: opts.researchBusy ? "Working" : researchReplaced ? "Replaced" : "Active",
      tasksDone: opts.lastResearchAt ? 1 : 0,
      errorCount: 0,
      lastActive: opts.lastResearchAt ? bangkokStamp(opts.lastResearchAt) : "—",
    },
    {
      division: opts.lang === "th" ? "เชื่อมคอม" : "Workstation",
      agentId: "pc-link",
      role: opts.lang === "th" ? "ตัวเชื่อมคอมพิวเตอร์" : "PC Link Agent",
      copilot,
      status: opts.pcOnline ? "Active" : "Active",
      tasksDone: opts.pcOnline ? 1 : 0,
      errorCount: 0,
      lastActive: opts.lastPcAt ? bangkokStamp(opts.lastPcAt) : "—",
    },
    {
      division: opts.lang === "th" ? "ควบคุมคุณภาพ" : "Quality",
      agentId: "zero-error-supervisor",
      role: opts.lang === "th" ? "ผู้กำกับ Zero-Error" : "Zero-Error Supervisor",
      copilot,
      status: "Active",
      tasksDone: opts.audit.length,
      errorCount: 0,
      lastActive: opts.audit[0] ? bangkokStamp(opts.audit[0].at) : "—",
    },
  ];
}

export function buildActivityRows(opts: {
  timeline: TimelineEvent[];
  audit: ZeroErrorEntry[];
  ops: OpsEvent[];
}): ActivityRow[] {
  const forge = opts.timeline.map((event) => ({
    timestamp: bangkokStamp(event.at),
    division: "สร้างเกม" as const,
    action: event.agent ? `${event.agent}: ${event.text}` : event.text,
    result: event.kind,
    at: event.at,
  }));
  const quality = opts.audit.map((entry) => ({
    timestamp: bangkokStamp(entry.at),
    division: "ควบคุมคุณภาพ" as const,
    action: `${entry.terminated} -> ${entry.replacement}`,
    result: entry.reason,
    at: entry.at,
  }));
  const ops = opts.ops.map((event) => ({
    timestamp: bangkokStamp(event.at),
    division: event.division,
    action: event.action,
    result: event.result,
    at: event.at,
  }));
  return [...forge, ...quality, ...ops]
    .sort((a, b) => b.at - a.at)
    .slice(0, 200)
    .map((row) => ({
      timestamp: row.timestamp,
      division: row.division,
      action: row.action,
      result: row.result,
    }));
}

export function buildPcRows(session: PcSessionView | null): PcSheetRow[] {
  const telemetry: PcTelemetry | null = session?.online ? session.telemetry : null;
  const apps = session?.online
    ? session.runningApps.map((app) => app.name || app.processName).filter(Boolean).join(", ") || "—"
    : "—";
  return [
    {
      hostname: session?.pcName || "—",
      online: session?.online ? "Online" : "Offline",
      cpu: metric(telemetry?.cpuPct, "%"),
      gpu: metric(telemetry?.gpuPct, "%"),
      ram: metric(telemetry?.ramPct, "%"),
      disk: metric(telemetry?.diskUsedPct, "%"),
      net:
        telemetry?.netDownMbps == null && telemetry?.netUpMbps == null
          ? "—"
          : `↓${metric(telemetry?.netDownMbps)} ↑${metric(telemetry?.netUpMbps)} Mbps`,
      ping: metric(telemetry?.pingMs, " ms"),
      apps,
    },
  ];
}

export function filterRows<T extends Record<string, string | number>>(rows: T[], query: string, division: string, divisionKey: keyof T) {
  const needle = query.trim().toLowerCase();
  return rows.filter((row) => {
    if (division && division !== "all" && String(row[divisionKey]) !== division) return false;
    if (!needle) return true;
    return Object.values(row).some((value) => String(value).toLowerCase().includes(needle));
  });
}

export function sortRows<T extends Record<string, string | number>>(rows: T[], key: keyof T, dir: "asc" | "desc") {
  const copy = [...rows];
  copy.sort((a, b) => {
    const left = a[key];
    const right = b[key];
    if (typeof left === "number" && typeof right === "number") return dir === "asc" ? left - right : right - left;
    return dir === "asc"
      ? String(left).localeCompare(String(right), "th")
      : String(right).localeCompare(String(left), "th");
  });
  return copy;
}
