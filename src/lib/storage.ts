import { applyGrokCodexCoop, defaultSettings, PIPELINE_REV } from "./catalog";
import { createEvolutionState, normalizeEvolutionState, type AgentEvolutionState } from "./evolution";
import type { AgentId, AppSettings } from "./types";
import { loadUiTheme, normalizeUiTheme } from "./uiTheme";

const SETTINGS_KEY = "roblox-ai-studio-flow:settings";
const CACHE_KEY = "roblox-ai-studio-flow:cache";
const EVOLUTION_KEY = "roblox-ai-studio-flow:evolution";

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
    const enabled = { ...base.enabled };
    for (const id of Object.keys(enabled) as AgentId[]) {
      if (typeof parsed.enabled?.[id] === "boolean") enabled[id] = parsed.enabled[id]!;
    }
    const merged: AppSettings = {
      ...base,
      ...parsed,
      global: { ...base.global, ...parsed.global },
      enabled,
      perAgent: parsed.perAgent ?? {},
      providerKeys,
      coopPreset: Boolean(parsed.coopPreset),
      pipelineRev: Number(parsed.pipelineRev) || 0,
      astraModel: parsed.astraModel?.trim() || base.astraModel,
      pauseOnQuota: parsed.pauseOnQuota !== false,
      googleCseKey: String(parsed.googleCseKey || ""),
      googleCseCx: String(parsed.googleCseCx || ""),
      serperKey: String(parsed.serperKey || ""),
      uiTheme: normalizeUiTheme(parsed.uiTheme || loadUiTheme()),
    };
    if (merged.pipelineRev !== PIPELINE_REV) {
      return applyGrokCodexCoop({ ...merged, tokenBudget: Math.max(merged.tokenBudget || 0, 8000) });
    }
    return merged;
  } catch {
    return defaultSettings();
  }
}

export function saveSettings(settings: AppSettings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function loadEvolution(): AgentEvolutionState {
  if (typeof window === "undefined") return createEvolutionState();
  try {
    const raw = localStorage.getItem(EVOLUTION_KEY);
    if (!raw) return createEvolutionState();
    return normalizeEvolutionState(JSON.parse(raw));
  } catch {
    return createEvolutionState();
  }
}

export function saveEvolution(state: AgentEvolutionState) {
  localStorage.setItem(EVOLUTION_KEY, JSON.stringify(state));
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
