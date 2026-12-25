"use client";

import { useEffect, useMemo, useState } from "react";
import { t } from "@/lib/catalog";
import { fetchOwnerStatus } from "@/lib/ownerAuthClient";
import { fetchPcLinkStatus } from "@/lib/pcLinkClient";
import OwnerPasscodeCard from "./OwnerPasscodeCard";
import type { PcSessionView } from "@/lib/pcLinkShared";
import {
  bangkokStamp,
  buildActivityRows,
  buildPcRows,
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

type SheetId = "roster" | "activity" | "pc";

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
}) {
  const [sheet, setSheet] = useState<SheetId>("roster");
  const [query, setQuery] = useState("");
  const [division, setDivision] = useState("all");
  const [sortKey, setSortKey] = useState("");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [session, setSession] = useState<PcSessionView | null>(null);
  const [ownerReady, setOwnerReady] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(0);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    async function refresh() {
      try {
        const owner = await fetchOwnerStatus();
        if (!alive) return;
        setOwnerReady(owner.authenticated);
        if (!owner.authenticated) {
          setSession(null);
          return;
        }
        const next = await fetchPcLinkStatus();
        if (!alive) return;
        setSession(next);
      } catch {
        if (!alive) return;
        setSession(null);
      } finally {
        if (alive) setUpdatedAt(Date.now());
      }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 2000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    setUpdatedAt(Date.now());
  }, [statuses, outputs, audit, timeline, ops, novaBusy, researchBusy]);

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
        pcOnline: Boolean(session?.online),
        lastForgeAt: timeline[0]?.at,
        lastNovaAt,
        lastResearchAt,
        lastPcAt: session?.lastSeen || undefined,
      }),
    [lang, statuses, outputs, evolution, audit, quotaAgent, novaBusy, researchBusy, session, timeline, lastNovaAt, lastResearchAt],
  );
  const activity = useMemo(() => buildActivityRows({ timeline, audit, ops }), [timeline, audit, ops]);
  const pcRows = useMemo(() => buildPcRows(session), [session]);

  const divisionPills =
    sheet === "roster"
      ? ["all", ...Array.from(new Set(roster.map((row) => row.division)))]
      : sheet === "activity"
        ? ["all", "สร้างเกม", "พูดคุย", "ค้นหาข้อมูล", "เชื่อมคอม", "ควบคุมคุณภาพ"]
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
    const filtered = filterRows(pcRows, query, "all", "hostname");
    return sortKey ? sortRows(filtered, sortKey as keyof (typeof pcRows)[number], sortDir) : filtered;
  }, [sheet, roster, activity, pcRows, query, division, sortKey, sortDir]);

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
          ? ["ชื่อเครื่อง", "สถานะ", "CPU", "GPU", "RAM", "ดิสก์", "เน็ต", "ปิง", "แอปที่เปิดอยู่"]
          : ["Hostname", "Online", "CPU", "GPU", "RAM", "Disk", "Net", "Ping", "Running apps"];

  const keys =
    sheet === "roster"
      ? ["division", "agentId", "role", "copilot", "status", "tasksDone", "errorCount", "lastActive"]
      : sheet === "activity"
        ? ["timestamp", "division", "action", "result"]
        : ["hostname", "online", "cpu", "gpu", "ram", "disk", "net", "ping", "apps"];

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
          <p>{t(lang, "สรุปทุกแผนก ตัวแทน AI กิจกรรม และสถานะคอมพิวเตอร์แบบสด", "Live summary of every division, AI agent, operation, and PC telemetry.")}</p>
        </div>
        <div className="summary-live">
          <span className="live-pulse">LIVE</span>
          <small>
            {t(lang, "อัปเดตล่าสุด", "Last updated")} {updatedAt ? `${bangkokStamp(updatedAt)} UTC+7` : "—"}
          </small>
        </div>
      </header>

      <div className="summary-toolbar">
        <div className="summary-sheets">
          <button type="button" className={`pill ${sheet === "roster" ? "on" : ""}`} onClick={() => { setSheet("roster"); setDivision("all"); setSortKey(""); }}>
            {t(lang, "ชีต 1: สรุปแผนกและตัวแทน AI", "Sheet 1: AI Roster & Health")}
          </button>
          <button type="button" className={`pill ${sheet === "activity" ? "on" : ""}`} onClick={() => { setSheet("activity"); setDivision("all"); setSortKey(""); }}>
            {t(lang, "ชีต 2: ประวัติงานเรียลไทม์", "Sheet 2: Live Activity Log")}
          </button>
          <button type="button" className={`pill ${sheet === "pc" ? "on" : ""}`} onClick={() => { setSheet("pc"); setDivision("all"); setSortKey(""); }}>
            {t(lang, "ชีต 3: สถานะคอมพิวเตอร์", "Sheet 3: Live PC Telemetry")}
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

      {sheet === "pc" && !ownerReady ? (
        <OwnerPasscodeCard lang={lang} onUnlocked={() => setOwnerReady(true)} />
      ) : null}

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
