import { getIdentity } from "../../cursor/identity";
import { allowRequest, readJsonLimited } from "./netGuard";
import { privateJson } from "./requireViewer";

export async function pcLinkViewer(req: Request) {
  const identity = await getIdentity(req);
  if (!identity.verified) {
    return { error: privateJson({ error: "unauthorized" }, 401) };
  }
  return { sub: identity.sub };
}

export function pcLinkRate(bucket: string, max: number) {
  if (allowRequest(bucket, max)) return null;
  return privateJson({ error: "rate_limited" }, 429);
}

export async function pcLinkBody<T>(req: Request, maxBytes = 48_000) {
  try {
    return { body: await readJsonLimited<T>(req, maxBytes) };
  } catch (err) {
    const tooLarge = err instanceof Error && err.message === "payload_too_large";
    return { error: privateJson({ error: tooLarge ? "payload_too_large" : "invalid_json" }, tooLarge ? 413 : 400) };
  }
}

export function pcLinkError(err: unknown) {
  const code = err instanceof Error ? err.message : "pc_link_error";
  const status =
    code === "invalid_token" || code === "pair_not_found"
      ? 401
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
  return privateJson({ error: code }, status);
}
