import { pairPcLink } from "@/lib/pcLink";
import { pcLinkBody, pcLinkError, pcLinkJson, pcLinkRate, pcLinkTokenCookie, readPcLinkToken } from "@/lib/pcLinkHttp";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const limited = pcLinkRate("pc-link-pair", 8, req);
  if (limited) return limited;
  const parsed = await pcLinkBody<{ pairCode?: string; token?: string }>(req, 4000);
  if ("error" in parsed) return parsed.error;
  const pairingByCode = Boolean(String(parsed.body.pairCode || "").trim());
  if (pairingByCode) {
    const codeLimited = pcLinkRate("pc-link-pair-code", 5, req);
    if (codeLimited) return codeLimited;
  }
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
