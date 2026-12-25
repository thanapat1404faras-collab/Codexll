import { readJson } from "./readJson";
import type { PcCommand, PcResult, PcSessionView } from "./pcLinkShared";

export type { PcCommand, PcResult, PcSessionView };

const TOKEN_KEY = "roblox-ai-studio-flow:pc-link-token";
let pairInflight: Promise<PcSessionView> | null = null;
let statusInflight: Promise<PcSessionView> | null = null;

export function loadPcLinkToken() {
  if (typeof window === "undefined") return "";
  return localStorage.getItem(TOKEN_KEY) || "";
}

export function savePcLinkToken(token: string) {
  if (!token) localStorage.removeItem(TOKEN_KEY);
  else localStorage.setItem(TOKEN_KEY, token);
}

function pcLinkHeaders(json = false) {
  const headers: Record<string, string> = {};
  if (json) headers["Content-Type"] = "application/json";
  const token = loadPcLinkToken();
  if (token) headers["x-pc-link-token"] = token;
  return headers;
}

export async function pairPcLink(pairCode?: string) {
  if (!pairCode && pairInflight) return pairInflight;
  const run = (async () => {
    const token = loadPcLinkToken();
    const res = await fetch("/api/pc-link/pair", {
      method: "POST",
      credentials: "include",
      headers: pcLinkHeaders(true),
      body: JSON.stringify(pairCode ? { pairCode, token } : token ? { token } : {}),
    });
    const data = await readJson<PcSessionView & { error?: string }>(res);
    if (!res.ok || !data.deviceToken) throw new Error(data.error || "pair_failed");
    savePcLinkToken(data.deviceToken);
    return data;
  })();
  if (!pairCode) {
    pairInflight = run.finally(() => {
      pairInflight = null;
    });
    return pairInflight;
  }
  return run;
}

export async function fetchPcLinkStatus() {
  if (statusInflight) return statusInflight;
  statusInflight = (async () => {
    const token = loadPcLinkToken();
    const url = token ? `/api/pc-link/status?token=${encodeURIComponent(token)}` : "/api/pc-link/status";
    const res = await fetch(url, { cache: "no-store", credentials: "include", headers: pcLinkHeaders() });
    const data = await readJson<PcSessionView & { error?: string; paired?: boolean }>(res);
    if (!res.ok) throw new Error(data.error || "status_failed");
    if (!data.deviceToken || data.paired === false) return pairPcLink();
    savePcLinkToken(data.deviceToken);
    return data;
  })().finally(() => {
    statusInflight = null;
  });
  return statusInflight;
}

export async function sendPcLinkCommand(command: Record<string, unknown>) {
  const token = loadPcLinkToken() || (await pairPcLink()).deviceToken;
  const res = await fetch("/api/pc-link/command", {
    method: "POST",
    credentials: "include",
    headers: pcLinkHeaders(true),
    body: JSON.stringify({ ...command, token }),
  });
  const data = await readJson<{ ok?: boolean; command?: PcCommand; error?: string }>(res);
  if (!res.ok || !data.command) throw new Error(data.error || "command_failed");
  return data.command;
}

export async function waitPcLinkResult(commandId: string, timeoutMs = 9000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const status = await fetchPcLinkStatus();
      const hit = (status.results || []).find((item) => item.commandId === commandId);
      if (hit) return hit;
    } catch {
      /* keep waiting through a brief status blip or rate-limit */
    }
    await new Promise((resolve) => window.setTimeout(resolve, 400));
  }
  throw new Error("pc_timeout");
}

export async function runPcLinkCommand(command: Record<string, unknown>) {
  const queued = await sendPcLinkCommand(command);
  return waitPcLinkResult(queued.id);
}
