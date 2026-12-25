import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { randomBytes } from "node:crypto";
import {
  PC_LINK_ACTIONS,
  type PcCommand,
  type PcInstalledApp,
  type PcLinkAction,
  type PcResult,
  type PcRunningApp,
  type PcSessionView,
  type PcTelemetry,
} from "./pcLinkShared";

export { PC_LINK_ACTIONS, type PcCommand, type PcInstalledApp, type PcLinkAction, type PcResult, type PcRunningApp, type PcSessionView, type PcTelemetry };

export const PC_LINK_ONLINE_MS = 8000;

type PcSession = {
  ownerSub: string;
  pairCode: string;
  deviceToken: string;
  pcName: string;
  lastSeen: number;
  runningApps: PcRunningApp[];
  installedApps: PcInstalledApp[];
  queue: PcCommand[];
  results: PcResult[];
  telemetry: PcTelemetry | null;
};

const PROTECTED = new Set([
  "explorer",
  "csrss",
  "wininit",
  "lsass",
  "svchost",
  "dwm",
  "system",
  "smss",
  "services",
  "winlogon",
  "fontdrvhost",
  "registry",
  "memory compression",
]);

type PcLinkStore = {
  sessions: Map<string, PcSession>;
  byToken: Map<string, string>;
  byCode: Map<string, string>;
  loaded: boolean;
};

function store(): PcLinkStore {
  const root = globalThis as typeof globalThis & { __novaPcLinkStore?: PcLinkStore };
  if (!root.__novaPcLinkStore) {
    root.__novaPcLinkStore = {
      sessions: new Map(),
      byToken: new Map(),
      byCode: new Map(),
      loaded: false,
    };
  }
  return root.__novaPcLinkStore;
}

export function resetPcLinkStore() {
  const current = store();
  current.sessions.clear();
  current.byToken.clear();
  current.byCode.clear();
  current.loaded = true;
}

export function pairPcLink(ownerSub: string, pairCode?: string): PcSessionView {
  loadStore();
  const wanted = normalizePairCode(pairCode || "");
  if (wanted) {
    const owner = store().byCode.get(wanted);
    const session = owner ? store().sessions.get(owner) : undefined;
    if (!session || session.ownerSub !== ownerSub) {
      throw new Error("pair_not_found");
    }
    return viewOf(session);
  }
  const existing = store().sessions.get(ownerSub);
  if (existing) return viewOf(existing);
  const session: PcSession = {
    ownerSub,
    pairCode: mintPairCode(),
    deviceToken: randomBytes(24).toString("hex"),
    pcName: "",
    lastSeen: 0,
    runningApps: [],
    installedApps: [],
    queue: [],
    results: [],
    telemetry: null,
  };
  remember(session);
  saveStore();
  return viewOf(session);
}

export function pcLinkStatus(ownerSub: string): PcSessionView | null {
  loadStore();
  const session = store().sessions.get(ownerSub);
  return session ? viewOf(session) : null;
}

export function pcLinkStatusByToken(token: string): PcSessionView {
  return viewOf(sessionByToken(token));
}

export function heartbeatPcLink(input: {
  token: string;
  pcName?: string;
  runningApps?: unknown;
  installedApps?: unknown;
  telemetry?: unknown;
}) {
  const session = sessionByToken(input.token);
  session.pcName = cleanLabel(input.pcName || session.pcName || "Windows PC", 48) || "Windows PC";
  session.lastSeen = Date.now();
  session.runningApps = sanitizeRunning(input.runningApps);
  session.installedApps = sanitizeInstalled(input.installedApps);
  if (input.telemetry !== undefined) session.telemetry = sanitizeTelemetry(input.telemetry);
  saveStore();
  return viewOf(session);
}

export function queuePcCommand(ownerSub: string, raw: unknown): PcCommand {
  loadStore();
  const session = store().sessions.get(ownerSub);
  if (!session) throw new Error("not_paired");
  if (!isOnline(session)) throw new Error("pc_offline");
  const command = validatePcCommand(raw);
  if (session.queue.length >= 20) session.queue.shift();
  session.queue.push(command);
  saveStore();
  return command;
}

export function pollPcCommand(token: string): PcCommand | null {
  const session = sessionByToken(token);
  session.lastSeen = Date.now();
  const command = session.queue.shift() || null;
  if (command) saveStore();
  return command;
}

