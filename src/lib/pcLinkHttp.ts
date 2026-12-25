import { allowClientRequest, allowRequest, readJsonLimited } from "./netGuard";
import { privateJson } from "./requireViewer";

export const PC_LINK_TOKEN_RE = /^[a-f0-9]{64}$/;

export function pcLinkRate(bucket: string, max: number, req?: Request) {
  const allowed = req ? allowClientRequest(req, bucket, max) : allowRequest(bucket, max);
  if (allowed) return null;
  return privateJson({ error: "rate_limited" }, 429);
}

export function requirePcLinkToken(req: Request) {
  const header = String(req.headers.get("authorization") || "").trim();
  const bearer = /^Bearer\s+([a-f0-9]{64})$/i.exec(header)?.[1] || "";
  const named = String(req.headers.get("x-pc-link-token") || "").trim();
  const token = (bearer || named).toLowerCase();
  if (!PC_LINK_TOKEN_RE.test(token)) {
    return { error: pcLinkJson({ error: "invalid_token" }, 401) };
  }
  return { token };
}

export async function pcLinkBody<T>(req: Request, maxBytes = 48_000) {
  try {
    return { body: await readJsonLimited<T>(req, maxBytes) };
  } catch (err) {
    const tooLarge = err instanceof Error && err.message === "payload_too_large";
    return { error: privateJson({ error: tooLarge ? "payload_too_large" : "invalid_json" }, tooLarge ? 413 : 400) };
  }
}

export function pcLinkJson(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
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
