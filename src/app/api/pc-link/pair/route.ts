import { pairPcLink } from "@/lib/pcLink";
import { pcLinkBody, pcLinkError, pcLinkJson, pcLinkRate, pcLinkTokenCookie, readPcLinkToken } from "@/lib/pcLinkHttp";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const parsed = await pcLinkBody<{ pairCode?: string; token?: string }>(req, 4000);
  if ("error" in parsed) return parsed.error;
  const pairingByCode = Boolean(String(parsed.body.pairCode || "").trim());
  const limited = pcLinkRate(pairingByCode ? "pc-link-pair-code" : "pc-link-pair", pairingByCode ? 5 : 8, req);
  if (limited) return limited;
  try {
    const session = await pairPcLink({
      pairCode: parsed.body.pairCode,
      token: readPcLinkToken(req, parsed.body),
    });
    return pcLinkJson(session, 200, pcLinkTokenCookie(session.deviceToken, req));
  } catch (err) {
    return pcLinkError(err);
  }
}
