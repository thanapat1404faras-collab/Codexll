import dns from "node:dns/promises";
import { getPinned, resolvePublicHost } from "./netGuard";
import {
  isNovaBrainMode,
  safeHttpUrl,
  type NovaBrainMode,
  type NovaSearchKeys,
  type NovaSearchResult,
  type NovaSource,
} from "./novaSearchShared";

export {
  isNovaBrainMode,
  safeHttpUrl,
  type NovaBrainMode,
  type NovaSearchKeys,
  type NovaSearchResult,
  type NovaSource,
};

const SEARCH_TIMEOUT_MS = 4500;
const PAGE_TIMEOUT_MS = 5000;
const PAGE_TEXT_CAP = 3200;
const SEARCH_UA = "AETHERFORGE-NOVA/3026";

export function needsLiveSearch(text: string, mode: NovaBrainMode, enabled: boolean) {
  if (!enabled) return false;
  const clean = text.replace(/\s+/g, " ").trim();
  if (extractUserUrls(clean).length) return true;
  if (clean.length < 8) return false;
  if (isCasualSearchSkip(clean)) return false;
  if (/(กี่โมง|เวลาเท่าไหร่|วันนี้วันอะไร|วันที่เท่าไหร่|what time|today'?s date)/i.test(clean)) return false;
  if (/(\?|ล่าสุด|วันนี้|ข่าว|ค้น|วิจัย|เอกสาร|docs|documentation|คืออะไร|what is|how to|อธิบาย|latest|current|update|wiki|ราคา|research|\.com|google|เสิร์ช|ค้นหา|อากาศ|weather)/i.test(clean)) {
    return true;
  }
  if ((mode === "google" || mode === "fusion") && /(roblox|สตูดิโอ|luau|blender|ข่าว|อัปเดต)/i.test(clean) && clean.length >= 16) {
    return true;
  }
  return false;
}

function isCasualSearchSkip(text: string) {
  return /^(สวัสดี|หวัดดี|ดีจ้า|ว่าไง|hello|hi|hey|ทำไรอยู่|ทำอะไรอยู่|เบื่อ|เหนื่อย|เครียด|ง่วง|หิว|กินข้าว|ไม่สนุก|ตลก|เศร้า|ดีใจ|อยากทำแมพ|ทำแมพ)/i.test(
    text,
  );
}

export function googleSearchUrl(query: string) {
  const url = new URL("https://www.google.com/search");
  url.searchParams.set("q", query.replace(/\s+/g, " ").trim().slice(0, 180) || "NOVA");
  return url.toString();
}

export function extractUserUrls(text: string) {
  const found = new Set<string>();
  const pattern = /https?:\/\/[^\s<>"']+|(?:www\.)?(?:[a-z0-9-]+\.)+(?:com|org|net|io|dev|co|app|ai|edu|gov)(?:\/[^\s<>"']*)?/gi;
  for (const match of text.match(pattern) || []) {
    const raw = match.replace(/[),.;]+$/g, "");
    const href = safeHttpUrl(raw.startsWith("http") ? raw : `https://${raw}`);
    if (href) found.add(href);
  }
  return [...found].slice(0, 3);
}

export function extractDomains(text: string) {
  const domains = new Set<string>();
  for (const href of extractUserUrls(text)) {
    try {
      domains.add(new URL(href).hostname.replace(/^www\./, ""));
    } catch {
      /* ignore */
    }
  }
  const bare = text.match(/\b(?:[a-z0-9-]+\.)+(?:com|org|net|io|dev)\b/gi) || [];
  for (const host of bare) domains.add(host.replace(/^www\./, "").toLowerCase());
  return [...domains].slice(0, 3);
}

export function parseBingRss(xml: string): NovaSource[] {
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)];
  const sources: NovaSource[] = [];
  for (const item of items) {
    const block = item[1] || "";
    const title = decodeXml(tag(block, "title"));
    const url = safeHttpUrl(decodeXml(tag(block, "link")));
    const snippet = decodeXml(tag(block, "description")).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (!title || !url) continue;
    sources.push({ title: title.slice(0, 140), url, snippet: snippet.slice(0, 280) });
  }
  return sources.slice(0, 8);
}

