"use client";

import { useEffect, useState } from "react";
import { t } from "@/lib/catalog";
import { downloadPcLinkBat } from "@/lib/pcLinkCompanion";
import { fetchOwnerStatus } from "@/lib/ownerAuthClient";
import { fetchPcLinkStatus, pairPcLink, runPcLinkCommand, type PcSessionView } from "@/lib/pcLinkClient";
import type { Lang } from "@/lib/types";
import OwnerPasscodeCard from "./OwnerPasscodeCard";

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
  const [unlocked, setUnlocked] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    async function refresh() {
      try {
        const owner = await fetchOwnerStatus();
        if (!alive) return;
        setUnlocked(owner.authenticated);
        if (!owner.authenticated) {
          setSession(EMPTY);
          return;
        }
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

  async function downloadBat() {
    setBusy(true);
    try {
      const next = await pairPcLink({ issueToken: true });
      if (!next.deviceToken) throw new Error("missing_token");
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

  if (!unlocked) {
    return <OwnerPasscodeCard lang={lang} onUnlocked={() => setUnlocked(true)} />;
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
        {t(lang, "เปิดหน้านี้บนมือถือ แล้วกรอกรหัสผ่านเจ้าของเพื่อควบคุมคอมเครื่องเดียวกัน", "Open this page on your phone and enter the owner passcode to control the same PC.")}
      </p>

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
