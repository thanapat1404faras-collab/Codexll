import { pcLinkStatusForOwner } from "@/lib/pcLink";
import { pcLinkError, pcLinkJson, pcLinkRate } from "@/lib/pcLinkHttp";
import { requireOwner } from "@/lib/ownerAuth";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const denied = await requireOwner(req);
  if (denied) return denied;
  const limited = pcLinkRate("pc-link-status", 600, req);
  if (limited) return limited;
  try {
    return pcLinkJson(await pcLinkStatusForOwner());
  } catch (err) {
    return pcLinkError(err);
  }
}