export function reportPcResult(input: { token: string; commandId?: string; ok?: boolean; message?: string; runningApps?: unknown }) {
  const session = sessionByToken(input.token);
  const commandId = cleanLabel(input.commandId || "", 64);
  if (!commandId) throw new Error("missing_command");
  session.lastSeen = Date.now();
  if (input.runningApps) session.runningApps = sanitizeRunning(input.runningApps);
  const result: PcResult = {
    commandId,
    ok: Boolean(input.ok),
    message: cleanLabel(input.message || (input.ok ? "ok" : "failed"), 180),
    runningApps: session.runningApps,
    at: Date.now(),
  };
  session.results = [result, ...session.results.filter((item) => item.commandId !== commandId)].slice(0, 20);
  saveStore();
  return result;
}

export function validatePcCommand(raw: unknown): PcCommand {
  const body = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const action = String(body.action || "");
  if (!PC_LINK_ACTIONS.includes(action as PcLinkAction)) throw new Error("invalid_action");
  const command: PcCommand = {
    id: randomBytes(8).toString("hex"),
    action: action as PcLinkAction,
    createdAt: Date.now(),
  };
  if (action === "open_app" || action === "close_app") {
    const appName = cleanAppName(String(body.appName || body.target || body.processName || ""));
    if (!appName) throw new Error("invalid_app");
    if (action === "close_app" && isProtectedProcess(appName)) throw new Error("protected_process");
    command.appName = appName;
    const processName = cleanAppName(String(body.processName || ""));
    if (processName) {
      if (isProtectedProcess(processName)) throw new Error("protected_process");
      command.processName = processName;
    }
  }
  if (action === "open_url") {
    const url = safeOpenUrl(String(body.url || ""));
    if (!url) throw new Error("invalid_url");
    command.url = url;
  }
  if (action === "set_volume") {
    if (typeof body.mute === "boolean") command.mute = body.mute;
    if (body.level !== undefined) {
      const level = Number(body.level);
      if (!Number.isInteger(level) || level < 0 || level > 100) throw new Error("invalid_volume");
      command.level = level;
    }
    if (command.mute === undefined && command.level === undefined) throw new Error("invalid_volume");
  }
  return command;
}

export function isProtectedProcess(name: string) {
  const value = name.replace(/\.exe$/i, "").trim().toLowerCase();
  return PROTECTED.has(value);
}

export function safeOpenUrl(value: string) {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    if (url.username || url.password) return "";
    return url.toString().slice(0, 500);
  } catch {
    return "";
  }
}

function sessionByToken(token: string) {
  loadStore();
  const clean = String(token || "").trim();
  const owner = store().byToken.get(clean);
  const session = owner ? store().sessions.get(owner) : undefined;
  if (!session || session.deviceToken !== clean) throw new Error("invalid_token");
  return session;
}

function viewOf(session: PcSession): PcSessionView {
  return {
    pairCode: session.pairCode,
    deviceToken: session.deviceToken,
    online: isOnline(session),
    pcName: session.pcName,
    lastSeen: session.lastSeen,
    runningApps: session.runningApps,
    installedApps: session.installedApps,
    results: session.results,
    telemetry: session.telemetry,
  };
}

function isOnline(session: PcSession) {
  return session.lastSeen > 0 && Date.now() - session.lastSeen <= PC_LINK_ONLINE_MS;
}

function remember(session: PcSession) {
  const current = store();
  current.sessions.set(session.ownerSub, session);
  current.byToken.set(session.deviceToken, session.ownerSub);
  current.byCode.set(session.pairCode, session.ownerSub);
}

function mintPairCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  const bytes = randomBytes(4);
  for (const byte of bytes) code += alphabet[byte % alphabet.length];
  const pairCode = `NOVA-${code}`;
  return store().byCode.has(pairCode) ? mintPairCode() : pairCode;
}

function normalizePairCode(value: string) {
  const clean = value.trim().toUpperCase().replace(/\s+/g, "");
  return /^NOVA-[A-Z0-9]{4}$/.test(clean) ? clean : "";
}

