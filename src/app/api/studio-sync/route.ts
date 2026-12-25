import { timingSafeEqual } from "node:crypto";
import { NextRequest } from "next/server";
import { allowRequest, readJsonLimited } from "@/lib/netGuard";
import { privateJson, requireViewer } from "@/lib/requireViewer";

export const runtime = "nodejs";

type Bundle = {
  id?: string;
  mapName?: string;
  parts?: unknown[];
  scripts?: unknown[];
};

type Ack = {
  id: string;
  ok: boolean;
  parts: number;
  scripts: number;
  vfx: number;
  error?: string;
  at: number;
};

let pending: { token: string; bundle: Bundle } | null = null;
let lastAck: Ack | null = null;
let lastAckToken = "";
let boundToken = "";
let lastPluginPoll = 0;

export async function GET(req: NextRequest) {
  const denied = await requireViewer(req);
  if (denied) return denied;

  if (!allowRequest("studio-sync", 120)) {
    return privateJson({ ok: false, error: "rate_limited" }, 429);
  }

  const url = new URL(req.url);
  if (url.searchParams.get("bridge") === "1") {
    try {
      const probe = await fetch("http://127.0.0.1:4848/health", { cache: "no-store" });
      if (!probe.ok) {
        return privateJson({ ok: false, studioConnected: false, lastPluginPollMs: -1 });
      }
      const data = (await probe.json()) as {
        ok?: boolean;
        studioConnected?: boolean;
        lastPluginPollMs?: number;
        pending?: boolean;
        lastAck?: unknown;
      };
      return privateJson({
        ok: Boolean(data.ok),
        studioConnected: Boolean(data.studioConnected),
        lastPluginPollMs: Number(data.lastPluginPollMs ?? -1),
        pending: Boolean(data.pending),
        lastAck: data.lastAck ?? null,
      });
    } catch {
      return privateJson({ ok: false, studioConnected: false, lastPluginPollMs: -1 });
    }
  }
  if (url.searchParams.get("poll") === "1") {
    const token = presentedToken(req, url);
    if (!tokenAccepted(token)) return privateJson({ ok: false, error: "bad_token" }, 401);
    lastPluginPoll = Date.now();
    if (!pending || !sameToken(pending.token, token)) return privateJson({ ok: true, bundle: null });
    const bundle = pending.bundle;
    pending = null;
    return privateJson({ ok: true, bundle });
  }

  return privateJson({
    ok: true,
    studioConnected: Date.now() - lastPluginPoll < 8000,
    lastPluginPollMs: lastPluginPoll ? Date.now() - lastPluginPoll : -1,
    pending: Boolean(pending),
    lastAck,
  });
}

export async function POST(req: NextRequest) {
  const denied = await requireViewer(req);
  if (denied) return denied;

  if (!allowRequest("studio-sync", 120)) {
    return privateJson({ ok: false, error: "rate_limited" }, 429);
  }

  let body: { action?: string; bundle?: Bundle; ack?: Partial<Ack> };
  try {
    body = await readJsonLimited<typeof body>(req, 1_500_000);
  } catch (err) {
    const tooLarge = err instanceof Error && err.message === "payload_too_large";
    return privateJson({ ok: false, error: tooLarge ? "payload_too_large" : "invalid_json" }, tooLarge ? 413 : 400);
  }

  const url = new URL(req.url);
  const token = presentedToken(req, url);
  if (!tokenAccepted(token)) {
    return privateJson({ ok: false, error: "bad_token" }, 401);
  }

  if (body.action === "push") {
    const bundle = body.bundle;
    if (!bundle?.mapName || !Array.isArray(bundle.parts) || bundle.parts.length > 400) {
      return privateJson({ ok: false, error: "invalid_bundle" }, 400);
    }
    if (Array.isArray(bundle.scripts) && bundle.scripts.length > 80) {
      return privateJson({ ok: false, error: "invalid_bundle" }, 400);
    }
    boundToken = token;
    pending = { token, bundle: { ...bundle, id: bundle.id || `${Date.now()}` } };
    lastAck = null;
    lastAckToken = token;
    return privateJson({ ok: true, id: pending.bundle.id });
  }

  if (body.action === "ack") {
    if (!lastAckToken || !sameToken(token, lastAckToken)) {
      return privateJson({ ok: false, error: "bad_token" }, 401);
    }
    lastAck = {
      id: String(body.ack?.id || ""),
      ok: Boolean(body.ack?.ok),
      parts: Number(body.ack?.parts || 0),
      scripts: Number(body.ack?.scripts || 0),
      vfx: Number(body.ack?.vfx || 0),
      error: body.ack?.error ? String(body.ack.error).slice(0, 240) : "",
      at: Date.now(),
    };
    return privateJson({ ok: true });
  }

  return privateJson({ ok: false, error: "unknown_action" }, 400);
}

function presentedToken(req: NextRequest, url: URL) {
  return req.headers.get("x-studio-flow-token") || url.searchParams.get("token") || "";
}

function tokenFormatOk(token: string) {
  return /^[A-Za-z0-9._-]{16,80}$/.test(token);
}

function tokenAccepted(token: string) {
  if (!tokenFormatOk(token)) return false;
  if (!boundToken) return true;
  return sameToken(token, boundToken);
}

function sameToken(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
