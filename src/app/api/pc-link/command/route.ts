import { queuePcCommand } from "@/lib/pcLink";
import { pcLinkBody, pcLinkError, pcLinkJson, pcLinkRate, readPcLinkToken } from "@/lib/pcLinkHttp";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const limited = pcLinkRate("pc-link-command", 60, req);
  if (limited) return limited;
  const parsed = await pcLinkBody<Record<string, unknown>>(req, 8000);
  if ("error" in parsed) return parsed.error;
  const token = readPcLinkToken(req, parsed.body);
  if (!token) return pcLinkJson({ error: "not_paired" }, 409);
  try {
    const command = await queuePcCommand(token, parsed.body);
    return pcLinkJson({ ok: true, command });
  } catch (err) {
    return pcLinkError(err);
  }
}
