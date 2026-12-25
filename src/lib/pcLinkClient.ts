import { readJson } from "./readJson";
import type { PcCommand, PcResult, PcSessionView } from "./pcLinkShared";

export type { PcCommand, PcResult, PcSessionView };

const EMPTY: PcSessionView = {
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

let pairInflight: Promise<PcSessionView> | null = null;
let statusInflight: Promise<PcSessionView> | null = null;

export async function pairPcLink(opts?: { issueToken?: boolean }) {
  if (!opts?.issueToken && pairInflight) return pairInflight;
  const run = (async () => {
    const res = await fetch("/api/pc-link/pair", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ issueToken: Boolean(opts?.issueToken) }),
    });
    const data = await readJson<PcSessionView & { error?: string }>(res);
    if (res.status === 401) return EMPTY;
    if (!res.ok) throw new Error(data.error || "pair_failed");
    return data;
  })();
  if (!opts?.issueToken) {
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
    const res = await fetch("/api/pc-link/status", { cache: "no-store", credentials: "include" });
    if (res.status === 401) return EMPTY;
    const data = await readJson<PcSessionView & { error?: string; paired?: boolean }>(res);
    if (!res.ok) throw new Error(data.error || "status_failed");
    if (data.paired === false) return pairPcLink();
    return data;
  })().finally(() => {
    statusInflight = null;
  });
  return statusInflight;
}

export async function sendPcLinkCommand(command: Record<string, unknown>) {
  const res = await fetch("/api/pc-link/command", {
    method: "POST",
    credentials: "include",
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
