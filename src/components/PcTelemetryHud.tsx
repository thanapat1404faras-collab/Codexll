"use client";

import { useEffect, useState } from "react";
import { t } from "@/lib/catalog";
import { formatMetric, measureAppPing, readDeviceSnapshot, type DeviceSnapshot } from "@/lib/deviceStatus";
import type { Lang } from "@/lib/types";

const EMPTY: DeviceSnapshot = {
  online: true,
  cpuThreads: null,
  ramGb: null,
  downlinkMbps: null,
  rttMs: null,
  connectionType: "",
  pingMs: null,
};

export default function PcTelemetryHud({ lang }: { lang: Lang; onOpenSetup?: () => void }) {
  const [device, setDevice] = useState<DeviceSnapshot>(EMPTY);

  useEffect(() => {
    let alive = true;
    async function refresh() {
      const next = readDeviceSnapshot();
      const pingMs = next.online ? await measureAppPing() : null;
      if (alive) setDevice({ ...next, pingMs });
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 4000);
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

  return (
    <div className="pc-hud" role="status" aria-label={t(lang, "สถานะเครื่องและเครือข่าย", "Device and network status")}>
      <HudChip
        label="Net"
        value={device.online ? t(lang, "ออนไลน์", "Online") : t(lang, "ออฟไลน์", "Offline")}
      />
      <HudChip label="CPU" value={device.cpuThreads != null ? `${device.cpuThreads} thr` : "—"} />
      <HudChip label="RAM" value={device.ramGb != null ? `~${device.ramGb}G` : "—"} />
      <HudChip
        label="Link"
        value={`${device.connectionType || "—"} · ↓${formatMetric(device.downlinkMbps, "")}${
          device.rttMs != null ? ` · ${device.rttMs}ms` : ""
        }`}
      />
      <HudChip label="Ping" value={formatMetric(device.pingMs, "ms")} />
    </div>
  );
}

function HudChip({ label, value }: { label: string; value: string }) {
  return (
    <span className="pc-hud-chip" title={`${label} ${value}`}>
      <b>{label}</b>
      <em>{value}</em>
    </span>
  );
}
