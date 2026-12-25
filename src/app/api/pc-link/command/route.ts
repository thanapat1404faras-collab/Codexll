import { queueOwnerPcCommand } from "@/lib/pcLink";
import { pcLinkBody, pcLinkError, pcLinkJson, pcLinkRate } from "@/lib/pcLinkHttp";
import { requireOwner, sameOriginMutation } from "@/lib/ownerAuth";
import { privateJson } from "@/lib/requireViewer";

export const runtime = "nodejs";

export async function POST(req: Request) {
  if (!sameOriginMutation(req)) return privateJson({ error: "forbidden" }, 403);
  const denied = await requireOwner(req);
  if (denied) return denied;
  const limited = pcLinkRate("pc-link-command", 60, req);
  if (limited) return limited;
  const parsed = await pcLinkBody<Record<string, unknown>>(req, 8000);
  if ("error" in parsed) return parsed.error;
  try {
    const command = await queueOwnerPcCommand(parsed.body);
    return pcLinkJson({ ok: true, command });
  } catch (err) {
    return pcLinkError(err);
  }
}
