import { getPinned, resolvePublicHost } from "./netGuard";
import type { AiEngineStatus, AiStatusPayload } from "./aiStatusShared";

export type { AiEngineStatus, AiStatusPayload };
export const AI_STATUS_CACHE_MS = 30_000;
export const AI_STATUS_TIMEOUT_MS = 5_000;

type ProbeResult = { ok: boolean; status: number };

let cache: { at: number; payload: AiStatusPayload } | null = null;
let inflight: Promise<AiStatusPayload> | null = null;

export function readServerAiKeys(env: NodeJS.ProcessEnv = process.env) {
  return {
    grok: env.XAI_API_KEY?.trim() || "",
    codex: env.OPENAI_API_KEY?.trim() || "",
  };
}

export function fallbackStatus(checkedAt = new Date().toISOString()): AiEngineStatus {
  return { configured: false, live: false, mode: "fallback", checkedAt };
}

export function sanitizeProbeError(error: unknown, status?: number) {
  if (status === 401 || status === 403) return "unauthorized";
  if (status === 429) return "rate_limited";
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (message.includes("timeout") || message.includes("abort")) return "timeout";
  if (status && status >= 400) return "upstream_error";
  return "unreachable";
}

export async function probeModelsEndpoint(
  url: string,
  apiKey: string,
  timeoutMs = AI_STATUS_TIMEOUT_MS,
): Promise<ProbeResult> {
  const host = new URL(url).hostname;
  const pinnedIp = await resolvePublicHost(host);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const result = await getPinned(url, pinnedIp, controller.signal, 200_000, {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
    });
    return { ok: result.status >= 200 && result.status < 300, status: result.status };
  } finally {
    clearTimeout(timer);
  }
}

export async function checkEngine(opts: {
  apiKey: string;
  url: string;
  probe?: (url: string, apiKey: string) => Promise<ProbeResult>;
  now?: () => number;
}): Promise<AiEngineStatus> {
  const checkedAt = new Date(opts.now?.() ?? Date.now()).toISOString();
  if (!opts.apiKey) return fallbackStatus(checkedAt);
  const started = opts.now?.() ?? Date.now();
  try {
    const probe = opts.probe ?? ((url, key) => probeModelsEndpoint(url, key));
    const result = await probe(opts.url, opts.apiKey);
    const latencyMs = Math.max(0, (opts.now?.() ?? Date.now()) - started);
    if (!result.ok) {
      return {
        configured: true,
        live: false,
        latencyMs,
        checkedAt,
        error: sanitizeProbeError(null, result.status),
      };
    }
    return { configured: true, live: true, latencyMs, checkedAt };
  } catch (error) {
    const latencyMs = Math.max(0, (opts.now?.() ?? Date.now()) - started);
    return {
      configured: true,
      live: false,
      latencyMs,
      checkedAt,
      error: sanitizeProbeError(error),
    };
  }
}

export async function getAiStatus(opts?: {
  env?: NodeJS.ProcessEnv;
  probe?: (url: string, apiKey: string) => Promise<ProbeResult>;
  now?: () => number;
  bypassCache?: boolean;
}): Promise<AiStatusPayload> {
  const now = opts?.now?.() ?? Date.now();
  if (!opts?.bypassCache && cache && now - cache.at < AI_STATUS_CACHE_MS) return cache.payload;
  if (!opts?.bypassCache && inflight) return inflight;

  const run = (async () => {
    const keys = readServerAiKeys(opts?.env ?? process.env);
    const [grok, codex] = await Promise.all([
      checkEngine({
        apiKey: keys.grok,
        url: "https://api.x.ai/v1/models",
        probe: opts?.probe,
        now: opts?.now,
      }),
      checkEngine({
        apiKey: keys.codex,
        url: "https://api.openai.com/v1/models",
        probe: opts?.probe,
        now: opts?.now,
      }),
    ]);
    const payload = { grok, codex, checkedAt: new Date(now).toISOString() };
    cache = { at: now, payload };
    return payload;
  })();

  if (!opts?.bypassCache) inflight = run;
  try {
    return await run;
  } finally {
    if (inflight === run) inflight = null;
  }
}

export function resetAiStatusCache() {
  cache = null;
  inflight = null;
}

export function statusContainsSecret(payload: unknown, secrets: string[]) {
  const blob = JSON.stringify(payload);
  return secrets.some((secret) => secret && blob.includes(secret));
}
