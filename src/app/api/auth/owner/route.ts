import { readJsonLimited } from "@/lib/netGuard";
import {
  clearOwnerCookie,
  mintOwnerSession,
  ownerPasscodeConfigured,
  ownerCookie,
  ownerRateLimit,
  readOwnerStatus,
  sameOriginMutation,
  verifyOwnerPasscode,
} from "@/lib/ownerAuth";
import { privateJson } from "@/lib/requireViewer";

export const runtime = "nodejs";

export async function GET(req: Request) {
  return privateJson(await readOwnerStatus(req));
}

export async function POST(req: Request) {
  if (!sameOriginMutation(req)) return privateJson({ error: "forbidden" }, 403);
  if (!ownerPasscodeConfigured()) return privateJson({ error: "owner_passcode_not_configured" }, 503);
  const limited = ownerRateLimit(req);
  if (limited) return limited;
  let body: { password?: string };
  try {
    body = await readJsonLimited<{ password?: string }>(req, 2000);
  } catch (err) {
    const tooLarge = err instanceof Error && err.message === "payload_too_large";
    return privateJson({ error: tooLarge ? "payload_too_large" : "invalid_json" }, tooLarge ? 413 : 400);
  }
  try {
    verifyOwnerPasscode(String(body.password || ""));
    const session = await mintOwnerSession();
    return Response.json(
      { configured: true, authenticated: true },
      {
        status: 200,
        headers: {
          "Cache-Control": "private, no-store",
          "Set-Cookie": ownerCookie(session, req, 60 * 60 * 24 * 30),
        },
      },
    );
  } catch (err) {
    const code = err instanceof Error ? err.message : "owner_auth_failed";
    const status = code === "owner_passcode_not_configured" ? 503 : code === "invalid_password" ? 401 : 400;
    return privateJson({ error: code }, status);
  }
}

export async function DELETE(req: Request) {
  if (!sameOriginMutation(req)) return privateJson({ error: "forbidden" }, 403);
  return Response.json(
    { configured: (await readOwnerStatus(req)).configured, authenticated: false },
    {
      status: 200,
      headers: {
        "Cache-Control": "private, no-store",
        "Set-Cookie": clearOwnerCookie(req),
      },
    },
  );
}
