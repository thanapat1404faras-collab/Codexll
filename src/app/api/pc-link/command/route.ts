import { queuePcCommand } from "@/lib/pcLink";
import { pcLinkBody, pcLinkError, pcLinkJson, pcLinkRate, requirePcLinkToken } from "@/lib/pcLinkHttp";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const limited = pcLinkRate("pc-link-command", 60, req);
  if (limited) return limited;
  const parsed = await pcLinkBody<Record<string, unknown>>(req, 8000);
  if ("error" in parsed) return parsed.error;
  const auth = requirePcLinkToken(req, parsed.body);
  if ("error" in auth) return auth.error;
  try {
    const command = await queuePcCommand(auth.token, parsed.body);
    return pcLinkJson({ ok: true, command });
  } catch (err) {
    return pcLinkError(err);
  }
}
