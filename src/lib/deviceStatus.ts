export type DeviceSnapshot = {
  online: boolean;
  cpuThreads: number | null;
  ramGb: number | null;
  downlinkMbps: number | null;
  rttMs: number | null;
  connectionType: string;
  pingMs: number | null;
};

type NetworkInfo = {
  downlink?: number;
  rtt?: number;
  effectiveType?: string;
  type?: string;
};

export function readDeviceSnapshot(): DeviceSnapshot {
  const nav = navigator as Navigator & { connection?: NetworkInfo; deviceMemory?: number };
  const connection = nav.connection;
  return {
    online: navigator.onLine,
    cpuThreads: Number.isFinite(navigator.hardwareConcurrency) ? navigator.hardwareConcurrency : null,
    ramGb: typeof nav.deviceMemory === "number" && Number.isFinite(nav.deviceMemory) ? nav.deviceMemory : null,
    downlinkMbps: typeof connection?.downlink === "number" ? connection.downlink : null,
    rttMs: typeof connection?.rtt === "number" ? connection.rtt : null,
    connectionType: String(connection?.type || connection?.effectiveType || "").trim(),
    pingMs: null,
  };
}

export async function measureAppPing(): Promise<number | null> {
  const started = performance.now();
  try {
    const response = await fetch("/api/health", { cache: "no-store" });
    if (!response.ok) return null;
    return Math.max(0, Math.round(performance.now() - started));
  } catch {
    return null;
  }
}

export function formatMetric(value: number | null, suffix = "") {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value}${suffix}`;
}
