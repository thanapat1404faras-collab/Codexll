import { readJson } from "./readJson";
import { humanizeNovaReply, novaFallbackReply, type NovaMapContext, type NovaMapIdea, type NovaTurn } from "./novaPersona";
import { safeHttpUrl, type NovaBrainMode, type NovaSource } from "./novaSearchShared";
import type { Lang, ProviderConfig } from "./types";

export type NovaChatResult = {
  reply: string;
  mapIdea: NovaMapIdea | null;
  source: "model" | "fallback";
  brain: NovaBrainMode;
  brainsUsed: string[];
  sources: NovaSource[];
  liveSearch: boolean;
  googleSearchUrl: string;
};

export async function callNovaChat(opts: {
  messages: NovaTurn[];
  mapContext?: NovaMapContext;
  botName: string;
  lang: Lang;
  config: ProviderConfig;
  brain: NovaBrainMode;
  liveSearch: boolean;
  keys: { gemini: string; openai: string; grok: string };
  searchKeys?: { googleCseKey: string; googleCseCx: string; serperKey: string };
}): Promise<NovaChatResult> {
  const fallback = (): NovaChatResult => {
    const local = novaFallbackReply({
      botName: opts.botName,
      lang: opts.lang,
      messages: opts.messages,
      mapContext: opts.mapContext,
    });
    return {
      reply: humanizeNovaReply(local.reply),
      mapIdea: local.mapIdea,
      source: "fallback",
      brain: opts.brain,
      brainsUsed: [],
      sources: [],
      liveSearch: false,
      googleSearchUrl: "",
    };
  };

  try {
    if (opts.config.provider === "custom") {
      return await callLocalNova(opts);
    }
    const res = await fetch("/api/nova-chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: opts.messages,
        mapContext: opts.mapContext,
        botName: opts.botName,
        lang: opts.lang,
        brain: opts.brain,
        liveSearch: opts.liveSearch,
        keys: opts.keys,
        searchKeys: opts.searchKeys,
        provider: opts.config.provider === "demo" ? "" : opts.config.provider,
        model: opts.config.provider === "demo" ? "" : opts.config.model,
        apiKey: opts.config.provider === "demo" ? "" : opts.config.apiKey,
        baseUrl: opts.config.baseUrl,
      }),
    });
    const data = await readJson<{
      reply?: string;
      mapIdea?: NovaMapIdea | null;
      source?: "model" | "fallback";
      brain?: NovaBrainMode;
      brainsUsed?: string[];
      sources?: NovaSource[];
      liveSearch?: boolean;
      googleSearchUrl?: string;
      error?: string;
    }>(res);
    if (!res.ok || !data.reply) return fallback();
    return {
      reply: data.reply,
      mapIdea: data.mapIdea ?? null,
      source: data.source === "model" ? "model" : "fallback",
      brain: data.brain || opts.brain,
      brainsUsed: Array.isArray(data.brainsUsed) ? data.brainsUsed : [],
      sources: sanitizeSources(data.sources),
      liveSearch: Boolean(data.liveSearch),
      googleSearchUrl: safeGoogleSearchUrl(data.googleSearchUrl),
    };
  } catch {
    return fallback();
  }
}

function safeGoogleSearchUrl(value: string | undefined) {
  const href = safeHttpUrl(String(value || ""));
  if (!href) return "";
  try {
    const url = new URL(href);
    if (url.hostname !== "www.google.com" && url.hostname !== "google.com") return "";
    if (url.pathname !== "/search") return "";
    return url.toString();
  } catch {
    return "";
  }
}

function sanitizeSources(sources: NovaSource[] | undefined) {
  if (!Array.isArray(sources)) return [];
  return sources
    .map((source) => ({
      title: String(source?.title || "").slice(0, 140),
      url: safeHttpUrl(String(source?.url || "")),
      snippet: String(source?.snippet || "").slice(0, 280),
    }))
    .filter((source) => source.url && source.title);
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
  const base = parsed.toString().replace(/\/$/, "");
  return base.endsWith("/chat/completions") ? base : `${base}/chat/completions`;
}

async function callLocalNova(opts: {
  messages: NovaTurn[];
  mapContext?: NovaMapContext;
  botName: string;
  lang: Lang;
  config: ProviderConfig;
  brain: NovaBrainMode;
}): Promise<NovaChatResult> {
  const { novaSystemPrompt, inferMapIdea, stripMapIdea } = await import("./novaPersona");
  const url = customChatUrl(opts.config.baseUrl);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opts.config.apiKey) headers.Authorization = `Bearer ${opts.config.apiKey}`;
  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: opts.config.model,
      temperature: 0.6,
      max_tokens: 1200,
      messages: [
        { role: "system", content: novaSystemPrompt({ botName: opts.botName, lang: opts.lang, mapContext: opts.mapContext }) },
        ...opts.messages,
      ],
    }),
  });
  const data = await readJson<{ choices?: { message?: { content?: string } }[] }>(res);
  const raw = data.choices?.[0]?.message?.content?.trim() || "";
  if (!raw) throw new Error("empty_local");
  const lastUser = [...opts.messages].reverse().find((item) => item.role === "user")?.content || "";
  return {
    reply: stripMapIdea(raw),
    mapIdea: inferMapIdea(lastUser, raw),
    source: "model",
    brain: opts.brain,
    brainsUsed: ["local"],
    sources: [],
    liveSearch: false,
    googleSearchUrl: "",
  };
}
