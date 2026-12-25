import { NextRequest, NextResponse } from "next/server";
import dns from "node:dns/promises";
import net from "node:net";

export const runtime = "nodejs";

const WINDOW_MS = 60_000;
const MAX_HITS = 40;
const hits = new Map<string, { count: number; start: number }>();

const ALLOWED: Record<string, string> = {
  openai: "https://api.openai.com/v1/chat/completions",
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
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!allow(ip)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const provider = String(body.provider || "");
  const model = String(body.model || "").trim();
  const apiKey = String(body.apiKey || "");
  const system = String(body.system || "").slice(0, 8000);
  const user = String(body.user || "").slice(0, 16000);
  const maxTokens = clamp(Number(body.maxTokens) || 700, 64, 2500);

  if (!/^[a-zA-Z0-9._:\/-]{1,120}$/.test(model)) {
    return NextResponse.json({ error: "invalid_model" }, { status: 400 });
  }
  if (!system || !user) {
    return NextResponse.json({ error: "missing_prompt" }, { status: 400 });
  }
  if (apiKey.length > 400) {
    return NextResponse.json({ error: "invalid_key" }, { status: 400 });
  }

  try {
    const target = await resolveTarget(provider, body.baseUrl);
    if (provider !== "custom" && !apiKey) {
      return NextResponse.json({ error: "missing_key" }, { status: 400 });
    }

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    if (provider === "openrouter") {
      headers["HTTP-Referer"] = "https://localhost";
      headers["X-Title"] = "Roblox AI Studio Flow";
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    const upstream = await fetch(target, {
      method: "POST",
      headers,
      redirect: "error",
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature: 0.3,
        max_tokens: maxTokens,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    });
    clearTimeout(timer);

    const raw = await upstream.text();
    if (!upstream.ok) {
      return NextResponse.json(
        { error: "provider_error", status: upstream.status, detail: sanitize(raw).slice(0, 280) },
        { status: 502 },
      );
    }

    const data = JSON.parse(raw) as {
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    };
    const text = data.choices?.[0]?.message?.content ?? "";
    return NextResponse.json({
      text,
      usage: {
        prompt: data.usage?.prompt_tokens ?? 0,
        completion: data.usage?.completion_tokens ?? 0,
        total: data.usage?.total_tokens ?? 0,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "proxy_failed";
    return NextResponse.json({ error: "proxy_failed", detail: sanitize(message) }, { status: 502 });
  }
}

function allow(ip: string) {
  const now = Date.now();
  const cur = hits.get(ip);
  if (!cur || now - cur.start > WINDOW_MS) {
    hits.set(ip, { count: 1, start: now });
    return true;
  }
  cur.count += 1;
  return cur.count <= MAX_HITS;
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

function sanitize(text: string) {
  return text.replace(/sk-[a-zA-Z0-9_-]+/g, "[redacted]").replace(/Bearer\s+\S+/gi, "Bearer [redacted]");
}

async function resolveTarget(provider: string, baseUrl?: string) {
  if (provider in ALLOWED) return ALLOWED[provider];
  if (provider !== "custom") throw new Error("unknown_provider");
  const url = new URL(String(baseUrl || ""));
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("invalid_protocol");
  if (url.username || url.password) throw new Error("invalid_url");
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".local")) {
    throw new Error("local_endpoint_use_browser");
  }
  const addresses = await dns.lookup(host, { all: true });
  for (const addr of addresses) {
    if (isPrivate(addr.address)) throw new Error("private_address_blocked");
  }
  const path = url.pathname.replace(/\/$/, "");
  if (path.endsWith("/chat/completions")) return url.toString();
  return `${url.origin}${path}/chat/completions`;
}

function isPrivate(ip: string) {
  if (net.isIP(ip) === 0) return true;
  if (ip === "127.0.0.1" || ip === "::1" || ip === "0.0.0.0") return true;
  if (ip.startsWith("10.") || ip.startsWith("192.168.") || ip.startsWith("169.254.") || ip.startsWith("127.")) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)) return true;
  if (ip.startsWith("fc") || ip.startsWith("fd") || ip.startsWith("fe80")) return true;
  return false;
}
