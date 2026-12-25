import { deepWebSearch, googleSearchUrl, safeHttpUrl, type NovaSearchKeys, type NovaSource } from "./novaSearch";
import { clipAtWord, executiveResearchAnswer, plainResearchText, queryBreakdown, superviseResearchAnswer } from "./researchAnswer";
import type { Lang } from "./types";

export async function runResearchDivision(opts: {
  query: string;
  lang: Lang;
  searchKeys?: NovaSearchKeys;
}) {
  const query = opts.query.replace(/\s+/g, " ").trim().slice(0, 180);
  const search = await deepWebSearch(query, {
    googleCseKey: cleanKey(opts.searchKeys?.googleCseKey),
    googleCseCx: cleanKey(opts.searchKeys?.googleCseCx),
    serperKey: cleanKey(opts.searchKeys?.serperKey),
  });
  const sources = preferRelevant(query, publicSources(search.sources));
  const draft = executiveResearchAnswer(query, sources, opts.lang);
  const supervised = superviseResearchAnswer(query, sources, opts.lang, draft);
  return {
    division: "research" as const,
    query,
    breakdown: queryBreakdown(query),
    reply: supervised.reply,
    sources,
    googleSearchUrl: search.googleSearchUrl || googleSearchUrl(query),
    brainsUsed: ["Live Search"],
    audit: supervised.audit,
    liveSearch: sources.length > 0,
  };
}

function publicSources(sources: NovaSource[]) {
  return sources
    .map((source) => ({
      title: plainResearchText(String(source.title || "")).slice(0, 140),
      url: safeHttpUrl(String(source.url || "")),
      snippet: tidySnippet(String(source.snippet || "")),
    }))
    .filter((source) => source.url && source.title)
    .slice(0, 8);
}

function preferRelevant(query: string, sources: ReturnType<typeof publicSources>) {
  const tokens = [...query.toLowerCase().matchAll(/[\p{L}\p{N}]{3,}/gu)].map((match) => match[0]);
  let pool = sources;
  if (/roblox|โรบล็อก/i.test(query)) {
    const roblox = pool.filter((source) => /roblox|creator hub|create\.roblox/i.test(`${source.title} ${source.url} ${source.snippet}`));
    if (roblox.length) pool = roblox;
  }
  if (!tokens.length) return pool;
  const need = Math.min(2, tokens.length);
  const matched = pool.filter((source) => {
    const hay = `${source.title} ${source.url} ${source.snippet}`.toLowerCase();
    return tokens.filter((token) => hay.includes(token)).length >= need;
  });
  return matched.length ? matched : pool;
}

export function tidySnippet(value: string) {
  let text = plainResearchText(value);
  if (/^[a-z]/.test(text)) {
    const next = text.search(/\s[A-Z\u0E00-\u0E7F0-9]/);
    text = next > 0 && next < 48 ? text.slice(next + 1).trim() : text.replace(/^\S+\s+/, "").trim();
  }
  if (/[A-Za-z0-9]$/.test(text) && !/[.!?…]$/.test(text)) {
    text = text.replace(/\s+\S+$/, "").trim();
  }
  return clipAtWord(text, 220);
}

function cleanKey(value: unknown) {
  const key = String(value || "").trim();
  if (!key || key.length > 400) return "";
  return key;
}
