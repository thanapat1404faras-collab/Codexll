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
    return url.toString();
  } catch {
    return "";
  }
}
