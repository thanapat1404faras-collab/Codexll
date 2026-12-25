import { NextRequest, NextResponse } from "next/server";
import { allowRequest, readJsonLimited } from "@/lib/netGuard";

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
let lastPluginPoll = 0;

export async function GET(req: NextRequest) {
  if (!allowRequest("studio-sync", 120)) {
    return NextResponse.json({ ok: false, error: "rate_limited" }, { status: 429 });
  }

  const url = new URL(req.url);
  if (url.searchParams.get("poll") === "1") {
    const token = presentedToken(req, url);
    if (!tokenFormatOk(token)) return NextResponse.json({ ok: false, error: "bad_token" }, { status: 401 });
    lastPluginPoll = Date.now();
    if (!pending || pending.token !== token) return NextResponse.json({ ok: true, bundle: null });
    const bundle = pending.bundle;
    pending = null;
    return NextResponse.json({ ok: true, bundle });
  }

  return NextResponse.json({
    ok: true,
    studioConnected: Date.now() - lastPluginPoll < 8000,
    lastPluginPollMs: lastPluginPoll ? Date.now() - lastPluginPoll : -1,
    pending: Boolean(pending),
    lastAck,
  });
}

export async function POST(req: NextRequest) {
  if (!allowRequest("studio-sync", 120)) {
    return NextResponse.json({ ok: false, error: "rate_limited" }, { status: 429 });
  }

  let body: { action?: string; bundle?: Bundle; ack?: Partial<Ack> };
  try {
    body = await readJsonLimited<typeof body>(req, 1_500_000);
  } catch (err) {
    const tooLarge = err instanceof Error && err.message === "payload_too_large";
    return NextResponse.json({ ok: false, error: tooLarge ? "payload_too_large" : "invalid_json" }, { status: tooLarge ? 413 : 400 });
  }

  const url = new URL(req.url);
  const token = presentedToken(req, url);
  if (!tokenFormatOk(token)) {
    return NextResponse.json({ ok: false, error: "bad_token" }, { status: 401 });
  }

  if (body.action === "push") {
    const bundle = body.bundle;
    if (!bundle?.mapName || !Array.isArray(bundle.parts) || bundle.parts.length > 400) {
      return NextResponse.json({ ok: false, error: "invalid_bundle" }, { status: 400 });
    }
    if (Array.isArray(bundle.scripts) && bundle.scripts.length > 80) {
      return NextResponse.json({ ok: false, error: "invalid_bundle" }, { status: 400 });
    }
    pending = { token, bundle: { ...bundle, id: bundle.id || `${Date.now()}` } };
    lastAck = null;
    lastAckToken = token;
    return NextResponse.json({ ok: true, id: pending.bundle.id });
  }

  if (body.action === "ack") {
    if (!lastAckToken || token !== lastAckToken) {
      return NextResponse.json({ ok: false, error: "bad_token" }, { status: 401 });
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
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ ok: false, error: "unknown_action" }, { status: 400 });
}

function presentedToken(req: NextRequest, url: URL) {
  return req.headers.get("x-studio-flow-token") || url.searchParams.get("token") || "";
}

function tokenFormatOk(token: string) {
  return token.length >= 1 && token.length <= 80;
}
