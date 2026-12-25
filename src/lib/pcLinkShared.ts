export const PC_LINK_ACTIONS = ["open_app", "close_app", "open_url", "list_running_apps", "set_volume", "lock_screen"] as const;

export type PcLinkAction = (typeof PC_LINK_ACTIONS)[number];

export type PcRunningApp = {
  name: string;
  processName: string;
  title: string;
};

export type PcInstalledApp = {
  name: string;
  path: string;
};

export type PcCommand = {
  id: string;
  action: PcLinkAction;
  appName?: string;
  processName?: string;
  url?: string;
  level?: number;
  mute?: boolean;
  createdAt: number;
};

export type PcResult = {
  commandId: string;
  ok: boolean;
  message: string;
  runningApps: PcRunningApp[];
  at: number;
};

export type PcTelemetry = {
  cpuPct: number | null;
  gpuPct: number | null;
  gpuTempC: number | null;
  gpuVramUsedMb: number | null;
  gpuVramTotalMb: number | null;
  gpuName: string;
  ramUsedGb: number | null;
  ramTotalGb: number | null;
  ramPct: number | null;
  diskUsedPct: number | null;
  diskFreeGb: number | null;
  netDownMbps: number | null;
  netUpMbps: number | null;
  pingMs: number | null;
  uptimeSec: number | null;
  batteryPct: number | null;
  batteryCharging: boolean | null;
};

export type PcSessionView = {
  paired?: boolean;
  pairCode: string;
  deviceToken: string;
  online: boolean;
  pcName: string;
  lastSeen: number;
  runningApps: PcRunningApp[];
  installedApps: PcInstalledApp[];
  results: PcResult[];
  telemetry: PcTelemetry | null;
};
