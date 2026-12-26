import type { NextRequest } from "next/server";
import { allowClientRequest, beginClientWork, endClientWork, postPinnedJson, readJsonLimited, sameOriginMutation } from "@/lib/netGuard";
import {
  detectNovaLang,
  humanizeNovaReply,
  inferMapIdea,
  novaFallbackReply,
  novaSystemPrompt,
  type NovaMapContext,
  type NovaTurn,
} from "@/lib/novaPersona";
import {
  deepWebSearch,
  formatSearchContext,
  googleSearchUrl,
  isNovaBrainMode,
  needsLiveSearch,
  safeHttpUrl,
  searchQueryFromUser,
  type NovaBrainMode,
  type NovaSearchKeys,
  type NovaSource,
} from "@/lib/novaSearch";
import { bangkokDateReply, bangkokTimeReply, parseNovaCommand } from "@/lib/novaCommands";
import { runResearchDivision } from "@/lib/researchServer";
import { privateJson } from "@/lib/requireViewer";
import type { Lang } from "@/lib/types";

export const runtime = "nodejs";

type BrainId = "google" | "gpt" | "grok";

const brainCooldown = new Map<BrainId, number>();

const ALLOWED: Record<string, string> = {
  openai: "https://api.openai.com/v1/chat/completions",
  grok: "https://api.x.ai/v1/chat/completions",
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
};

type BrainCredential = {
  id: BrainId;
  provider: "gemini" | "openai" | "grok";
  model: string;
  apiKey: string;
};

type Body = {
  messages?: { role?: string; content?: string }[];
  mapContext?: NovaMapContext;
  botName?: string;
  lang?: string;
  brain?: string;
  liveSearch?: boolean;
  keys?: { gemini?: string; openai?: string; grok?: string };
  searchKeys?: NovaSearchKeys;
  provider?: string;
  model?: string;
  apiKey?: string;
  baseUrl?: string;
  division?: string;
};

export async function POST(req: NextRequest) {
  if (!sameOriginMutation(req)) return privateJson({ error: "forbidden" }, 403);
  try {
    return await handleNovaChat(req);
  } catch {
    return privateJson({
      reply: "NOVA ตอบกลับไม่สำเร็จในรอบนี้ ลองถามอีกครั้งได้เลย",
      mapIdea: null,
      source: "fallback",
      brain: "fusion",
      brainsUsed: [],
      sources: [],
      liveSearch: false,
      googleSearchUrl: googleSearchUrl("NOVA"),
    });
  }
}

async function handleNovaChat(req: NextRequest) {
  if (!allowClientRequest(req, "nova-chat", 20)) {
    return privateJson({ error: "rate_limited" }, 429);
  }
  if (!beginClientWork(req, "nova-chat", 3)) {
    return privateJson({ error: "rate_limited" }, 429);
  }
  try {
    return await handleNovaChatBody(req);
  } finally {
    endClientWork(req, "nova-chat");
  }
}

