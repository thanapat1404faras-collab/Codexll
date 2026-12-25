import type { TokenMode, UsageTotals } from "./types";

export function estimateTokens(text: string): number {
  if (!text) return 0;
  const thai = (text.match(/[\u0E00-\u0E7F]/g) || []).length;
  const rest = text.length - thai;
  return Math.max(1, Math.ceil(thai / 1.6 + rest / 3.6));
}

export function compactJson(value: unknown): string {
  return JSON.stringify(value);
}

export function modeMultiplier(mode: TokenMode): number {
  if (mode === "eco") return 0.55;
  if (mode === "balanced") return 0.78;
  return 1;
}

export function emptyUsage(): UsageTotals {
  return {
    tokensIn: 0,
    tokensOut: 0,
    tokensSaved: 0,
    costUsd: 0,
    contextPct: 8,
  };
}

export function savedPercent(used: number, saved: number): number {
  const total = used + saved;
  if (total <= 0) return 0;
  return Math.round((saved / total) * 100);
}

export function estimateCost(
  tokens: number,
  free: boolean,
  provider: string,
): number {
  if (free || provider === "demo" || provider === "custom") return 0;
  if (provider === "openai") return Number(((tokens / 1_000_000) * 0.4).toFixed(4));
  if (provider === "grok") return Number(((tokens / 1_000_000) * 0.3).toFixed(4));
  return 0;
}

export function hashKey(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}
