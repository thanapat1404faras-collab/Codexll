"use client";

import { useEffect, useState } from "react";
import { t } from "@/lib/catalog";
import { fetchPcLinkStatus } from "@/lib/pcLinkClient";
import type { PcTelemetry } from "@/lib/pcLinkShared";
import type { Lang } from "@/lib/types";

type BrowserNet = {
  online: boolean;
  downlink: number | null;
  rtt: number | null;
};

function readBrowserNet(): BrowserNet {
  const nav = navigator as Navigator & {
    connection?: { downlink?: number; rtt?: number };
  };
  const downlink = typeof nav.connection?.downlink === "number" ? nav.connection.downlink : null;
  const rtt = typeof nav.connection?.rtt === "number" ? nav.connection.rtt : null;
  return { online: navigator.onLine, downlink, rtt };
}

function tone(pct: number | null) {
  if (pct == null) return "";
  if (pct >= 85) return "hot";
  if (pct >= 60) return "warm";
  return "ok";
}

function fmt(value: number | null, digits = 0) {
  if (value == null) return "—";
  return value.toFixed(digits);
}

function uptimeLabel(sec: number | null) {
  if (sec == null) return "";
  const hours = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  if (hours >= 24) return `${Math.floor(hours / 24)}d ${hours % 24}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

export default function PcTelemetryHud({
  lang,
  onOpenSetup,
}: {
  lang: Lang;
  onOpenSetup: () => void;
}) {
  const [online, setOnline] = useState(false);
  const [telemetry, setTelemetry] = useState<PcTelemetry | null>(null);
  const [browserNet, setBrowserNet] = useState<BrowserNet>({ online: true, downlink: null, rtt: null });

  useEffect(() => {
    let alive = true;
    function syncBrowser() {
      if (alive) setBrowserNet(readBrowserNet());
    }
    async function refresh() {
      syncBrowser();
      try {
        const status = await fetchPcLinkStatus();
        if (!alive) return;
        setOnline(Boolean(status.online));
        setTelemetry(status.online ? status.telemetry : null);
      } catch {
        if (!alive) return;
        setOnline(false);
        setTelemetry(null);
      }
    }
    syncBrowser();
    void refresh();
    const timer = window.setInterval(() => void refresh(), 2000);
    window.addEventListener("online", syncBrowser);
    window.addEventListener("offline", syncBrowser);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener("online", syncBrowser);
      window.removeEventListener("offline", syncBrowser);
    };
  }, []);

  if (online) {
    const live = telemetry;
    const gpuBits = [
      live?.gpuPct != null ? `${fmt(live.gpuPct)}%` : live?.gpuName || "—",
      live?.gpuTempC != null ? `${fmt(live.gpuTempC)}°` : "",
      live?.gpuVramUsedMb != null && live?.gpuVramTotalMb != null
        ? `${fmt(live.gpuVramUsedMb / 1024, 1)}/${fmt(live.gpuVramTotalMb / 1024, 1)}G`
        : "",
    ].filter(Boolean);
    return (
      <div className="pc-hud" role="status" aria-label={t(lang, "สถานะเครื่องคอม", "PC telemetry")}>
        <HudChip label="CPU" value={`${fmt(live?.cpuPct ?? null)}%`} pct={live?.cpuPct ?? null} />
        <HudChip label="GPU" value={gpuBits.join(" · ") || "—"} pct={live?.gpuPct ?? null} title={live?.gpuName} />
        <HudChip
          label="RAM"
          value={
            live?.ramUsedGb != null && live?.ramTotalGb != null
              ? `${fmt(live.ramUsedGb, 1)}/${fmt(live.ramTotalGb, 1)}G`
              : `${fmt(live?.ramPct ?? null)}%`
          }
          pct={live?.ramPct ?? null}
        />
        <HudChip
          label="Disk"
          value={
            live?.diskFreeGb != null
              ? `${fmt(live.diskUsedPct ?? null)}% · ${fmt(live.diskFreeGb, 0)}G`
              : `${fmt(live?.diskUsedPct ?? null)}%`
          }
          pct={live?.diskUsedPct ?? null}
        />
        <HudChip
          label="Net"
          value={`↓${fmt(live?.netDownMbps ?? null, 1)} ↑${fmt(live?.netUpMbps ?? null, 1)} · ${fmt(live?.pingMs ?? null)}ms`}
          pct={null}
        />
        {live?.uptimeSec != null ? <span className="pc-hud-meta">{uptimeLabel(live.uptimeSec)}</span> : null}
        {live?.batteryPct != null ? (
          <span className="pc-hud-meta">
            {fmt(live.batteryPct)}%{live.batteryCharging ? "+" : ""}
          </span>
        ) : null}
      </div>
    );
  }

  return (
    <div className="pc-hud" role="status" aria-label={t(lang, "สถานะเครือข่าย", "Network status")}>
      <HudChip
        label="Net"
        value={`${browserNet.online ? t(lang, "ออนไลน์", "Online") : t(lang, "ออฟไลน์", "Offline")}${
          browserNet.downlink != null ? ` · ↓${fmt(browserNet.downlink, 1)}` : ""
        }${browserNet.rtt != null ? ` · ${fmt(browserNet.rtt)}ms` : ""}`}
        pct={null}
      />
      <button type="button" className="pc-hud-offline" onClick={onOpenSetup}>
        {t(lang, "PC Offline", "PC Offline")}
      </button>
    </div>
  );
}

function HudChip({
  label,
  value,
  pct,
  title,
}: {
  label: string;
  value: string;
  pct: number | null;
  title?: string;
}) {
  return (
    <span className={`pc-hud-chip ${tone(pct)}`} title={title || `${label} ${value}`}>
      <i style={pct == null ? undefined : { width: `${Math.max(6, Math.min(100, pct))}%` }} />
      <b>{label}</b>
      <em>{value}</em>
    </span>
  );
}
