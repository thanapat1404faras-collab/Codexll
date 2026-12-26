"use client";

import { bangkokStamp } from "@/lib/summarySheet";
import { t } from "@/lib/catalog";
import type { AiEngineStatus, AiStatusPayload } from "@/lib/aiStatusShared";
import type { Lang } from "@/lib/types";

export default function AiStatusStrip({
  lang,
  status,
  busy,
  onRefresh,
}: {
  lang: Lang;
  status: AiStatusPayload | null;
  busy?: boolean;
  onRefresh: () => void;
}) {
  return (
    <section className="ai-status-strip" aria-label={t(lang, "แถบตรวจสถานะการทำงานจริง", "Grok × Codex Live Status")}>
      <div className="ai-status-head">
        <div>
          <p className="nova-kicker">{t(lang, "GROK × CODEX LIVE STATUS", "GROK × CODEX LIVE STATUS")}</p>
          <h3>{t(lang, "แถบตรวจสถานะการทำงานจริง (Grok × Codex Live Status)", "Grok × Codex Live Status")}</h3>
        </div>
        <button className="ai-status-refresh" type="button" onClick={onRefresh} disabled={busy}>
          {busy ? t(lang, "กำลังตรวจ...", "Checking...") : t(lang, "ตรวจสถานะอีกครั้ง", "Check status again")}
        </button>
      </div>
      <div className="ai-status-badges">
        <StatusBadge
          lang={lang}
          title="Grok (xAI)"
          missing={t(lang, "โหมดสำรองในเว็บ (ยังไม่ได้ใส่ XAI_API_KEY)", "In-app fallback (XAI_API_KEY is not set)")}
          status={status?.grok ?? null}
        />
        <StatusBadge
          lang={lang}
          title="Codex (OpenAI / GPT 6.3 Astra)"
          missing={t(lang, "โหมดสำรองในเว็บ (ยังไม่ได้ใส่ OPENAI_API_KEY)", "In-app fallback (OPENAI_API_KEY is not set)")}
          status={status?.codex ?? null}
        />
      </div>
      <small>
        {t(lang, "ตรวจล่าสุด", "Last checked")}{" "}
        {status?.checkedAt ? `${bangkokStamp(Date.parse(status.checkedAt))} UTC+7` : "—"}
      </small>
    </section>
  );
}

function StatusBadge({
  lang,
  title,
  missing,
  status,
}: {
  lang: Lang;
  title: string;
  missing: string;
  status: AiEngineStatus | null;
}) {
  const live = Boolean(status?.configured && status.live);
  const label = !status
    ? t(lang, "กำลังตรวจสถานะ", "Checking status")
    : !status.configured
      ? missing
      : live
        ? t(lang, `Live API จริง (${status.latencyMs ?? 0} ms)`, `Live API (${status.latencyMs ?? 0} ms)`)
        : t(lang, `ตั้งค่าคีย์แล้ว แต่ยังเชื่อม Live API ไม่ได้${status.error ? ` · ${status.error}` : ""}`, `Key is set, but the live API check failed${status.error ? ` · ${status.error}` : ""}`);
  return (
    <div className={`ai-status-badge ${live ? "live" : status?.configured ? "warn" : "fallback"}`}>
      <b>{title}</b>
      <span>{label}</span>
    </div>
  );
}
