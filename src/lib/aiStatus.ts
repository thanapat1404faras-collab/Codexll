import type { AiEngineStatus, AiStatusPayload } from "./aiStatusShared";

export type { AiEngineStatus, AiStatusPayload };
export const AI_STATUS_CACHE_MS = 30_000;

let cache: { at: number; payload: AiStatusPayload } | null = null;

export function readServerAiKeys(env: NodeJS.ProcessEnv = process.env) {
  return {
    grok: env.XAI_API_KEY?.trim() || "",
    codex: env.OPENAI_API_KEY?.trim() || "",
  };
}

export function fallbackStatus(checkedAt = new Date().toISOString()): AiEngineStatus {
  return { configured: false, live: false, mode: "fallback", checkedAt };
}

export function configuredStatus(checkedAt = new Date().toISOString()): AiEngineStatus {
  return { configured: true, live: false, mode: "configured", checkedAt };
}

export function engineStatusFromKey(apiKey: string, checkedAt = new Date().toISOString()): AiEngineStatus {
  return apiKey ? configuredStatus(checkedAt) : fallbackStatus(checkedAt);
}

export async function getAiStatus(opts?: {
  env?: NodeJS.ProcessEnv;
  now?: () => number;
  bypassCache?: boolean;
}): Promise<AiStatusPayload> {
  const now = opts?.now?.() ?? Date.now();
  if (!opts?.bypassCache && cache && now - cache.at < AI_STATUS_CACHE_MS) return cache.payload;

  const checkedAt = new Date(now).toISOString();
  const keys = readServerAiKeys(opts?.env ?? process.env);
  const payload = {
    grok: engineStatusFromKey(keys.grok, checkedAt),
    codex: engineStatusFromKey(keys.codex, checkedAt),
    checkedAt,
  };
  cache = { at: now, payload };
  return payload;
}

export function resetAiStatusCache() {
  cache = null;
}

export function statusContainsSecret(payload: unknown, secrets: string[]) {
  const blob = JSON.stringify(payload);
  return secrets.some((secret) => secret && blob.includes(secret));
}