async function handleNovaChatBody(req: NextRequest) {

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
  const brain: NovaBrainMode = isNovaBrainMode(String(body.brain || "")) ? (body.brain as NovaBrainMode) : "fusion";
  const command = parseNovaCommand(lastUser);
  if (command?.type === "time" || command?.type === "date") {
    return privateJson({
      reply: command.type === "time" ? bangkokTimeReply(lang) : bangkokDateReply(lang),
      mapIdea: null,
      source: "fallback",
      brain,
      brainsUsed: [],
      sources: [],
      liveSearch: false,
      googleSearchUrl: googleSearchUrl(lastUser),
    });
  }
  if (body.division === "research") {
    const research = await runResearchDivision({
      query: lastUser,
      lang,
      searchKeys: collectSearchKeys(body),
    });
    return privateJson({
      ...research,
      mapIdea: null,
      source: "fallback",
      brain,
    });
  }
  const liveSearch = body.liveSearch !== false || command?.type === "search";
  const search = needsLiveSearch(lastUser, brain, liveSearch)
    ? await deepWebSearch(lastUser, collectSearchKeys(body))
    : { query: searchQueryFromUser(lastUser), googleSearchUrl: googleSearchUrl(searchQueryFromUser(lastUser) || lastUser), sources: [] as NovaSource[] };
  const sources = search.sources;
  const searchContext = formatSearchContext(sources);
  const system = [
    novaSystemPrompt({ botName, lang, mapContext }),
    searchContext,
    "If live findings are present, paraphrase the real facts into a natural 1 to 3 sentence spoken answer. Do not paste raw titles, snippets, URLs, or source headings into the reply.",
  ]
    .filter(Boolean)
    .join("\n\n");

  const credentials = collectCredentials(body);
  const ordered = orderBrains(brain, credentials);
  if (ordered.length) {
    try {
      const fused = await runBrains({ brain, credentials: ordered, system, messages, liveSearch });
      if (fused.text) {
        return privateJson({
          reply: humanizeNovaReply(fused.text),
          mapIdea: inferMapIdea(lastUser, fused.text),
          source: "model",
          brain,
          brainsUsed: fused.brainsUsed,
          sources: publicSources(mergeSources(sources, fused.sources)),
          liveSearch: sources.length > 0 || fused.sources.length > 0,
          googleSearchUrl: search.googleSearchUrl,
        });
      }
    } catch {
      /* fall through to the local conversational engine */
    }
  }

  const fallback = novaFallbackReply({ botName, lang, messages, mapContext, sources });
  return privateJson({
    reply: humanizeNovaReply(fallback.reply),
    mapIdea: fallback.mapIdea,
    source: "fallback",
    brain,
    brainsUsed: [],
    sources: publicSources(sources),
    liveSearch: sources.length > 0,
    googleSearchUrl: search.googleSearchUrl,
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

function collectSearchKeys(body: Body): NovaSearchKeys {
  return {
    googleCseKey: cleanKey(body.searchKeys?.googleCseKey),
    googleCseCx: cleanKey(body.searchKeys?.googleCseCx),
    serperKey: cleanKey(body.searchKeys?.serperKey),
  };
}

function collectCredentials(body: Body): BrainCredential[] {
  const keys = {
    gemini: cleanKey(body.keys?.gemini),
    openai: cleanKey(body.keys?.openai),
    grok: cleanKey(body.keys?.grok),
  };
  const legacyProvider = String(body.provider || "").trim();
  const legacyKey = cleanKey(body.apiKey);
  if (legacyKey && legacyProvider === "gemini" && !keys.gemini) keys.gemini = legacyKey;
  if (legacyKey && legacyProvider === "openai" && !keys.openai) keys.openai = legacyKey;
  if (legacyKey && legacyProvider === "grok" && !keys.grok) keys.grok = legacyKey;

  const credentials: BrainCredential[] = [];
  if (keys.gemini) credentials.push({ id: "google", provider: "gemini", model: "gemini-2.5-flash", apiKey: keys.gemini });
  if (keys.openai) credentials.push({ id: "gpt", provider: "openai", model: "gpt-4.1", apiKey: keys.openai });
  if (keys.grok) credentials.push({ id: "grok", provider: "grok", model: "grok-3", apiKey: keys.grok });
  return credentials;
}

function orderBrains(mode: NovaBrainMode, credentials: BrainCredential[]) {
  const rank: Record<NovaBrainMode, BrainId[]> = {
    fusion: ["google", "gpt", "grok"],
    google: ["google", "gpt", "grok"],
    gpt: ["gpt", "google", "grok"],
    grok: ["grok", "gpt", "google"],
  };
  return rank[mode]
    .map((id) => credentials.find((item) => item.id === id))
    .filter((item): item is BrainCredential => item !== undefined && !isBrainCooling(item.id));
}

function isBrainCooling(id: BrainId) {
  const until = brainCooldown.get(id) || 0;
  if (until <= Date.now()) {
    brainCooldown.delete(id);
    return false;
  }
  return true;
}

function pauseBrain(id: BrainId, retryAfter: string | null) {
  const seconds = Number(retryAfter);
  const waitSec = Number.isFinite(seconds) && seconds > 0 ? Math.min(Math.max(seconds, 15), 900) : 45;
  brainCooldown.set(id, Date.now() + waitSec * 1000);
}

async function runBrains(opts: {
  brain: NovaBrainMode;
  credentials: BrainCredential[];
  system: string;
  messages: NovaTurn[];
  liveSearch: boolean;
}) {
  if (opts.brain === "fusion" && opts.credentials.length > 1) {
    const settled = await Promise.allSettled(
      opts.credentials.map((credential) => completeBrain(credential, opts.system, opts.messages, opts.liveSearch)),
    );
    const successes = settled
      .map((result, index) =>
        result.status === "fulfilled" && result.value.text
          ? { credential: opts.credentials[index], ...result.value }
          : null,
      )
      .filter((item): item is { credential: BrainCredential; text: string; sources: NovaSource[] } => Boolean(item));
    if (successes.length >= 2) {
      const fusionPrompt = [
        "Fuse these expert drafts into one NOVA answer. Keep the strongest facts, resolve conflicts, and stay in the user's language.",
        ...successes.map((item) => `Draft from ${item.credential.id}:\n${item.text}`),
      ].join("\n\n");
      try {
        const fused = await completeBrain(
          successes[0].credential,
          opts.system,
          [...opts.messages, { role: "user", content: fusionPrompt }],
          false,
        );
        if (fused.text) {
          return {
            text: fused.text,
            brainsUsed: successes.map((item) => item.credential.id),
            sources: successes.flatMap((item) => item.sources).concat(fused.sources),
          };
        }
      } catch {
        /* use the strongest single draft */
      }
    }
    if (successes.length) {
      const best = [...successes].sort((a, b) => b.text.length - a.text.length)[0];
      return { text: best.text, brainsUsed: successes.map((item) => item.credential.id), sources: best.sources };
    }
    throw new Error("fusion_failed");
  }

  let lastError: unknown;
  for (const credential of opts.credentials) {
    try {
      const result = await completeBrain(credential, opts.system, opts.messages, opts.liveSearch);
      if (result.text) return { text: result.text, brainsUsed: [credential.id], sources: result.sources };
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("brains_failed");
}

async function completeBrain(credential: BrainCredential, system: string, messages: NovaTurn[], liveSearch: boolean) {
  if (credential.provider === "gemini") {
    return completeGemini(credential, system, messages, liveSearch);
  }
  const text = await completeChat({
    brainId: credential.id,
    provider: credential.provider,
    model: credential.model,
    apiKey: credential.apiKey,
    system,
    messages,
  });
  return { text, sources: [] as NovaSource[] };
}

async function completeGemini(
  credential: BrainCredential,
  system: string,
  messages: NovaTurn[],
  liveSearch: boolean,
) {
  const href = `https://generativelanguage.googleapis.com/v1beta/models/${credential.model}:generateContent`;
  const payload = {
    systemInstruction: { parts: [{ text: system }] },
    contents: messages.map((message) => ({
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: message.content }],
    })),
    generationConfig: { temperature: 0.6, maxOutputTokens: 1200 },
    ...(liveSearch ? { tools: [{ google_search: {} }] } : {}),
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    let upstream = await postAllowed(
      href,
      { "Content-Type": "application/json", "x-goog-api-key": credential.apiKey },
      JSON.stringify(payload),
      controller.signal,
    );
    if ((upstream.status < 200 || upstream.status >= 300) && liveSearch && upstream.status !== 429) {
      upstream = await postAllowed(
        href,
        { "Content-Type": "application/json", "x-goog-api-key": credential.apiKey },
        JSON.stringify({ ...payload, tools: undefined }),
        controller.signal,
      );
    }
    if (upstream.status === 429) {
      pauseBrain(credential.id, upstream.retryAfter);
      throw new Error("provider_rate_limited");
    }
    if (upstream.status < 200 || upstream.status >= 300) throw new Error("gemini_error");
    const data = JSON.parse(upstream.text) as {
      candidates?: {
        content?: { parts?: { text?: string }[] };
        groundingMetadata?: { groundingChunks?: { web?: { uri?: string; title?: string } }[] };
      }[];
    };
    const text = (data.candidates?.[0]?.content?.parts || []).map((part) => part.text || "").join("").trim();
    const sources = (data.candidates?.[0]?.groundingMetadata?.groundingChunks || [])
      .map((chunk) => ({
        title: String(chunk.web?.title || "Google source").slice(0, 140),
        url: safeHttpUrl(String(chunk.web?.uri || "")),
        snippet: "",
      }))
      .filter((source) => source.url);
    return { text, sources };
  } finally {
    clearTimeout(timer);
  }
}

async function completeChat(opts: {
  brainId: BrainId;
  provider: string;
  model: string;
  apiKey: string;
  system: string;
  messages: NovaTurn[];
}) {
  const target = await resolveTarget(opts.provider);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opts.apiKey) headers.Authorization = `Bearer ${opts.apiKey}`;
  const payload = JSON.stringify({
    model: opts.model,
    temperature: 0.6,
    max_tokens: 1200,
    messages: [{ role: "system", content: opts.system }, ...opts.messages],
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const upstream = target.pinnedIp
      ? await postPinnedJson(target.href, target.pinnedIp, headers, payload, controller.signal)
      : await postAllowed(target.href, headers, payload, controller.signal);
    if (upstream.status === 429) {
      pauseBrain(opts.brainId, upstream.retryAfter);
      throw new Error("provider_rate_limited");
    }
    if (upstream.status < 200 || upstream.status >= 300) throw new Error("provider_error");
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

async function resolveTarget(provider: string) {
  if (provider in ALLOWED) return { href: ALLOWED[provider], pinnedIp: "" };
  throw new Error("unknown_provider");
}

function publicSources(sources: NovaSource[]) {
  return sources.map((source) => ({
    title: source.title,
    url: source.url,
    snippet: source.snippet || "",
  }));
}

function mergeSources(primary: NovaSource[], extra: NovaSource[]) {
  const seen = new Set<string>();
  const next: NovaSource[] = [];
  for (const source of [...primary, ...extra]) {
    const url = safeHttpUrl(source.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    next.push({ title: source.title || url, url, snippet: source.snippet || "", excerpt: source.excerpt || "" });
  }
  return next.slice(0, 8);
}

function cleanKey(value: unknown) {
  const key = String(value || "").trim();
  if (!key || key.length > 400) return "";
  return key;
}
