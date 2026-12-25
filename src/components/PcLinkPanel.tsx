"use client";

import { useEffect, useState } from "react";
import { t } from "@/lib/catalog";
import { downloadPcLinkBat } from "@/lib/pcLinkCompanion";
import { fetchPcLinkStatus, pairPcLink, runPcLinkCommand, type PcSessionView } from "@/lib/pcLinkClient";
import type { Lang } from "@/lib/types";

const EMPTY: PcSessionView = {
  pairCode: "",
  deviceToken: "",
  online: false,
  pcName: "",
  lastSeen: 0,
  runningApps: [],
  installedApps: [],
  results: [],
  telemetry: null,
};

export default function PcLinkPanel({ lang, compact = false }: { lang: Lang; compact?: boolean }) {
  const [session, setSession] = useState<PcSessionView>(EMPTY);
  const [pairInput, setPairInput] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    let alive = true;
    async function refresh() {
      try {
        const next = await fetchPcLinkStatus();
        if (alive) setSession(next);
      } catch {
        if (alive) setNote(t(lang, "เชื่อมสถานะคอมไม่สำเร็จ", "Could not read PC Link status."));
      }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 2000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [lang]);

  async function syncPairCode() {
    setBusy(true);
    try {
      const next = await pairPcLink(pairInput);
      setSession(next);
      setNote(t(lang, "ซิงก์รหัสจับคู่แล้ว", "Pairing code synced."));
    } catch {
      setNote(t(lang, "รหัสจับคู่ไม่ถูกต้อง", "That pairing code did not match."));
    } finally {
      setBusy(false);
    }
  }

  async function downloadBat() {
    setBusy(true);
    try {
      const next = session.deviceToken ? session : await pairPcLink();
      setSession(next);
      downloadPcLinkBat(window.location.origin, next.deviceToken);
      setNote(t(lang, "ดาวน์โหลด NOVA-PC-Link.bat แล้ว", "Downloaded NOVA-PC-Link.bat."));
    } catch {
      setNote(t(lang, "ดาวน์โหลดตัวเชื่อมคอมไม่สำเร็จ", "Could not download the PC Link file."));
    } finally {
      setBusy(false);
    }
  }

  async function closeApp(name: string) {
    setBusy(true);
    try {
      const result = await runPcLinkCommand({ action: "close_app", appName: name });
      setNote(result.message);
      setSession(await fetchPcLinkStatus());
    } catch {
      setNote(t(lang, "ปิดแอปไม่สำเร็จ", "Could not close that app."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={`pc-link-card ${compact ? "compact" : ""}`} aria-label={t(lang, "เชื่อมต่อทั้งคอม", "NOVA PC Link")}>
      <div className="pc-link-head">
        <div>
          <p className="nova-kicker">{t(lang, "NOVA PC Link", "NOVA PC Link")}</p>
          <h3>{t(lang, "เชื่อมต่อทั้งคอม (NOVA PC Link)", "Connect the whole PC (NOVA PC Link)")}</h3>
          <p>
            {session.online
              ? t(lang, `เชื่อมต่อคอมแล้ว (PC Online)${session.pcName ? ` · ${session.pcName}` : ""}`, `PC Online${session.pcName ? ` · ${session.pcName}` : ""}`)
              : t(lang, "ยังไม่เชื่อมคอม (Offline)", "PC Offline")}
          </p>
        </div>
        <span className={`status-pill ${session.online ? "on" : ""}`}>
          <i />
          {session.online ? t(lang, "PC Online", "PC Online") : t(lang, "Offline", "Offline")}
        </span>
      </div>

      <p className="pc-link-code">
        {t(lang, "รหัสจับคู่", "Pairing code")}: <strong>{session.pairCode || "—"}</strong>
      </p>

      <div className="pc-link-actions">
        <button
          type="button"
          className="primary-export"
          disabled={busy}
          onClick={() => void downloadBat()}
        >
          {t(lang, "ดาวน์โหลดตัวเชื่อมคอม (NOVA-PC-Link.bat)", "Download PC Link (NOVA-PC-Link.bat)")}
        </button>
      </div>

      <p className="muted">
        {t(lang, "เชื่อมมือถือ (เปิดบนโทรศัพท์)", "Open on your phone")}
        {origin ? ` · ${origin}` : ""}
        {session.pairCode ? ` · ${session.pairCode}` : ""}
      </p>

      <div className="pc-link-sync">
        <label>
          {t(lang, "เชื่อมมือถือ (เปิดบนโทรศัพท์)", "Phone sync")}
          <input
            value={pairInput}
            onChange={(e) => setPairInput(e.target.value.toUpperCase())}
            placeholder="NOVA-XXXXXXXXXX"
            maxLength={16}
          />
        </label>
        <button type="button" className="pill" disabled={busy || pairInput.replace(/[\s-]+/g, "").length < 14} onClick={() => void syncPairCode()}>
          {t(lang, "ใช้รหัสนี้", "Use this code")}
        </button>
      </div>

      {!compact ? (
        <div className="pc-link-running">
          <h4>{t(lang, "แอปที่กำลังเปิดอยู่บนคอม (Running Apps)", "Running apps on the PC")}</h4>
          {session.online && session.runningApps.length ? (
            <ul>
              {session.runningApps.map((app) => (
                <li key={`${app.processName}-${app.title}`}>
                  <span>{app.title || app.name}</span>
                  <button type="button" className="pill" disabled={busy} onClick={() => void closeApp(app.processName || app.name)}>
                    {t(lang, "ปิดแอป", "Close app")}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">
              {session.online
                ? t(lang, "ยังไม่เห็นแอปหน้าต่างบนคอม", "No windowed apps are open on the PC.")
                : t(lang, "เปิด NOVA-PC-Link.bat บนคอมเพื่อดูแอปที่กำลังเปิด", "Run NOVA-PC-Link.bat on the PC to see running apps.")}
            </p>
          )}
        </div>
      ) : null}

      {note ? <p className="apps-status" role="status">{note}</p> : null}
    </section>
  );
}
