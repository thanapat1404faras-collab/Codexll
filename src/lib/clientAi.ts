import { QuotaError } from "./quota";
import { readJson } from "./readJson";

import type { ProviderConfig } from "./types";

export async function callModel(opts: {
  config: ProviderConfig;
  system: string;
  user: string;
  maxTokens: number;
}): Promise<{ text: string; tokensIn: number; tokensOut: number }> {
  const { config } = opts;
  if (config.provider === "custom" && isLocalUrl(config.baseUrl)) {
    return callLocal(opts);
  }

  const res = await fetch("/api/ai", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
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
}): Promise<string> {
  const res = await fetch("/api/threed", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(opts),
  });
  const data = await readJson<{ modelUrl?: string; error?: string; detail?: string }>(res);
  if (!res.ok) throw new Error(data.detail || data.error || "3d_failed");
  return data.modelUrl || "";
}

function isLocalUrl(url: string) {
  try {
    const u = new URL(url);
    return u.hostname === "localhost" || u.hostname === "127.0.0.1";
  } catch {
    return false;
  }
}

async function callLocal(opts: {
  config: ProviderConfig;
  system: string;
  user: string;
  maxTokens: number;
}) {
  const base = opts.config.baseUrl.replace(/\/$/, "");
  const url = base.endsWith("/chat/completions") ? base : `${base}/chat/completions`;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opts.config.apiKey) headers.Authorization = `Bearer ${opts.config.apiKey}`;
  const res = await fetch(url, {
    method: "POST",
    headers,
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
  return {
    text: data.choices?.[0]?.message?.content || "",
    tokensIn: data.usage?.prompt_tokens || 0,
    tokensOut: data.usage?.completion_tokens || 0,
  };
}
