import type { ArtifactBundle } from "./types";

export type BridgeHealth = {
  ok: boolean;
  studioConnected: boolean;
  lastPluginPollMs: number;
  pending?: boolean;
  lastAck?: SyncAck | null;
};

export type SyncAck = {
  id: string;
  ok: boolean;
  parts: number;
  scripts: number;
  vfx: number;
  error?: string;
  at?: number;
};

export type StudioBundle = {
  id: string;
  mapName: string;
  theme: string;
  ambient: string;
  fog: string;
  parts: ArtifactBundle["map"]["parts"];
  lights: ArtifactBundle["map"]["lights"];
  emitters: ArtifactBundle["map"]["emitters"];
  scripts: ArtifactBundle["scripts"];
  vfxScript: string;
  modelScript: string;
};

const BRIDGE_KEY = "roblox-ai-studio-flow:bridge";

export type BridgePrefs = {
  url: string;
  token: string;
};

export function defaultBridgePrefs(): BridgePrefs {
  return { url: "http://127.0.0.1:4848", token: "" };
}

export function loadBridgePrefs(): BridgePrefs {
  if (typeof window === "undefined") return defaultBridgePrefs();
  try {
    const raw = localStorage.getItem(BRIDGE_KEY);
    if (!raw) return defaultBridgePrefs();
    return { ...defaultBridgePrefs(), ...(JSON.parse(raw) as Partial<BridgePrefs>) };
  } catch {
    return defaultBridgePrefs();
  }
}

export function saveBridgePrefs(prefs: BridgePrefs) {
  localStorage.setItem(BRIDGE_KEY, JSON.stringify(prefs));
}

export function buildStudioBundle(artifacts: ArtifactBundle): StudioBundle {
  return {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    mapName: artifacts.map.name,
    theme: artifacts.theme,
    ambient: artifacts.map.ambient,
    fog: artifacts.map.fog,
    parts: artifacts.map.parts,
    lights: artifacts.map.lights,
    emitters: artifacts.map.emitters,
    scripts: artifacts.scripts,
    vfxScript: artifacts.vfxScript,
    modelScript: artifacts.modelScript,
  };
}

export function normalizeBridgeUrl(url: string) {
  const trimmed = url.trim().replace(/\/$/, "");
  const parsed = new URL(trimmed);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("invalid_bridge_url");
  }
  return parsed.origin;
}

export async function fetchHealth(base: string): Promise<BridgeHealth> {
  const res = await fetch(`${normalizeBridgeUrl(base)}/health`, { cache: "no-store" });
  if (!res.ok) throw new Error(`health_${res.status}`);
  return (await res.json()) as BridgeHealth;
}

export async function pushBundle(base: string, token: string, bundle: StudioBundle) {
  const res = await fetch(`${normalizeBridgeUrl(base)}/push`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Studio-Flow-Token": token,
    },
    body: JSON.stringify(bundle),
  });
  const data = (await res.json()) as { ok?: boolean; error?: string; id?: string };
  if (!res.ok || !data.ok) throw new Error(data.error || `push_${res.status}`);
  return data.id || bundle.id;
}

export async function waitForAck(base: string, token: string, id: string, timeoutMs = 20000): Promise<SyncAck> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await fetch(`${normalizeBridgeUrl(base)}/status?token=${encodeURIComponent(token)}`, {
      headers: { "X-Studio-Flow-Token": token },
      cache: "no-store",
    });
    if (res.ok) {
      const data = (await res.json()) as { lastAck?: SyncAck | null };
      if (data.lastAck && data.lastAck.id === id) return data.lastAck;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("ack_timeout");
}

export async function pushLocalFallback(token: string, bundle: StudioBundle) {
  const res = await fetch("/api/studio-sync", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Studio-Flow-Token": token,
    },
    body: JSON.stringify({ action: "push", bundle }),
  });
  const data = (await res.json()) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) throw new Error(data.error || "local_push_failed");
}

export async function localHealth(): Promise<BridgeHealth | null> {
  try {
    const res = await fetch("/api/studio-sync?bridge=1", { cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as BridgeHealth;
    return data.ok ? data : null;
  } catch {
    return null;
  }
}

export function isLocalApp() {
  if (typeof window === "undefined") return false;
  return window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
}
