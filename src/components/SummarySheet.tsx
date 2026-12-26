"use client";

import { useEffect, useMemo, useState } from "react";
import { deriveBuildTracker, type BuildClock } from "@/lib/buildTracker";
import type { DualLaneLive } from "@/lib/dualEngine";
import type { AiStatusPayload } from "@/lib/aiStatusShared";
import AiStatusStrip from "./AiStatusStrip";
import { t } from "@/lib/catalog";
import { measureAppPing, readDeviceSnapshot, type DeviceSnapshot } from "@/lib/deviceStatus";
import {
  bangkokStamp,
  buildActivityRows,
  buildDeviceRows,
  buildRosterRows,
  filterRows,
  sortRows,
  toCsv,
  toTsv,
  type OpsEvent,
} from "@/lib/summarySheet";
import type { AgentEvolutionState } from "@/lib/evolution";
import type { AgentId, Lang, NodeStatus, TimelineEvent } from "@/lib/types";
import type { ZeroErrorEntry } from "@/lib/zeroError";

type SheetId = "roster" | "activity" | "device";

export default function SummarySheet({
  lang,
  statuses,
  outputs,
  evolution,
  audit,
  timeline,
  ops,
  quotaAgent,
  novaBusy,
  researchBusy,
  lastNovaAt,
  lastResearchAt,
  buildClock,
  buildRunning,
  buildPaused,
  buildEnabled,
  hasArtifacts,
  dualLanes,
  aiStatus,
  aiStatusBusy,
  onRefreshAiStatus,
}: {
  lang: Lang;
  statuses: Record<AgentId, NodeStatus>;
  outputs: Partial<Record<AgentId, unknown>>;
  evolution: AgentEvolutionState;
  audit: ZeroErrorEntry[];
  timeline: TimelineEvent[];
  ops: OpsEvent[];
  quotaAgent?: AgentId | null;
  novaBusy?: boolean;
  researchBusy?: boolean;
  lastNovaAt?: number;
  lastResearchAt?: number;
  buildClock: BuildClock;
  buildRunning?: boolean;
  buildPaused?: boolean;
  buildEnabled: Record<AgentId, boolean>;
  hasArtifacts?: boolean;
  dualLanes?: DualLaneLive;
  aiStatus?: AiStatusPayload | null;
  aiStatusBusy?: boolean;
  onRefreshAiStatus?: () => void;
}) {
  const [sheet, setSheet] = useState<SheetId>("roster");
  const [query, setQuery] = useState("");
  const [division, setDivision] = useState("all");
  const [sortKey, setSortKey] = useState("");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [device, setDevice] = useState<DeviceSnapshot | null>(null);
  const [updatedAt, setUpdatedAt] = useState(0);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    async function refresh() {
      const next = readDeviceSnapshot();
      const pingMs = next.online ? await measureAppPing() : null;
      if (!alive) return;
      setDevice({ ...next, pingMs });
      setUpdatedAt(Date.now());
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 2000);
    const onNet = () => void refresh();
    window.addEventListener("online", onNet);
    window.addEventListener("offline", onNet);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener("online", onNet);
      window.removeEventListener("offline", onNet);
    };
  }, []);

  useEffect(() => {
    setUpdatedAt(Date.now());
  }, [statuses, outputs, audit, timeline, ops, novaBusy, researchBusy, buildClock, buildRunning]);

  useEffect(() => {
    if (!buildRunning || buildPaused) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [buildRunning, buildPaused]);

  const buildView = deriveBuildTracker({
    lang,
    statuses,
    enabled: buildEnabled,
    running: Boolean(buildRunning),
    paused: Boolean(buildPaused),
    clock: buildClock,
    hasArtifacts: Boolean(hasArtifacts),
    now,
  });

  const roster = useMemo(
    () =>
      buildRosterRows({
        lang,
        statuses,
        outputs,
        evolution,
        audit,
        quotaAgent,
        novaBusy,
        researchBusy,
        deviceOnline: Boolean(device?.online),
        lastForgeAt: timeline[0]?.at,
        lastNovaAt,
        lastResearchAt,
        lastDeviceAt: updatedAt || undefined,
      }),
    [lang, statuses, outputs, evolution, audit, quotaAgent, novaBusy, researchBusy, device, timeline, lastNovaAt, lastResearchAt, updatedAt],
  );
  const activity = useMemo(() => buildActivityRows({ timeline, audit, ops }), [timeline, audit, ops]);
  const deviceRows = useMemo(() => buildDeviceRows(device, lang), [device, lang]);

  const divisionPills =
    sheet === "roster"
      ? ["all", ...Array.from(new Set(roster.map((row) => row.division)))]
      : sheet === "activity"
        ? ["all", "สร้างเกม", "พูดคุย", "ค้นหาข้อมูล", "แอปในเครื่อง", "ควบคุมคุณภาพ"]
        : ["all"];

  const visible = useMemo(() => {
    if (sheet === "roster") {
      const filtered = filterRows(roster, query, division, "division");
      return sortKey ? sortRows(filtered, sortKey as keyof (typeof roster)[number], sortDir) : filtered;
    }
    if (sheet === "activity") {
      const filtered = filterRows(activity, query, division, "division");
      return sortKey ? sortRows(filtered, sortKey as keyof (typeof activity)[number], sortDir) : filtered;
    }
    const filtered = filterRows(deviceRows, query, "all", "item");
    return sortKey ? sortRows(filtered, sortKey as keyof (typeof deviceRows)[number], sortDir) : filtered;
  }, [sheet, roster, activity, deviceRows, query, division, sortKey, sortDir]);

  const headers =
    sheet === "roster"
      ? lang === "th"
        ? ["แผนก", "รหัสตัวแทน", "บทบาท", "ผู้ร่วมงาน", "สถานะ", "งานที่เสร็จ", "จำนวนข้อผิดพลาด", "ใช้งานล่าสุด"]
        : ["Division", "Agent ID", "Role", "Co-Pilot", "Status", "Tasks Done", "Error Count", "Last Active"]
      : sheet === "activity"
        ? lang === "th"
          ? ["เวลา", "แผนก", "งาน", "ผล"]
          : ["Timestamp", "Division", "Action", "Result"]
        : lang === "th"
          ? ["รายการ", "สถานะ", "ค่า"]
          : ["Item", "Status", "Value"];

  const keys =
    sheet === "roster"
      ? ["division", "agentId", "role", "copilot", "status", "tasksDone", "errorCount", "lastActive"]
      : sheet === "activity"
        ? ["timestamp", "division", "action", "result"]
        : ["item", "status", "value"];

  const tableRows = visible.map((row) => keys.map((key) => String((row as Record<string, string | number>)[key] ?? "")));

  function toggleSort(key: string) {
    if (sortKey === key) setSortDir((dir) => (dir === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir("asc");
    }
  }

  function downloadCsv() {
    const blob = new Blob([toCsv(headers, tableRows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `aetherforge-${sheet}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function copySheet() {
    await navigator.clipboard.writeText(toTsv(headers, tableRows));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }

  return (
    <section className="summary-sheet" aria-label={t(lang, "ชีตสรุปเรียลไทม์", "Real-Time Summary Sheet")}>
      <header className="summary-head">
        <div>
          <p className="nova-kicker">{t(lang, "REAL-TIME MASTER SHEET", "REAL-TIME MASTER SHEET")}</p>
          <h2>{t(lang, "ชีตสรุปเรียลไทม์", "Real-Time Summary Sheet")}</h2>
          <p>{t(lang, "สรุปทุกแผนก ตัวแทน AI กิจกรรม และสถานะเครื่องกับเครือข่ายแบบสด", "Live summary of every division, AI agent, operation, and device network status.")}</p>
        </div>
        <div className="summary-live">
          <span className="live-pulse">LIVE</span>
          <small>
            {t(lang, "อัปเดตล่าสุด", "Last updated")} {updatedAt ? `${bangkokStamp(updatedAt)} UTC+7` : "—"}
          </small>
        </div>
      </header>

      <AiStatusStrip
        lang={lang}
        status={aiStatus ?? null}
        busy={aiStatusBusy}
        onRefresh={() => onRefreshAiStatus?.()}
      />

      <aside className="sheet-build-sync" aria-live="polite">
        <b>{t(lang, "สถานะแผนกสร้างเกม", "Game Forge status")}</b>
        <span>{buildView.stepLabel} · {buildView.percent}%</span>
        <span>{buildView.stages.find((stage) => stage.status === "active" || stage.status === "stopped")?.title || buildView.headline}</span>
        <span>{buildView.activeAgentName}</span>
        <span>{buildView.action}</span>
        <span>
          {t(lang, "โหมดประสิทธิภาพสูงสุด", "Max-Performance")} · Grok: {dualLanes?.grokAction || "—"} · Codex (gpt-6.3-astra): {dualLanes?.codexAction || "—"}
        </span>
        <span>
          {t(lang, "ใช้ไปแล้ว", "Elapsed")} {buildView.elapsedLabel}
          {buildView.phase === "done"
            ? ` · ${t(lang, "เวลารวม", "Total")} ${buildView.totalLabel}`
            : buildView.phase === "stopped"
              ? ` · ${t(lang, "หยุดการสร้างแล้ว", "Stopped")}`
              : ` · ${buildView.etaLabel}`}
        </span>
      </aside>

      <div className="summary-toolbar">
        <div className="summary-sheets">
          <button type="button" className={`pill ${sheet === "roster" ? "on" : ""}`} onClick={() => { setSheet("roster"); setDivision("all"); setSortKey(""); }}>
            {t(lang, "ชีต 1: สรุปแผนกและตัวแทน AI", "Sheet 1: AI Roster & Health")}
          </button>
          <button type="button" className={`pill ${sheet === "activity" ? "on" : ""}`} onClick={() => { setSheet("activity"); setDivision("all"); setSortKey(""); }}>
            {t(lang, "ชีต 2: ประวัติงานเรียลไทม์", "Sheet 2: Live Activity Log")}
          </button>
          <button type="button" className={`pill ${sheet === "device" ? "on" : ""}`} onClick={() => { setSheet("device"); setDivision("all"); setSortKey(""); }}>
            {t(lang, "ชีต 3: สถานะเครื่อง เครือข่าย และแอปในเครื่อง", "Sheet 3: Live Device/Network & Local Apps Status")}
          </button>
        </div>
        <div className="summary-actions">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t(lang, "ค้นหาในตาราง", "Search sheet")}
          />
          <button type="button" className="primary-export" onClick={downloadCsv}>
            {t(lang, "ส่งออก CSV", "Export CSV")}
          </button>
          <button type="button" className="secondary-export" onClick={() => void copySheet()}>
            {copied ? t(lang, "คัดลอกแล้ว", "Copied") : t(lang, "คัดลอกตาราง", "Copy Sheet")}
          </button>
        </div>
      </div>

      <div className="summary-filters">
        {divisionPills.map((pill) => (
          <button key={pill} type="button" className={`pill ${division === pill ? "on" : ""}`} onClick={() => setDivision(pill)}>
            {pill === "all" ? t(lang, "ทุกแผนก", "All divisions") : pill}
          </button>
        ))}
      </div>

      <div className="sheet-scroll">
        <table className="sheet-grid">
          <thead>
            <tr>
              {headers.map((header, index) => (
                <th key={header}>
                  <button type="button" onClick={() => toggleSort(keys[index] || header)}>
                    {header}
                    {sortKey === keys[index] ? (sortDir === "asc" ? " ↑" : " ↓") : ""}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {tableRows.length ? (
              tableRows.map((row, rowIndex) => (
                <tr key={`${sheet}-${rowIndex}`}>
                  {row.map((cell, cellIndex) => (
                    <td key={`${rowIndex}-${cellIndex}`}>{cell}</td>
                  ))}
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={headers.length}>{t(lang, "ยังไม่มีแถวที่ตรงกับตัวกรอง", "No rows match this filter.")}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
