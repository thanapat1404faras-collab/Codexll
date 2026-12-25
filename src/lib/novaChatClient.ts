import { readJson } from "./readJson";
import { novaFallbackReply, type NovaMapContext, type NovaMapIdea, type NovaTurn } from "./novaPersona";
import type { Lang, ProviderConfig } from "./types";

export type NovaChatResult = {
  reply: string;
  mapIdea: NovaMapIdea | null;
  source: "model" | "fallback";
};

export async function callNovaChat(opts: {
  messages: NovaTurn[];
  mapContext?: NovaMapContext;
  botName: string;
  lang: Lang;
  config: ProviderConfig;
}): Promise<NovaChatResult> {
  const fallback = () => {
    const local = novaFallbackReply({
      botName: opts.botName,
      lang: opts.lang,
      messages: opts.messages,
      mapContext: opts.mapContext,
    });
    return { reply: local.reply.replace(/\n?MAP_IDEA:\s*.+$/im, "").trim(), mapIdea: local.mapIdea, source: "fallback" as const };
  };

  try {
    if (opts.config.provider === "custom" && isLocalUrl(opts.config.baseUrl)) {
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
      error?: string;
    }>(res);
    if (!res.ok || !data.reply) return fallback();
    return {
      reply: data.reply,
      mapIdea: data.mapIdea ?? null,
      source: data.source === "model" ? "model" : "fallback",
    };
  } catch {
    return fallback();
  }
}

function isLocalUrl(url: string) {
  try {
    const parsed = new URL(url);
    return parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  } catch {
    return false;
  }
}

async function callLocalNova(opts: {
  messages: NovaTurn[];
  mapContext?: NovaMapContext;
  botName: string;
  lang: Lang;
  config: ProviderConfig;
}): Promise<NovaChatResult> {
  const { novaSystemPrompt, inferMapIdea, stripMapIdea } = await import("./novaPersona");
  const base = opts.config.baseUrl.replace(/\/$/, "");
  const url = base.endsWith("/chat/completions") ? base : `${base}/chat/completions`;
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
  };
}
