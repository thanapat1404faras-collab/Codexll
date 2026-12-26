import { QuotaError } from "./quota";
import { readJson } from "./readJson";

import type { ProviderConfig } from "./types";

export async function callModel(opts: {
  config: ProviderConfig;
  system: string;
  user: string;
  maxTokens: number;
  signal?: AbortSignal;
}): Promise<{ text: string; tokensIn: number; tokensOut: number }> {
  const { config } = opts;
  if (config.provider === "custom") {
    return callLocal(opts);
  }

  const res = await fetch("/api/ai", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: opts.signal,
    body: JSON.stringify({
      provider: config.provider,
      model: config.model,
      apiKey: config.apiKey,
      baseUrl: config.baseUrl,
      system: opts.system,
      user: opts.user,
      maxTokens: opts.maxTokens,
    }),
  });
  const data = await readJson<{
    text?: string;
    error?: string;
    detail?: string;
    retryAfter?: number | null;
    usage?: { prompt?: number; completion?: number };
  }>(res);
  if (data.error === "quota_exhausted" || data.error === "rate_limited" || res.status === 429) {
    throw new QuotaError(data.detail || data.error || "quota_exhausted", data.retryAfter ?? null);
  }
  if (!res.ok || !data.text) {
    throw new Error(data.detail || data.error || "ai_failed");
  }
  return {
    text: data.text,
    tokensIn: data.usage?.prompt || 0,
    tokensOut: data.usage?.completion || 0,
  };
}

export async function call3d(opts: {
  vendor: "meshy" | "tripo";
  apiKey: string;
  prompt: string;
  signal?: AbortSignal;
}): Promise<string> {
  const res = await fetch("/api/threed", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: opts.signal,
    body: JSON.stringify({ vendor: opts.vendor, apiKey: opts.apiKey, prompt: opts.prompt }),
  });
  const data = await readJson<{ modelUrl?: string; error?: string; detail?: string }>(res);
  if (!res.ok) throw new Error(data.detail || data.error || "3d_failed");
  return data.modelUrl || "";
}

function customChatUrl(baseUrl: string) {
  const parsed = new URL(baseUrl);
  const local = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  if (parsed.username || parsed.password) throw new Error("invalid_custom_url");
  if (local) {
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("invalid_custom_url");
  } else if (parsed.protocol !== "https:") {
    throw new Error("invalid_custom_url");
  }
  if (parsed.search || parsed.hash) throw new Error("invalid_custom_url");
  if (local && parsed.port === "11434" && parsed.pathname === "/") parsed.pathname = "/v1";
  const base = parsed.toString().replace(/\/$/, "");
  return base.endsWith("/chat/completions") ? base : `${base}/chat/completions`;
}

async function callLocal(opts: {
  config: ProviderConfig;
  system: string;
  user: string;
  maxTokens: number;
  signal?: AbortSignal;
}) {
  const url = customChatUrl(opts.config.baseUrl);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opts.config.apiKey) headers.Authorization = `Bearer ${opts.config.apiKey}`;
  const res = await fetch(url, {
    method: "POST",
    headers,
    signal: opts.signal,
    body: JSON.stringify({
      model: opts.config.model,
      temperature: 0.3,
      max_tokens: opts.maxTokens,
      messages: [
        { role: "system", content: opts.system },
        { role: "user", content: opts.user },
      ],
    }),
  });
  if (res.status === 429) throw new QuotaError("local_429", null);
  if (!res.ok) throw new Error(`local_${res.status}`);
  const data = await readJson<{
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  }>(res);
  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("empty_local_response");
  return {
    text,
    tokensIn: data.usage?.prompt_tokens || 0,
    tokensOut: data.usage?.completion_tokens || 0,
  };
}
