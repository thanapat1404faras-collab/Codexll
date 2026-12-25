import { defaultSettings } from "./catalog";
import type { AppSettings } from "./types";

const SETTINGS_KEY = "roblox-ai-studio-flow:settings";
const CACHE_KEY = "roblox-ai-studio-flow:cache";

export function loadSettings(): AppSettings {
  if (typeof window === "undefined") return defaultSettings();
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaultSettings();
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const base = defaultSettings();
    const providerKeys = { ...(parsed.providerKeys ?? {}) };
    if (parsed.global?.provider && parsed.global.apiKey && !providerKeys[parsed.global.provider]) {
      providerKeys[parsed.global.provider] = parsed.global.apiKey;
    }
    return {
      ...base,
      ...parsed,
      global: { ...base.global, ...parsed.global },
      enabled: { ...base.enabled, ...parsed.enabled },
      perAgent: parsed.perAgent ?? {},
      providerKeys,
      coopPreset: Boolean(parsed.coopPreset),
    };
  } catch {
    return defaultSettings();
  }
}

export function saveSettings(settings: AppSettings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

type CacheShape = Record<string, { at: number; text: string }>;

export function readCache(key: string): string | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const cache = JSON.parse(raw) as CacheShape;
    const hit = cache[key];
    if (!hit) return null;
    if (Date.now() - hit.at > 1000 * 60 * 60 * 12) return null;
    return hit.text;
  } catch {
    return null;
  }
}

export function writeCache(key: string, text: string) {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const cache = (raw ? JSON.parse(raw) : {}) as CacheShape;
    cache[key] = { at: Date.now(), text };
    const entries = Object.entries(cache).slice(-40);
    localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    /* ignore quota */
  }
}
