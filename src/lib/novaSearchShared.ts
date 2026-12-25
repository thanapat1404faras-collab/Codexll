export type NovaSource = {
  title: string;
  url: string;
  snippet: string;
  excerpt?: string;
};

export type NovaBrainMode = "fusion" | "google" | "gpt" | "grok";

export type NovaSearchKeys = {
  googleCseKey?: string;
  googleCseCx?: string;
  serperKey?: string;
};

export type NovaSearchResult = {
  query: string;
  googleSearchUrl: string;
  sources: NovaSource[];
};

export function isNovaBrainMode(value: string): value is NovaBrainMode {
  return value === "fusion" || value === "google" || value === "gpt" || value === "grok";
}

export function safeHttpUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    if (url.username || url.password) return "";
    if (isBlockedPublicHost(url.hostname)) return "";
    return url.toString();
  } catch {
    return "";
  }
}

function isBlockedPublicHost(hostname: string) {
  const host = hostname.trim().toLowerCase().replace(/\.$/, "").replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    return true;
  }
  if (host === "metadata" || host === "metadata.google.internal") return true;
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) return true;
  if (/^\d+(?:\.\d+){1,2}$/.test(host)) return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    const parts = v4.slice(1).map((part) => Number(part));
    if (parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    return false;
  }
  if (!host.includes(":")) return false;
  if (host === "::1" || host === "::") return true;
  if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80")) return true;
  return false;
}
