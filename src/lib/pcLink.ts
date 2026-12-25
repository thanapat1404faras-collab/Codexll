import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { sql, withTransaction, type SqlQuery } from "./db";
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

const OWNER_PC_SUB = "owner";

type PcSession = {
  ownerSub: string;
  pairCode: string;
  deviceToken: string;
  tokenHash: string;
  pcName: string;
  lastSeen: number;
  runningApps: PcRunningApp[];
  installedApps: PcInstalledApp[];
  queue: PcCommand[];
  results: PcResult[];
  telemetry: PcTelemetry | null;
};

type SessionRow = {
  owner_sub: string;
  pair_code: string;
  device_token: string;
  token_hash: string | null;
  pc_name: string;
  last_seen: string | number;
  running_apps: unknown;
  installed_apps: unknown;
  queue: unknown;
  results: unknown;
  telemetry: unknown;
};

export function hashDeviceToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function tokensMatch(token: string, tokenHash: string) {
  const left = Buffer.from(hashDeviceToken(token), "hex");
  const right = Buffer.from(tokenHash, "hex");
  return left.length === 32 && right.length === 32 && timingSafeEqual(left, right);
}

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

export async function resetPcLinkStore() {
  await sql("delete from pc_link_sessions");
}

export async function pairPcLink(input?: { issueToken?: boolean }): Promise<PcSessionView> {
  const existing = await loadOwnerSession();
  if (existing && !input?.issueToken && existing.tokenHash) {
    return viewOf(existing);
  }
  await pruneIdleSessions();
  const deviceToken = randomBytes(32).toString("hex");
  const tokenHash = hashDeviceToken(deviceToken);
  const session: PcSession = {
    ownerSub: OWNER_PC_SUB,
    pairCode: existing?.pairCode || (await mintPairCode()),
    deviceToken,
    tokenHash,
    pcName: existing?.pcName || "",
    lastSeen: existing?.lastSeen || 0,
    runningApps: existing?.runningApps || [],
    installedApps: existing?.installedApps || [],
    queue: existing?.queue || [],
    results: existing?.results || [],
    telemetry: existing?.telemetry || null,
  };
  if (existing) await replaceOwnerToken(session);
  else await insertSession(session);
  if (input?.issueToken) return { ...viewOf(session), deviceToken };
  return viewOf(session);
}

export async function pcLinkStatusForOwner(): Promise<PcSessionView> {
  const session = await loadOwnerSession();
  if (!session) {
    return {
      paired: false,
      pairCode: "",
      deviceToken: "",
      online: false,
      pcName: "",
      lastSeen: 0,
      runningApps: [],
      installedApps: [],
      results: [],
      telemetry: null,
    };
  }
  return viewOf(session);
}

export async function queueOwnerPcCommand(raw: unknown): Promise<PcCommand> {
  return withTransaction(async (query) => {
    const session = await loadOwnerSession(query, true);
    if (!session) throw new Error("not_paired");
    if (!isOnline(session)) throw new Error("pc_offline");
    const command = validatePcCommand(raw);
    if (session.queue.length >= 20) session.queue.shift();
    session.queue.push(command);
    await saveSession(session, query);
    return command;
  });
}

async function pruneIdleSessions() {
  const rows = await sql<{ n: string | number }>("select count(*) as n from pc_link_sessions");
  if (Number(rows[0]?.n || 0) < 2500) return;
  await sql(
    `delete from pc_link_sessions
     where owner_sub in (
       select owner_sub from pc_link_sessions
       where last_seen = 0
       order by pair_code
       limit 200
     )`,
  );
}

export async function pcLinkStatusByToken(token: string): Promise<PcSessionView> {
  return viewOf(await sessionByToken(token));
}

export async function heartbeatPcLink(input: {
  token: string;
  pcName?: string;
  runningApps?: unknown;
  installedApps?: unknown;
  telemetry?: unknown;
}) {
  return withTransaction(async (query) => {
    const session = await sessionByToken(input.token, query, true);
    session.pcName = cleanLabel(input.pcName || session.pcName || "Windows PC", 48) || "Windows PC";
    session.lastSeen = Date.now();
    session.runningApps = sanitizeRunning(input.runningApps);
    session.installedApps = sanitizeInstalled(input.installedApps);
    if (input.telemetry !== undefined) session.telemetry = sanitizeTelemetry(input.telemetry);
    await saveSession(session, query);
    return viewOf(session);
  });
}

export async function queuePcCommand(token: string, raw: unknown): Promise<PcCommand> {
  return withTransaction(async (query) => {
    const session = await sessionByToken(token, query, true);
    if (!isOnline(session)) throw new Error("pc_offline");
    const command = validatePcCommand(raw);
    if (session.queue.length >= 20) session.queue.shift();
    session.queue.push(command);
    await saveSession(session, query);
    return command;
  });
}

export async function pollPcCommand(token: string): Promise<PcCommand | null> {
  return withTransaction(async (query) => {
    const session = await sessionByToken(token, query, true);
    session.lastSeen = Date.now();
    const command = session.queue.shift() || null;
    await saveSession(session, query);
    return command;
  });
}

