import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

type Bundle = {
  id?: string;
  mapName?: string;
  parts?: unknown[];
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

let pending: Bundle | null = null;
let lastAck: Ack | null = null;
let lastPluginPoll = 0;
let lockedToken = "";

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  if (url.searchParams.get("poll") === "1") {
    if (!tokenOk(req, url)) return NextResponse.json({ ok: false, error: "bad_token" }, { status: 401 });
    lastPluginPoll = Date.now();
    if (!pending) return NextResponse.json({ ok: true, bundle: null });
    const bundle = pending;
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
  let body: { action?: string; bundle?: Bundle; ack?: Partial<Ack> };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }

  const url = new URL(req.url);
  if (!tokenOk(req, url)) {
    return NextResponse.json({ ok: false, error: "bad_token" }, { status: 401 });
  }

  if (body.action === "push") {
    const bundle = body.bundle;
    if (!bundle?.mapName || !Array.isArray(bundle.parts)) {
      return NextResponse.json({ ok: false, error: "invalid_bundle" }, { status: 400 });
    }
    pending = { ...bundle, id: bundle.id || `${Date.now()}` };
    lastAck = null;
    return NextResponse.json({ ok: true, id: pending.id });
  }

  if (body.action === "ack") {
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

function tokenOk(req: NextRequest, url: URL) {
  const header = req.headers.get("x-studio-flow-token") || "";
  const query = url.searchParams.get("token") || "";
  const presented = header || query;
  if (!presented || presented.length > 80) return false;
  if (!lockedToken) lockedToken = presented;
  return presented === lockedToken;
}