export function parseWikipediaOpenSearch(payload: unknown): NovaSource[] {
  if (!Array.isArray(payload) || payload.length < 4) return [];
  const titles = Array.isArray(payload[1]) ? payload[1] : [];
  const snippets = Array.isArray(payload[2]) ? payload[2] : [];
  const urls = Array.isArray(payload[3]) ? payload[3] : [];
  const sources: NovaSource[] = [];
  for (let i = 0; i < titles.length; i += 1) {
    const title = String(titles[i] || "").trim();
    const url = safeHttpUrl(String(urls[i] || ""));
    if (!title || !url) continue;
    sources.push({
      title: title.slice(0, 140),
      url,
      snippet: String(snippets[i] || "").replace(/\s+/g, " ").trim().slice(0, 280),
    });
  }
  return sources.slice(0, 3);
}

export function parseWikipediaSearch(payload: unknown): NovaSource[] {
  if (!payload || typeof payload !== "object") return [];
  const pages = (payload as { query?: { pages?: Record<string, { title?: string; fullurl?: string; extract?: string; index?: number }> } }).query
    ?.pages;
  if (!pages) return [];
  return Object.values(pages)
    .sort((a, b) => (a.index || 99) - (b.index || 99))
    .map((page) => ({
      title: String(page.title || "").slice(0, 140),
      url: safeHttpUrl(String(page.fullurl || "")),
      snippet: String(page.extract || "").replace(/\s+/g, " ").trim().slice(0, 280),
      excerpt: String(page.extract || "").replace(/\s+/g, " ").trim().slice(0, PAGE_TEXT_CAP),
    }))
    .filter((source) => source.title && source.url)
    .slice(0, 3);
}

export function parseDuckDuckGoHtml(html: string): NovaSource[] {
  if (/challenge|anomaly-modal|captcha|bots use duckduckgo/i.test(html) && !/result__a/i.test(html)) return [];
  const sources: NovaSource[] = [];
  const blocks = [...html.matchAll(/<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)];
  for (const block of blocks) {
    const url = unwrapDuckDuckGoUrl(decodeXml(block[1] || ""));
    const title = stripTags(block[2] || "");
    if (!title || !url) continue;
    sources.push({ title: title.slice(0, 140), url, snippet: "" });
  }
  return sources.slice(0, 6);
}

export function parseGoogleHtml(html: string): NovaSource[] {
  if (/enablejs|unusual traffic|detected unusual/i.test(html) && !/\/url\?q=/i.test(html)) return [];
  const sources: NovaSource[] = [];
  for (const match of html.matchAll(/href="\/url\?q=([^"&]+)[^"]*"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const url = safeHttpUrl(decodeURIComponent(match[1] || ""));
    const title = stripTags(match[2] || "");
    if (!url || !title || /google\./i.test(url)) continue;
    sources.push({ title: title.slice(0, 140), url, snippet: "" });
  }
  return dedupeSources(sources).slice(0, 6);
}

export function parseGoogleCse(payload: unknown): NovaSource[] {
  const items = payload && typeof payload === "object" ? (payload as { items?: { title?: string; link?: string; snippet?: string }[] }).items : [];
  if (!Array.isArray(items)) return [];
  return items
    .map((item) => ({
      title: String(item.title || "").slice(0, 140),
      url: safeHttpUrl(String(item.link || "")),
      snippet: String(item.snippet || "").replace(/\s+/g, " ").trim().slice(0, 280),
    }))
    .filter((source) => source.title && source.url)
    .slice(0, 6);
}

export function parseSerper(payload: unknown): NovaSource[] {
  const organic =
    payload && typeof payload === "object" ? (payload as { organic?: { title?: string; link?: string; snippet?: string }[] }).organic : [];
  if (!Array.isArray(organic)) return [];
  return organic
    .map((item) => ({
      title: String(item.title || "").slice(0, 140),
      url: safeHttpUrl(String(item.link || "")),
      snippet: String(item.snippet || "").replace(/\s+/g, " ").trim().slice(0, 280),
    }))
    .filter((source) => source.title && source.url)
    .slice(0, 6);
}

