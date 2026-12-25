import { readJson } from "./readJson";

export type OwnerStatus = {
  configured: boolean;
  authenticated: boolean;
};

export const OWNER_AUTH_EVENT = "aetherforge-owner";

const SAME_ORIGIN = {
  "Content-Type": "application/json",
};

export function notifyOwnerAuth() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(OWNER_AUTH_EVENT));
}

export async function fetchOwnerStatus(): Promise<OwnerStatus> {
  const res = await fetch("/api/auth/owner", { cache: "no-store", credentials: "include" });
  const data = await readJson<OwnerStatus & { error?: string }>(res);
  if (res.status === 503) return { configured: false, authenticated: false };
  if (!res.ok) return { configured: false, authenticated: false };
  return { configured: Boolean(data.configured), authenticated: Boolean(data.authenticated) };
}

export async function submitOwnerPassword(password: string) {
  const res = await fetch("/api/auth/owner", {
    method: "POST",
    credentials: "include",
    headers: SAME_ORIGIN,
    body: JSON.stringify({ password }),
  });
  const data = await readJson<{ configured?: boolean; authenticated?: boolean; error?: string }>(res);
  if (!res.ok || !data.authenticated) throw new Error(data.error || "owner_auth_failed");
  notifyOwnerAuth();
  return { configured: true, authenticated: true };
}

export async function logoutOwner() {
  await fetch("/api/auth/owner", { method: "DELETE", credentials: "include" });
  notifyOwnerAuth();
}
