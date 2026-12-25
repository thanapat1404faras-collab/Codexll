import { NextRequest } from "next/server";
import { allowClientRequest, postPinnedJson, readJsonLimited, resolvePublicHost } from "@/lib/netGuard";
import { isQuotaText, parseRetryAfter } from "@/lib/quota";
import { privateJson, requireViewer } from "@/lib/requireViewer";

export const runtime = "nodejs";

const ALLOWED: Record<string, string> = {
  openai: "https://api.openai.com/v1/chat/completions",
  grok: "https://api.x.ai/v1/chat/completions",
  groq: "https://api.groq.com/openai/v1/chat/completions",
  openrouter: "https://openrouter.ai/api/v1/chat/completions",
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
  huggingface: "https://router.huggingface.co/v1/chat/completions",
};

type Body = {
  provider?: string;
  model?: string;
  apiKey?: string;
  baseUrl?: string;
  system?: string;
  user?: string;
  maxTokens?: number;
};

export async function POST(req: NextRequest) {
  const denied = await requireViewer(req);
  if (denied) return denied;

  if (!allowClientRequest(req, "ai", 40)) {
    return privateJson({ error: "rate_limited" }, 429);
  }

  let body: Body;
  try {
    body = await readJsonLimited<Body>(req, 64_000);
  } catch (err) {
    const tooLarge = err instanceof Error && err.message === "payload_too_large";
    return privateJson({ error: tooLarge ? "payload_too_large" : "invalid_json" }, tooLarge ? 413 : 400);
  }

  const provider = String(body.provider || "");
  const model = String(body.model || "").trim();
  const apiKey = String(body.apiKey || "");
  const system = String(body.system || "").slice(0, 8000);
  const user = String(body.user || "").slice(0, 16000);
  const maxTokens = clamp(Number(body.maxTokens) || 700, 64, 2500);

  if (!/^[a-zA-Z0-9._:\/-]{1,120}$/.test(model)) {
    return privateJson({ error: "invalid_model" }, 400);
  }
  if (!system || !user) {
    return privateJson({ error: "missing_prompt" }, 400);
  }
  if (apiKey.length > 400) {
    return privateJson({ error: "invalid_key" }, 400);
  }

  try {
    const target = await resolveTarget(provider, body.baseUrl);
    if (provider !== "custom" && !apiKey) {
      return privateJson({ error: "missing_key" }, 400);
    }

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    if (provider === "openrouter") {
      headers["HTTP-Referer"] = "https://localhost";
      headers["X-Title"] = "Roblox AI Studio Flow";
    }

    const payload = JSON.stringify({
      model,
      temperature: 0.3,
      max_tokens: maxTokens,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    const upstream =
      target.pinnedIp
        ? await postPinnedJson(target.href, target.pinnedIp, headers, payload, controller.signal)
        : await postAllowed(target.href, headers, payload, controller.signal);
    clearTimeout(timer);

    if (upstream.status >= 300 && upstream.status < 400) {
      return privateJson({ error: "provider_error", status: upstream.status, detail: "redirect_blocked" }, 502);
    }
    if (upstream.status < 200 || upstream.status >= 300) {
      const detail = sanitize(upstream.text).slice(0, 280);
      if (isQuotaText(upstream.status, upstream.text)) {
        return privateJson(
          {
            error: "quota_exhausted",
            status: upstream.status,
            detail,
            retryAfter: parseRetryAfter(upstream.retryAfter, upstream.text),
          },
          429,
        );
      }
      return privateJson(
        { error: "provider_error", status: upstream.status, detail },
        502,
      );
    }

    const data = JSON.parse(upstream.text) as {
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    };
    const text = data.choices?.[0]?.message?.content ?? "";
    return privateJson({
      text,
      usage: {
        prompt: data.usage?.prompt_tokens ?? 0,
        completion: data.usage?.completion_tokens ?? 0,
        total: data.usage?.total_tokens ?? 0,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "proxy_failed";
    return privateJson({ error: "proxy_failed", detail: sanitize(message) }, 502);
  }
}

async function postAllowed(target: string, headers: Record<string, string>, body: string, signal: AbortSignal) {
  const upstream = await fetch(target, {
    method: "POST",
    headers,
    redirect: "error",
    signal,
    body,
  });
  return {
    status: upstream.status,
    text: await upstream.text(),
    retryAfter: upstream.headers.get("retry-after"),
  };
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

function sanitize(text: string) {
  return text
    .replace(/sk-[a-zA-Z0-9_-]+/g, "[redacted]")
    .replace(/xai-[a-zA-Z0-9_-]+/g, "[redacted]")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]");
}

async function resolveTarget(provider: string, baseUrl?: string) {
  if (provider in ALLOWED) return { href: ALLOWED[provider], pinnedIp: "" };
  if (provider !== "custom") throw new Error("unknown_provider");
  const url = new URL(String(baseUrl || ""));
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("invalid_protocol");
  if (url.username || url.password) throw new Error("invalid_url");
  const pinnedIp = await resolvePublicHost(url.hostname);
  const path = url.pathname.replace(/\/$/, "");
  const href = path.endsWith("/chat/completions") ? url.toString() : `${url.origin}${path}/chat/completions`;
  return { href, pinnedIp };
}