export function extractReadableText(html: string) {
  const title = stripTags((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "").slice(0, 140);
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  const text = decodeXml(stripTags(cleaned)).replace(/\s+/g, " ").trim().slice(0, PAGE_TEXT_CAP);
  return { title, text };
}

export function searchQueryFromUser(text: string) {
  const clean = text.replace(/\s+/g, " ").trim();
  const latin = clean.match(/[A-Za-z][A-Za-z0-9+.#-]{1,}/g) || [];
  const extras: string[] = [];
  if (/roblox|โรบล็อกซ์|โรบล็อก/i.test(clean)) extras.push("Roblox Studio");
  if (/เอกสาร|คู่มือ|docs|documentation/i.test(clean)) extras.push("documentation");
  if (/ล่าสุด|latest|update/i.test(clean)) extras.push("latest");
  if (/luau/i.test(clean)) extras.push("Luau");
  if (/อากาศ|weather/i.test(clean)) extras.push("Bangkok weather today");
  const stripped = clean
    .replace(/^(?:ค้นหา|ค้น|search(?: for)?|google)\s+/i, "")
    .replace(/อากาศกรุงเทพ/g, "อากาศ กรุงเทพ")
    .trim();
  const expanded = [...new Set([...latin, ...extras])].join(" ").trim();
  if (/[\u0E00-\u0E7F]/.test(stripped || clean)) {
    const weather = /อากาศ|weather/i.test(clean) ? " อากาศ กรุงเทพ วันนี้ Bangkok weather" : "";
    return `${stripped || clean}${weather}`.replace(/\s+/g, " ").trim().slice(0, 180);
  }
  return (expanded || stripped || clean).slice(0, 180);
}

export function rankSources(sources: NovaSource[], query: string) {
  const stop = new Set(["ค้นหา", "search", "google", "วันนี้", "หน่อย", "ให้หน่อย", "the", "and", "for"]);
  const tokens = [...query.toLowerCase().matchAll(/[\p{L}\p{N}]{2,}/gu)]
    .map((match) => match[0])
    .filter((token) => !stop.has(token));
  const scored = sources.map((source) => {
    const hay = `${source.title} ${source.url} ${source.snippet} ${source.excerpt || ""}`.toLowerCase();
    let tokenScore = 0;
    for (const token of tokens) {
      if (token.length > 2 && hay.includes(token)) tokenScore += 3;
      else if (/[\u0E00-\u0E7F]/.test(token) && token.length > 8) {
        for (const piece of ["อากาศ", "กรุงเทพ", "อุณหภูมิ", "พยากรณ์", "roblox", "สตูดิโอ"]) {
          if (token.includes(piece) && hay.includes(piece)) tokenScore += 2;
        }
      }
    }
    let score = tokenScore;
    if (tokenScore > 0 && /create\.roblox\.com\/docs|wikipedia\.org/i.test(source.url)) score += 8;
    else if (tokenScore > 0 && /create\.roblox\.com|help\.roblox\.com/i.test(source.url)) score += 4;
    if (/\/login|\/settings\/|play\.google\.com|apps\.apple\.com|microsoft\.com\/store/i.test(source.url)) score -= 8;
    if (/^https?:\/\/(www\.)?roblox\.com\/?$/i.test(source.url)) score -= 2;
    if (/อากาศ|weather|temperature|อุณหภูมิ/i.test(query) && /weather|อากาศ|อุณหภูมิ|°c|open-meteo/i.test(hay)) score += 10;
    return { source, score, tokenScore };
  });
  const matched = scored.filter((item) => item.tokenScore > 0 || item.score > 0);
  const pool = matched.length ? matched : scored;
  return pool.sort((a, b) => b.score - a.score).map((item) => item.source);
}

export async function liveWebSearch(query: string, keys: NovaSearchKeys = {}): Promise<NovaSource[]> {
  const result = await deepWebSearch(query, keys);
  return result.sources;
}

export async function deepWebSearch(query: string, keys: NovaSearchKeys = {}): Promise<NovaSearchResult> {
  const original = query.replace(/\s+/g, " ").trim().slice(0, 180);
  const expanded = searchQueryFromUser(query);
  const domains = extractDomains(query);
  const pasted = extractUserUrls(query);
  const googleUrl = googleSearchUrl(original || expanded);
  if (!original && !pasted.length) return { query: "", googleSearchUrl: googleUrl, sources: [] };

  const thai = /[\u0E00-\u0E7F]/.test(original);
  const webQuery = /[\u0E00-\u0E7F]/.test(original) && expanded && expanded !== original ? `${original} ${expanded}`.slice(0, 180) : expanded || original;
  const siteQueries = [
    ...domains.map((domain) => `site:${domain} ${webQuery}`),
    /roblox|โรบล็อก/i.test(original) && /เอกสาร|คู่มือ|docs|documentation|studio/i.test(original)
      ? "site:create.roblox.com/docs Roblox Studio documentation"
      : "",
  ].filter(Boolean);

  const cseKey = cleanKey(keys.googleCseKey) || cleanKey(process.env.GOOGLE_CSE_API_KEY) || cleanKey(process.env.GOOGLE_API_KEY);
  const cseCx = cleanKey(keys.googleCseCx) || cleanKey(process.env.GOOGLE_CSE_CX) || cleanKey(process.env.GOOGLE_CSE_ID);
  const serperKey = cleanKey(keys.serperKey) || cleanKey(process.env.SERPER_API_KEY);

  const settled = await Promise.allSettled([
    /อากาศ|weather/i.test(original) ? fetchBangkokWeather() : Promise.resolve([] as NovaSource[]),
    fetchGoogleHtml(original || webQuery, thai ? "th" : "en"),
    fetchGoogleNews(webQuery, thai),
    fetchDuckDuckGo(original || webQuery),
    fetchBing(webQuery),
    ...siteQueries.map((siteQuery) => fetchBing(siteQuery)),
    fetchWikipedia("en", webQuery),
    fetchWikipedia("th", original || webQuery),
    cseKey && cseCx ? fetchGoogleCse(webQuery, cseKey, cseCx) : Promise.resolve([] as NovaSource[]),
    serperKey ? fetchSerper(webQuery, serperKey) : Promise.resolve([] as NovaSource[]),
  ]);

  const collected = settled.flatMap((item) => (item.status === "fulfilled" ? item.value : []));
  const rankedAll = rankSources(dedupeSources(collected), `${original} ${webQuery}`);
  const ranked = (
    /อากาศ|weather/i.test(original)
      ? rankedAll.filter((source) => /อากาศ|weather|อุณหภูมิ|forecast|พยากรณ์|open-meteo|อุตุ/i.test(`${source.title} ${source.url} ${source.snippet}`))
      : rankedAll
  ).slice(0, 8);
  const pageTargets = dedupeUrls([...pasted, ...ranked.filter(isHighValuePage).map((source) => source.url)]).slice(0, 3);
  const pages = await Promise.allSettled(pageTargets.map((url) => readPublicPage(url)));
  const excerpts = new Map<string, { title: string; text: string }>();
  for (const page of pages) {
    if (page.status !== "fulfilled" || !page.value?.text) continue;
    excerpts.set(page.value.url.replace(/\/$/, "").toLowerCase(), page.value);
  }

  const sources = ranked.map((source) => {
    const page = excerpts.get(source.url.replace(/\/$/, "").toLowerCase());
    if (!page) return source;
    return {
      ...source,
      title: source.title || page.title,
      snippet: source.snippet || page.text.slice(0, 280),
      excerpt: page.text,
    };
  });

  for (const href of pasted) {
    const page = excerpts.get(href.replace(/\/$/, "").toLowerCase());
    if (!page) continue;
    if (sources.some((source) => source.url.replace(/\/$/, "").toLowerCase() === href.replace(/\/$/, "").toLowerCase())) continue;
    sources.unshift({
      title: page.title || href,
      url: href,
      snippet: page.text.slice(0, 280),
      excerpt: page.text,
    });
  }

  return {
    query: webQuery,
    googleSearchUrl: googleUrl,
    sources: sources.slice(0, 8),
  };
}

export function formatSearchContext(sources: NovaSource[]) {
  if (!sources.length) return "";
  return [
    "Live web findings. Use them for factual or up-to-date claims and do not invent URLs:",
    ...sources.map((source, index) => {
      const body = source.excerpt || source.snippet || "No snippet";
      return `${index + 1}. ${source.title} — ${body} (${source.url})`;
    }),
  ].join("\n");
}

async function fetchBangkokWeather(): Promise<NovaSource[]> {
  const href =
    "https://api.open-meteo.com/v1/forecast?latitude=13.7563&longitude=100.5018&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&timezone=Asia%2FBangkok";
  const text = await fetchText(href, "application/json");
  if (!text) return [];
  try {
    const data = JSON.parse(text) as {
      current?: { temperature_2m?: number; relative_humidity_2m?: number; weather_code?: number; wind_speed_10m?: number };
    };
    const current = data.current;
    if (!current || typeof current.temperature_2m !== "number") return [];
    const sky = weatherLabel(current.weather_code);
    const snippet = `กรุงเทพตอนนี้ ${sky} อุณหภูมิ ${current.temperature_2m}°C ความชื้น ${current.relative_humidity_2m ?? "-"}% ลม ${current.wind_speed_10m ?? "-"} กม./ชม.`;
    return [
      {
        title: "สภาพอากาศกรุงเทพตอนนี้",
        url: "https://open-meteo.com/",
        snippet,
        excerpt: snippet,
      },
    ];
  } catch {
    return [];
  }
}

function weatherLabel(code: number | undefined) {
  if (code === 0) return "ฟ้าโปร่ง";
  if (code === 1 || code === 2) return "มีเมฆบางส่วน";
  if (code === 3) return "เมฆมาก";
  if (code === 45 || code === 48) return "มีหมอก";
  if (code !== undefined && code >= 51 && code <= 67) return "มีฝน";
  if (code !== undefined && code >= 80 && code <= 82) return "มีฝนตกเป็นช่วง";
  if (code !== undefined && code >= 95) return "มีพายุฝนฟ้าคะนอง";
  return "อากาศเปลี่ยนแปลงได้";
}

async function fetchGoogleHtml(query: string, lang: "th" | "en") {
  const url = new URL("https://www.google.com/search");
  url.searchParams.set("q", query);
  url.searchParams.set("hl", lang);
  url.searchParams.set("gbv", "1");
  url.searchParams.set("num", "8");
  const html = await fetchText(url.toString(), "text/html");
  return html ? parseGoogleHtml(html) : [];
}

async function fetchGoogleNews(query: string, thai: boolean) {
  const url = new URL("https://news.google.com/rss/search");
  url.searchParams.set("q", query);
  url.searchParams.set("hl", thai ? "th" : "en-US");
  url.searchParams.set("gl", thai ? "TH" : "US");
  url.searchParams.set("ceid", thai ? "TH:th" : "US:en");
  const xml = await fetchText(url.toString(), "application/rss+xml, application/xml, text/xml");
  return xml ? parseBingRss(xml).slice(0, 4) : [];
}

async function fetchDuckDuckGo(query: string) {
  const htmlUrl = new URL("https://html.duckduckgo.com/html/");
  htmlUrl.searchParams.set("q", query);
  const html = await fetchText(htmlUrl.toString(), "text/html");
  const parsed = html ? parseDuckDuckGoHtml(html) : [];
  if (parsed.length) return parsed;
  const api = new URL("https://api.duckduckgo.com/");
  api.searchParams.set("q", query);
  api.searchParams.set("format", "json");
  api.searchParams.set("no_html", "1");
  const text = await fetchText(api.toString(), "application/json");
  if (!text) return [];
  try {
    const data = JSON.parse(text) as { AbstractText?: string; AbstractURL?: string; Heading?: string; RelatedTopics?: { Text?: string; FirstURL?: string }[] };
    const sources: NovaSource[] = [];
    if (data.AbstractURL && data.Heading) {
      sources.push({
        title: data.Heading.slice(0, 140),
        url: safeHttpUrl(data.AbstractURL),
        snippet: String(data.AbstractText || "").slice(0, 280),
      });
    }
    for (const topic of data.RelatedTopics || []) {
      const url = safeHttpUrl(String(topic.FirstURL || ""));
      const title = String(topic.Text || "").split(" - ")[0] || "";
      if (url && title) sources.push({ title: title.slice(0, 140), url, snippet: String(topic.Text || "").slice(0, 280) });
    }
    return sources.filter((source) => source.url).slice(0, 4);
  } catch {
    return [];
  }
}

async function fetchBing(query: string) {
  const url = new URL("https://www.bing.com/search");
  url.searchParams.set("q", query);
  url.searchParams.set("format", "rss");
  const xml = await fetchText(url.toString(), "application/rss+xml, application/xml, text/xml");
  return xml ? parseBingRss(xml) : [];
}

async function fetchWikipedia(lang: "en" | "th", query: string) {
  const url = new URL(`https://${lang}.wikipedia.org/w/api.php`);
  url.searchParams.set("action", "query");
  url.searchParams.set("generator", "search");
  url.searchParams.set("gsrsearch", query);
  url.searchParams.set("gsrlimit", "3");
  url.searchParams.set("prop", "extracts|info");
  url.searchParams.set("exintro", "1");
  url.searchParams.set("explaintext", "1");
  url.searchParams.set("exchars", "700");
  url.searchParams.set("inprop", "url");
  url.searchParams.set("format", "json");
  const text = await fetchText(url.toString(), "application/json");
  if (!text) return [];
  try {
    return parseWikipediaSearch(JSON.parse(text) as unknown);
  } catch {
    return [];
  }
}

async function fetchGoogleCse(query: string, key: string, cx: string) {
  const url = new URL("https://www.googleapis.com/customsearch/v1");
  url.searchParams.set("key", key);
  url.searchParams.set("cx", cx);
  url.searchParams.set("q", query);
  url.searchParams.set("num", "5");
  const text = await fetchText(url.toString(), "application/json");
  if (!text) return [];
  try {
    return parseGoogleCse(JSON.parse(text) as unknown);
  } catch {
    return [];
  }
}

async function fetchSerper(query: string, key: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEARCH_TIMEOUT_MS);
  try {
    const response = await fetch("https://google.serper.dev/search", {
      method: "POST",
      redirect: "error",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        "X-API-KEY": key,
        "User-Agent": SEARCH_UA,
      },
      body: JSON.stringify({ q: query, num: 6 }),
    });
    if (!response.ok) return [];
    return parseSerper((await response.json()) as unknown);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function readPublicPage(raw: string): Promise<{ url: string; title: string; text: string } | null> {
  let current = safeHttpUrl(raw);
  if (!current) return null;
  for (let hop = 0; hop < 3; hop += 1) {
    const url = new URL(current);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    const resolved = await resolvePageHost(url.hostname);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PAGE_TIMEOUT_MS);
    try {
      const response = resolved.pinnedIp
        ? await getPinned(url.toString(), resolved.pinnedIp, controller.signal, 900_000)
        : await fetchPublicText(url.toString(), controller.signal);
      if (response.status >= 300 && response.status < 400 && response.location) {
        current = safeHttpUrl(new URL(response.location, url).toString());
        if (!current) return null;
        continue;
      }
      if (response.status < 200 || response.status >= 300) return null;
      if (!/text\/html|application\/xhtml|text\/plain|text\/markdown|application\/json/i.test(response.contentType) && response.contentType) {
        return null;
      }
      const rawText = typeof response.body === "string" ? response.body : response.body.toString("utf8");
      const markdownHref = url.pathname.endsWith(".md") ? "" : markdownAlternate(rawText, url.toString());
      if (markdownHref && markdownHref !== url.toString() && markdownMatchesPage(url.toString(), markdownHref)) {
        const markdown = await readPublicPage(markdownHref);
        if (markdown?.text) return { url: url.toString(), title: markdown.title || extractReadableText(rawText).title, text: markdown.text };
      }
      const extracted = /markdown|text\/plain/i.test(response.contentType)
        ? { title: markdownTitle(rawText), text: stripMarkdownFrontMatter(rawText).replace(/\s+/g, " ").trim().slice(0, PAGE_TEXT_CAP) }
        : extractReadableText(rawText);
      if (!extracted.text) return null;
      return { url: url.toString(), title: extracted.title, text: extracted.text };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

async function fetchText(url: string, accept: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEARCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: "GET",
      redirect: "error",
      signal: controller.signal,
      headers: {
        Accept: accept,
        "User-Agent": SEARCH_UA,
      },
    });
    if (!response.ok) return "";
    const text = await response.text();
    return text.slice(0, 220_000);
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

async function resolvePageHost(hostname: string) {
  try {
    return { pinnedIp: await resolvePublicHost(hostname) };
  } catch (err) {
    const addresses = await dns.lookup(hostname, { all: true, verbatim: true }).catch(() => []);
    const intercepted = addresses.length > 0 && addresses.every((item) => isBenchmarkAddress(item.address));
    if (intercepted) return { pinnedIp: "" };
    throw err;
  }
}

function isBenchmarkAddress(ip: string) {
  const parts = ip.split(".").map((part) => Number(part));
  return parts.length === 4 && parts[0] === 198 && (parts[1] === 18 || parts[1] === 19);
}

async function fetchPublicText(url: string, signal: AbortSignal) {
  const response = await fetch(url, {
    method: "GET",
    redirect: "manual",
    signal,
    headers: {
      Accept: "text/html,text/markdown,text/plain,application/json;q=0.8",
      "User-Agent": SEARCH_UA,
    },
  });
  const text = (await response.text()).slice(0, 900_000);
  return {
    status: response.status,
    contentType: response.headers.get("content-type") || "",
    location: response.headers.get("location") || "",
    body: text,
  };
}

function stripMarkdownFrontMatter(text: string) {
  return text.replace(/^---[\s\S]*?---\s*/, "");
}

function markdownTitle(text: string) {
  const front = /^---[\s\S]*?title:\s*"?([^"\n]+)"?/m.exec(text);
  if (front?.[1]) return front[1].trim().slice(0, 140);
  const heading = /^#\s+(.+)$/m.exec(text);
  return (heading?.[1] || "").trim().slice(0, 140);
}

function markdownMatchesPage(pageUrl: string, markdownUrl: string) {
  try {
    const page = new URL(pageUrl);
    const markdown = new URL(markdownUrl);
    if (page.hostname !== markdown.hostname) return false;
    const last = page.pathname.split("/").filter(Boolean).pop() || "";
    if (!last || last === "docs") return false;
    return markdown.pathname.toLowerCase().includes(last.toLowerCase());
  } catch {
    return false;
  }
}

function markdownAlternate(html: string, base: string) {
  const match = /<link[^>]+rel=["']alternate["'][^>]+type=["']text\/markdown["'][^>]+href=["']([^"']+)["']/i.exec(html)
    || /<link[^>]+href=["']([^"']+)["'][^>]+rel=["']alternate["'][^>]+type=["']text\/markdown["']/i.exec(html);
  if (!match?.[1]) return "";
  try {
    return safeHttpUrl(new URL(match[1], base).toString());
  } catch {
    return "";
  }
}

function isHighValuePage(source: NovaSource) {
  return /wikipedia\.org|create\.roblox\.com|docs\.|documentation|developer\.|\.gov|\.edu/i.test(`${source.url} ${source.title}`);
}

function unwrapDuckDuckGoUrl(href: string) {
  try {
    const url = new URL(href, "https://html.duckduckgo.com");
    if (url.hostname.endsWith("duckduckgo.com") && url.pathname === "/l/") {
      return safeHttpUrl(url.searchParams.get("uddg") || "");
    }
    return safeHttpUrl(url.toString());
  } catch {
    return "";
  }
}

function dedupeSources(sources: NovaSource[]) {
  const seen = new Set<string>();
  const next: NovaSource[] = [];
  for (const source of sources) {
    const url = safeHttpUrl(source.url);
    if (!url) continue;
    const key = url.replace(/\/$/, "").toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    next.push({ ...source, url });
  }
  return next;
}

function dedupeUrls(urls: string[]) {
  const seen = new Set<string>();
  const next: string[] = [];
  for (const raw of urls) {
    const url = safeHttpUrl(raw);
    if (!url) continue;
    const key = url.replace(/\/$/, "").toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    next.push(url);
  }
  return next;
}

function tag(block: string, name: string) {
  const match = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i").exec(block);
  return match?.[1]?.trim() || "";
}

function stripTags(value: string) {
  return decodeXml(value.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function decodeXml(value: string) {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .trim();
}

function cleanKey(value: unknown) {
  const key = String(value || "").trim();
  if (!key || key.length > 400) return "";
  return key;
}