export async function reportPcResult(input: {
  token: string;
  commandId?: string;
  ok?: boolean;
  message?: string;
  runningApps?: unknown;
}) {
  return withTransaction(async (query) => {
    const session = await sessionByToken(input.token, query, true);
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
    await saveSession(session, query);
    return result;
  });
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

async function sessionByToken(token: string, query: SqlQuery = sql, lock = false) {
  const clean = String(token || "").trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(clean)) throw new Error("invalid_token");
  const tokenHash = hashDeviceToken(clean);
  const rows = await query<SessionRow>(
    `select * from pc_link_sessions where token_hash = $1${lock ? " for update" : ""}`,
    [tokenHash],
  );
  const session = rows[0] ? fromRow(rows[0]) : undefined;
  if (!session || !session.tokenHash || !tokensMatch(clean, session.tokenHash)) throw new Error("invalid_token");
  return session;
}

async function loadOwnerSession(query: SqlQuery = sql, lock = false) {
  const rows = await query<SessionRow>(
    `select * from pc_link_sessions where owner_sub = $1${lock ? " for update" : ""}`,
    [OWNER_PC_SUB],
  );
  return rows[0] ? fromRow(rows[0]) : null;
}

async function insertSession(session: PcSession) {
  await sql(
    `insert into pc_link_sessions (
      owner_sub, pair_code, device_token, token_hash, pc_name, last_seen,
      running_apps, installed_apps, queue, results, telemetry
    ) values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb, $10::jsonb, $11::jsonb)`,
    [
      session.ownerSub,
      session.pairCode,
      session.tokenHash,
      session.tokenHash,
      session.pcName,
      session.lastSeen,
      JSON.stringify(session.runningApps),
      JSON.stringify(session.installedApps),
      JSON.stringify(session.queue),
      JSON.stringify(session.results),
      session.telemetry ? JSON.stringify(session.telemetry) : null,
    ],
  );
}

async function replaceOwnerToken(session: PcSession) {
  await sql(
    `update pc_link_sessions set
      device_token = $2,
      token_hash = $3,
      last_seen = 0,
      queue = '[]'::jsonb
    where owner_sub = $1`,
    [session.ownerSub, session.tokenHash, session.tokenHash],
  );
}

async function saveSession(session: PcSession, query: SqlQuery) {
  await query(
    `update pc_link_sessions set
      pc_name = $2,
      last_seen = $3,
      running_apps = $4::jsonb,
      installed_apps = $5::jsonb,
      queue = $6::jsonb,
      results = $7::jsonb,
      telemetry = $8::jsonb
    where owner_sub = $1`,
    [
      session.ownerSub,
      session.pcName,
      session.lastSeen,
      JSON.stringify(session.runningApps),
      JSON.stringify(session.installedApps),
      JSON.stringify(session.queue),
      JSON.stringify(session.results),
      session.telemetry ? JSON.stringify(session.telemetry) : null,
    ],
  );
}

function fromRow(row: SessionRow): PcSession {
  return {
    ownerSub: row.owner_sub,
    pairCode: row.pair_code,
    deviceToken: "",
    tokenHash: row.token_hash || "",
    pcName: row.pc_name || "",
    lastSeen: Number(row.last_seen) || 0,
    runningApps: sanitizeRunning(asJson(row.running_apps, [])),
    installedApps: sanitizeInstalled(asJson(row.installed_apps, [])),
    queue: sanitizeQueue(asJson(row.queue, [])),
    results: sanitizeResults(asJson(row.results, [])),
    telemetry: sanitizeTelemetry(asJson(row.telemetry, null)),
  };
}

function asJson<T>(value: unknown, fallback: T): T {
  if (value == null) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

function sanitizeQueue(input: unknown): PcCommand[] {
  if (!Array.isArray(input)) return [];
  const commands: PcCommand[] = [];
  for (const item of input.slice(0, 20)) {
    try {
      const command = validatePcCommand(item);
      const row = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
      if (typeof row.id === "string" && row.id) command.id = row.id.slice(0, 64);
      if (typeof row.createdAt === "number") command.createdAt = row.createdAt;
      commands.push(command);
    } catch {
      /* drop invalid queued commands */
    }
  }
  return commands;
}

function sanitizeResults(input: unknown): PcResult[] {
  if (!Array.isArray(input)) return [];
  const results: PcResult[] = [];
  for (const item of input.slice(0, 20)) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const commandId = cleanLabel(String(row.commandId || ""), 64);
    if (!commandId) continue;
    results.push({
      commandId,
      ok: Boolean(row.ok),
      message: cleanLabel(String(row.message || ""), 180),
      runningApps: sanitizeRunning(row.runningApps),
      at: Number(row.at) || 0,
    });
  }
  return results;
}

function viewOf(session: PcSession): PcSessionView {
  return {
    paired: Boolean(session.tokenHash),
    pairCode: "",
    deviceToken: "",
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

async function mintPairCode(): Promise<string> {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  const bytes = randomBytes(10);
  for (const byte of bytes) code += alphabet[byte % alphabet.length];
  const pairCode = `NOVA-${code}`;
  const existing = await sql("select 1 from pc_link_sessions where pair_code = $1", [pairCode]);
  return existing.length ? mintPairCode() : pairCode;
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
  if (value == null || value === "") return null;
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
