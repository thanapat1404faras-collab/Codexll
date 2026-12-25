import { NextRequest } from "next/server";
import { allowRequest, postPinnedJson, readJsonLimited, resolvePublicHost } from "@/lib/netGuard";
import {
  detectNovaLang,
  inferMapIdea,
  novaFallbackReply,
  novaSystemPrompt,
  stripMapIdea,
  type NovaMapContext,
  type NovaTurn,
} from "@/lib/novaPersona";
import { privateJson, requireViewer } from "@/lib/requireViewer";
import type { Lang } from "@/lib/types";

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
  messages?: { role?: string; content?: string }[];
  mapContext?: NovaMapContext;
  botName?: string;
  lang?: string;
  provider?: string;
  model?: string;
  apiKey?: string;
  baseUrl?: string;
};

export async function POST(req: NextRequest) {
  const denied = await requireViewer(req);
  if (denied) return denied;

  if (!allowRequest("nova-chat", 40)) {
    return privateJson({ error: "rate_limited" }, 429);
  }

  let body: Body;
  try {
    body = await readJsonLimited<Body>(req, 96_000);
  } catch (err) {
    const tooLarge = err instanceof Error && err.message === "payload_too_large";
    return privateJson({ error: tooLarge ? "payload_too_large" : "invalid_json" }, tooLarge ? 413 : 400);
  }

  const messages = normalizeMessages(body.messages);
  if (!messages.length) {
    return privateJson({ error: "missing_messages" }, 400);
  }

  const botName = String(body.botName || "NOVA").replace(/\s+/g, " ").trim().slice(0, 24) || "NOVA";
  const lastUser = [...messages].reverse().find((item) => item.role === "user")?.content || "";
  const lang: Lang = detectNovaLang(lastUser, body.lang === "en" ? "en" : "th");
  const mapContext = {
    fileName: String(body.mapContext?.fileName || "").slice(0, 120),
    mapName: String(body.mapContext?.mapName || "").slice(0, 48),
  };

  const credential = resolveCredential(body);
  if (credential) {
    try {
      const text = await completeChat({
        ...credential,
        system: novaSystemPrompt({ botName, lang, mapContext }),
        messages,
      });
      if (text) {
        return privateJson({
          reply: stripMapIdea(text),
          mapIdea: inferMapIdea(lastUser, text),
          source: "model",
        });
      }
    } catch {
      /* fall through to the local conversational engine */
    }
  }

  const fallback = novaFallbackReply({ botName, lang, messages, mapContext });
  return privateJson({
    reply: stripMapIdea(fallback.reply),
    mapIdea: fallback.mapIdea,
    source: "fallback",
  });
}

function normalizeMessages(input: Body["messages"]): NovaTurn[] {
  if (!Array.isArray(input)) return [];
  const turns: NovaTurn[] = [];
  for (const item of input.slice(-32)) {
    const role = item?.role === "assistant" ? "assistant" : item?.role === "user" ? "user" : null;
    const content = String(item?.content || "").trim().slice(0, 4000);
    if (!role || !content) continue;
    turns.push({ role, content });
  }
  return turns;
}

function resolveCredential(body: Body) {
  const provider = String(body.provider || "").trim();
  const model = String(body.model || "").trim();
  const apiKey = String(body.apiKey || "").trim();
  if (provider && provider !== "demo" && (apiKey || provider === "custom") && model) {
    if (apiKey.length > 400) return null;
    if (provider !== "custom" && !(provider in ALLOWED)) return null;
    if (!/^[a-zA-Z0-9._:\/-]{1,120}$/.test(model)) return null;
    return { provider, model, apiKey, baseUrl: String(body.baseUrl || "") };
  }
  const xai = process.env.XAI_API_KEY?.trim() || "";
  if (xai) return { provider: "grok", model: "grok-3", apiKey: xai, baseUrl: "" };
  const openai = process.env.OPENAI_API_KEY?.trim() || "";
  if (openai) return { provider: "openai", model: "gpt-4.1", apiKey: openai, baseUrl: "" };
  return null;
}

async function completeChat(opts: {
  provider: string;
  model: string;
  apiKey: string;
  baseUrl: string;
  system: string;
  messages: NovaTurn[];
}) {
  const target = await resolveTarget(opts.provider, opts.baseUrl);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opts.apiKey) headers.Authorization = `Bearer ${opts.apiKey}`;
  if (opts.provider === "openrouter") {
    headers["HTTP-Referer"] = "https://localhost";
    headers["X-Title"] = "Roblox AI Studio Flow";
  }
  const payload = JSON.stringify({
    model: opts.model,
    temperature: 0.6,
    max_tokens: 1200,
    messages: [{ role: "system", content: opts.system }, ...opts.messages],
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  try {
    const upstream = target.pinnedIp
      ? await postPinnedJson(target.href, target.pinnedIp, headers, payload, controller.signal)
      : await postAllowed(target.href, headers, payload, controller.signal);
    if (upstream.status < 200 || upstream.status >= 300) {
      throw new Error("provider_error");
    }
    const data = JSON.parse(upstream.text) as { choices?: { message?: { content?: string } }[] };
    return String(data.choices?.[0]?.message?.content || "").trim();
  } finally {
    clearTimeout(timer);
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
