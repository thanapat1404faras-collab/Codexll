"use client";

import { useEffect, useState } from "react";
import { deriveBuildTracker, type BuildClock } from "@/lib/buildTracker";
import { t } from "@/lib/catalog";
import type { DualLaneLive } from "@/lib/dualEngine";
import type { AgentId, Lang, NodeStatus } from "@/lib/types";

export default function BuildTracker({
  lang,
  statuses,
  enabled,
  running,
  paused,
  clock,
  hasArtifacts,
  dualLanes,
  onStop,
}: {
  lang: Lang;
  statuses: Record<AgentId, NodeStatus>;
  enabled: Record<AgentId, boolean>;
  running: boolean;
  paused: boolean;
  clock: BuildClock;
  hasArtifacts: boolean;
  dualLanes?: DualLaneLive;
  onStop?: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!running || paused) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running, paused]);

  const view = deriveBuildTracker({
    lang,
    statuses,
    enabled,
    running,
    paused,
    clock,
    hasArtifacts,
    now,
  });

  return (
    <section className="build-tracker" aria-label={t(lang, "ตัวติดตามขั้นตอนการสร้าง", "Build stage tracker")}>
      <header className="build-tracker-head">
        <div>
          <p className="nova-kicker">{t(lang, "BUILD STAGE TRACKER", "BUILD STAGE TRACKER")}</p>
          <h3>{t(lang, "ขั้นตอนการสร้าง ตัวแทนที่ทำงาน และเวลา", "Build Stage, Active AI & Time Tracker")}</h3>
        </div>
        <div className="build-tracker-progress" aria-live="polite">
          <strong>{view.percent}%</strong>
          <span>{view.stepLabel}</span>
        </div>
      </header>

      <div className="build-progress-bar" aria-hidden>
        <i style={{ width: `${view.percent}%` }} />
      </div>

      <ol className="build-stage-list">
        {view.stages.map((stage) => (
          <li key={stage.id} className={`build-stage ${stage.status}`}>
            <b>
              {stage.index}. {stage.title}
            </b>
            <span>{stage.statusLabel}</span>
            <em>{stage.durationLabel}</em>
          </li>
        ))}
      </ol>

      <article className="max-perf-card" aria-live="polite">
        <div className="build-live-top">
          <b>{t(lang, "โหมดประสิทธิภาพสูงสุด (Grok × Codex Max-Performance)", "Max-Performance mode (Grok × Codex)")}</b>
          <em className="astra-badge">{t(lang, "สองเครื่องยนต์ทำงานพร้อมกัน", "Both engines running together")}</em>
        </div>
        <div className="dual-lane-grid">
          <div className={`dual-lane ${dualLanes?.grokBusy ? "busy" : ""}`}>
            <span>Grok · {dualLanes?.grokModel || "grok-4.7"}</span>
            <strong>{dualLanes?.grokBusy ? t(lang, "กำลังทำคู่ขนาน", "Working in parallel") : view.phase === "running" ? t(lang, "รอเลนนี้", "Lane standing by") : t(lang, "พร้อมทำงาน", "Ready")}</strong>
            <p>{dualLanes?.grokAction || t(lang, "สร้างโลก วางโซน แสง VFX พิมพ์เขียว Blender และวิจารณ์การเล่น", "World-building, zones, lighting, VFX, Blender blueprints, and playtest critique")}</p>
          </div>
          <div className={`dual-lane ${dualLanes?.codexBusy ? "busy" : ""}`}>
            <span>Codex · {dualLanes?.codexModel || "gpt-6.3-astra"}</span>
            <strong>{dualLanes?.codexBusy ? t(lang, "กำลังทำคู่ขนาน", "Working in parallel") : view.phase === "running" ? t(lang, "รอเลนนี้", "Lane standing by") : t(lang, "พร้อมทำงาน", "Ready")}</strong>
            <p>{dualLanes?.codexAction || t(lang, "เขียน Luau จัดต้นไม้ Instance ตรวจฟิสิกส์ และแก้บั๊ก", "Luau scripts, instance tree, physics checks, and bug patches")}</p>
          </div>
        </div>
      </article>

      <article className={`build-live-card ${view.phase}`}>
        <div className="build-live-top">
          <span className={`live-pulse ${view.phase === "running" ? "" : "idle"}`}>
            {view.phase === "running" ? "LIVE" : view.headline}
          </span>
          <em className="astra-badge">{view.copilot}</em>
        </div>
        <p className="build-live-kicker">{t(lang, "AI ที่กำลังทำงานอยู่ตอนนี้", "Active specialist right now")}</p>
        <strong>{view.activeAgentName}</strong>
        <p className="build-live-kicker">{t(lang, "กำลังทำอะไรอยู่", "Current action")}</p>
        <p className="build-live-action">{view.action}</p>
      </article>

      {running ? (
        <button className="stop-build" type="button" onClick={onStop}>
          {t(lang, "🛑 หยุดการสร้าง (Stop Build)", "🛑 Stop Build")}
        </button>
      ) : null}

      <dl className="build-time-grid">
        <div>
          <dt>{t(lang, "เวลาที่ใช้ไปแล้ว", "Elapsed")}</dt>
          <dd>{view.elapsedLabel}</dd>
        </div>
        <div>
          <dt>{t(lang, "เวลาที่คาดว่าจะเหลือ", "ETA")}</dt>
          <dd>{view.phase === "done" ? t(lang, "เสร็จแล้ว", "Done") : view.etaLabel}</dd>
        </div>
        <div>
          <dt>{t(lang, "เวลาสร้างรวมโดยประมาณ", "Est. total")}</dt>
          <dd>{view.estimateTotalLabel}</dd>
        </div>
        <div>
          <dt>{t(lang, "เวลารวมทั้งหมดเมื่อสร้างเสร็จ", "Total build time")}</dt>
          <dd>{view.totalLabel}</dd>
        </div>
      </dl>
    </section>
  );
}
