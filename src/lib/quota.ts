export const ASTRA_MODEL = "gpt-6.3-astra";
export const ASTRA_LABEL = "GPT 6.3 Astra";

export class QuotaError extends Error {
  retryAfter: number | null;

  constructor(message: string, retryAfter: number | null) {
    super(message);
    this.name = "QuotaError";
    this.retryAfter = retryAfter;
  }
}

export function isQuotaText(status: number, text: string) {
  const value = text.toLowerCase();
  return (
    status === 429 ||
    value.includes("insufficient_quota") ||
    value.includes("rate_limit_exceeded") ||
    value.includes("quota")
  );
}

export function parseRetryAfter(header: string | null | undefined, body = "") {
  if (header) {
    const seconds = Number(header);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds);
    const date = Date.parse(header);
    if (Number.isFinite(date)) return Math.max(0, Math.ceil((date - Date.now()) / 1000));
  }
  const match = /retry[-_ ]after["\s:=]+(\d+)/i.exec(body);
  if (match) return Number(match[1]);
  return null;
}

export function quotaPauseText(studio: "grok" | "codex", lang: "th" | "en" = "th") {
  if (studio === "grok") {
    return lang === "en"
      ? "Grok quota is exhausted. Generation is paused until the quota resets."
      : "โควต้า Grok เต็ม — หยุดการสร้างไว้ชั่วคราวเพื่อรอโควต้ารีเซ็ต";
  }
  return lang === "en"
    ? "GPT 6.3 Astra quota is exhausted. Generation is paused until the quota resets."
    : "โควต้า GPT 6.3 Astra เต็ม — หยุดการสร้างไว้ชั่วคราวเพื่อรอโควต้ารีเซ็ต";
}

export function isQuotaError(error: unknown): error is QuotaError {
  if (error instanceof QuotaError) return true;
  if (!(error instanceof Error)) return false;
  const value = error.message.toLowerCase();
  return (
    value.includes("quota_exhausted") ||
    value.includes("insufficient_quota") ||
    value.includes("rate_limit_exceeded") ||
    value.includes("rate_limited") ||
    value.includes("local_429") ||
    /\b429\b/.test(value)
  );
}
