import { readJson } from "./readJson";
import type { PcCommand, PcResult, PcSessionView } from "./pcLinkShared";

export type { PcCommand, PcResult, PcSessionView };

const TOKEN_KEY = "roblox-ai-studio-flow:pc-link-token";

export function loadPcLinkToken() {
  if (typeof window === "undefined") return "";
  return localStorage.getItem(TOKEN_KEY) || "";
}

export function savePcLinkToken(token: string) {
  if (!token) localStorage.removeItem(TOKEN_KEY);
  else localStorage.setItem(TOKEN_KEY, token);
}

export async function pairPcLink(pairCode?: string) {
  const res = await fetch("/api/pc-link/pair", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(pairCode ? { pairCode } : {}),
  });
  const data = await readJson<PcSessionView & { error?: string }>(res);
  if (!res.ok || !data.deviceToken) throw new Error(data.error || "pair_failed");
  savePcLinkToken(data.deviceToken);
  return data;
}

export async function fetchPcLinkStatus() {
  const res = await fetch("/api/pc-link/status", { cache: "no-store" });
  const data = await readJson<PcSessionView & { error?: string }>(res);
  if (!res.ok) throw new Error(data.error || "status_failed");
  if (!data.deviceToken) return pairPcLink();
  savePcLinkToken(data.deviceToken);
  return data;
}

export async function sendPcLinkCommand(command: Record<string, unknown>) {
  const res = await fetch("/api/pc-link/command", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(command),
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
