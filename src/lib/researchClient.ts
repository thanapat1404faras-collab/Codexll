import { readJson } from "./readJson";
import { executiveResearchAnswer, queryBreakdown, superviseResearchAnswer } from "./researchAnswer";
import { safeHttpUrl, type NovaSource } from "./novaSearchShared";
import type { ZeroErrorEntry } from "./zeroError";
import type { Lang } from "./types";

export type ResearchResult = {
  query: string;
  breakdown: string[];
  reply: string;
  sources: NovaSource[];
  googleSearchUrl: string;
  brainsUsed: string[];
  audit: ZeroErrorEntry[];
};

export async function callResearchAi(opts: {
  query: string;
  lang: Lang;
  searchKeys?: { googleCseKey: string; googleCseCx: string; serperKey: string };
}): Promise<ResearchResult> {
  const fallback = (): ResearchResult => {
    const supervised = superviseResearchAnswer(opts.query, [], opts.lang, "");
    return {
      query: opts.query,
      breakdown: queryBreakdown(opts.query),
      reply: supervised.reply || executiveResearchAnswer(opts.query, [], opts.lang),
      sources: [],
      googleSearchUrl: "",
      brainsUsed: [],
      audit: supervised.audit,
    };
  };
  try {
    const res = await fetch("/api/research-ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: opts.query,
        lang: opts.lang,
        searchKeys: opts.searchKeys,
      }),
    });
    const data = await readJson<Partial<ResearchResult> & { error?: string }>(res);
    if (!res.ok || !data.reply) return fallback();
    return {
      query: data.query || opts.query,
      breakdown: Array.isArray(data.breakdown) ? data.breakdown.map(String).slice(0, 4) : queryBreakdown(opts.query),
      reply: data.reply,
      sources: sanitizeSources(data.sources),
      googleSearchUrl: safeHttpUrl(String(data.googleSearchUrl || "")),
      brainsUsed: Array.isArray(data.brainsUsed) ? data.brainsUsed.map(String) : [],
      audit: Array.isArray(data.audit) ? data.audit : [],
    };
  } catch {
    return fallback();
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
