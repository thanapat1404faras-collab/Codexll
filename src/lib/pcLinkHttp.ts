import { allowRequest, readJsonLimited } from "./netGuard";
import { privateJson } from "./requireViewer";

export const PC_LINK_COOKIE = "nova_pc_link";

export function pcLinkRate(bucket: string, max: number, req?: Request) {
  const key = req ? `${bucket}:${clientIp(req)}` : bucket;
  if (allowRequest(key, max)) return null;
  return privateJson({ error: "rate_limited" }, 429);
}

function clientIp(req: Request) {
  const forwarded = String(req.headers.get("x-forwarded-for") || "")
    .split(",")[0]
    ?.trim();
  return forwarded || String(req.headers.get("x-real-ip") || "").trim() || "local";
}

export async function pcLinkBody<T>(req: Request, maxBytes = 48_000) {
  try {
    return { body: await readJsonLimited<T>(req, maxBytes) };
  } catch (err) {
    const tooLarge = err instanceof Error && err.message === "payload_too_large";
    return { error: privateJson({ error: tooLarge ? "payload_too_large" : "invalid_json" }, tooLarge ? 413 : 400) };
  }
}

export function readPcLinkToken(req: Request, body?: Record<string, unknown> | null) {
  const header = String(req.headers.get("x-pc-link-token") || "").trim();
  const query = String(new URL(req.url).searchParams.get("token") || "").trim();
  const cookie = readCookie(req, PC_LINK_COOKIE);
  const bodyToken = body && typeof body.token === "string" ? body.token.trim() : "";
  return header || query || cookie || bodyToken;
}

export function pcLinkTokenCookie(token: string, req: Request) {
  const proto = (req.headers.get("x-forwarded-proto") || new URL(req.url).protocol.replace(":", "")).split(",")[0]?.trim();
  const secure = proto === "https" ? "; Secure" : "";
  return `${PC_LINK_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000${secure}`;
}

export function pcLinkJson(data: unknown, status = 200, cookie?: string) {
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  if (cookie) headers.set("Set-Cookie", cookie);
  return Response.json(data, { status, headers });
}

export function pcLinkError(err: unknown) {
  const code = err instanceof Error ? err.message : "pc_link_error";
  const status =
    code === "invalid_token"
      ? 401
      : code === "pair_not_found"
        ? 404
      : code === "not_paired" || code === "pc_offline"
        ? 409
        : code === "invalid_action" ||
            code === "invalid_app" ||
            code === "invalid_url" ||
            code === "invalid_volume" ||
            code === "protected_process" ||
            code === "missing_command"
          ? 400
          : 500;
  return pcLinkJson({ error: code }, status);
}

function readCookie(req: Request, name: string) {
  const raw = req.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf("=");
    const key = eq >= 0 ? trimmed.slice(0, eq) : trimmed;
    if (key !== name) continue;
    const value = eq >= 0 ? trimmed.slice(eq + 1) : "";
    try {
      return decodeURIComponent(value).trim();
    } catch {
      return value.trim();
    }
  }
  return "";
}