function cleanAppName(value: string) {
  const clean = value.replace(/\s+/g, " ").trim().slice(0, 80);
  if (!clean) return "";
  if (/[&|；$`<>\\\n\r]/.test(clean)) return "";
  if (!/^[\p{L}\p{N} .+'’()_-]+$/u.test(clean)) return "";
  return clean;
}

function cleanLabel(value: string, max: number) {
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

function asAppList(input: unknown): unknown[] {
  if (Array.isArray(input)) return input;
  if (input && typeof input === "object") return [input];
  return [];
}

function sanitizeRunning(input: unknown): PcRunningApp[] {
  const rows = asAppList(input);
  if (!rows.length) return [];
  const apps: PcRunningApp[] = [];
  for (const item of rows.slice(0, 80)) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const processName = cleanAppName(String(row.processName || row.name || ""));
    const name = cleanLabel(String(row.name || processName), 80);
    const title = cleanLabel(String(row.title || ""), 120);
    if (!processName && !name) continue;
    apps.push({ name: name || processName, processName: processName || name, title });
  }
  return apps;
}

function finiteNumber(value: unknown, min: number, max: number): number | null {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return null;
  return Math.min(max, Math.max(min, num));
}

export function sanitizeTelemetry(input: unknown): PcTelemetry | null {
  if (!input || typeof input !== "object") return null;
  const row = input as Record<string, unknown>;
  const charging = row.batteryCharging;
  return {
    cpuPct: finiteNumber(row.cpuPct, 0, 100),
    gpuPct: finiteNumber(row.gpuPct, 0, 100),
    gpuTempC: finiteNumber(row.gpuTempC, 0, 120),
    gpuVramUsedMb: finiteNumber(row.gpuVramUsedMb, 0, 262144),
    gpuVramTotalMb: finiteNumber(row.gpuVramTotalMb, 0, 262144),
    gpuName: cleanLabel(String(row.gpuName || ""), 80),
    ramUsedGb: finiteNumber(row.ramUsedGb, 0, 4096),
    ramTotalGb: finiteNumber(row.ramTotalGb, 0, 4096),
    ramPct: finiteNumber(row.ramPct, 0, 100),
    diskUsedPct: finiteNumber(row.diskUsedPct, 0, 100),
    diskFreeGb: finiteNumber(row.diskFreeGb, 0, 1_000_000),
    netDownMbps: finiteNumber(row.netDownMbps, 0, 100_000),
    netUpMbps: finiteNumber(row.netUpMbps, 0, 100_000),
    pingMs: finiteNumber(row.pingMs, 0, 10_000),
    uptimeSec: finiteNumber(row.uptimeSec, 0, 1_000_000_000),
    batteryPct: finiteNumber(row.batteryPct, 0, 100),
    batteryCharging: typeof charging === "boolean" ? charging : null,
  };
}

function sanitizeInstalled(input: unknown): PcInstalledApp[] {
  const rows = asAppList(input);
  if (!rows.length) return [];
  const apps: PcInstalledApp[] = [];
  const seen = new Set<string>();
  for (const item of rows.slice(0, 200)) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const name = cleanLabel(String(row.name || ""), 80);
    const path = cleanLabel(String(row.path || ""), 260);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    apps.push({ name, path });
  }
  return apps;
}

function storePath() {
  return process.env.NOVA_PC_LINK_STORE || join(tmpdir(), "nova-pc-link.json");
}

function loadStore() {
  const current = store();
  if (current.loaded) return;
  current.loaded = true;
  try {
    const raw = readFileSync(storePath(), "utf8");
    const parsed = JSON.parse(raw) as PcSession[];
    if (!Array.isArray(parsed)) return;
    for (const session of parsed) {
      if (!session?.ownerSub || !session.deviceToken || !session.pairCode) continue;
      remember({
        ownerSub: session.ownerSub,
        pairCode: session.pairCode,
        deviceToken: session.deviceToken,
        pcName: session.pcName || "",
        lastSeen: Number(session.lastSeen) || 0,
        runningApps: sanitizeRunning(session.runningApps),
        installedApps: sanitizeInstalled(session.installedApps),
        queue: [],
        results: Array.isArray(session.results) ? session.results.slice(0, 20) : [],
        telemetry: sanitizeTelemetry(session.telemetry),
      });
    }
  } catch {
    /* memory store is enough when the file is missing */
  }
}

function saveStore() {
  try {
    const path = storePath();
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify([...store().sessions.values()]));
  } catch {
    /* published hosts may not keep local files */
  }
}
