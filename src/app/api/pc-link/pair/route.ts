import { pairPcLink } from "@/lib/pcLink";
import { pcLinkBody, pcLinkError, pcLinkRate, pcLinkViewer } from "@/lib/pcLinkHttp";
import { privateJson } from "@/lib/requireViewer";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const limited = pcLinkRate("pc-link-pair", 30);
  if (limited) return limited;
  const viewer = await pcLinkViewer(req);
  if ("error" in viewer) return viewer.error;
  const parsed = await pcLinkBody<{ pairCode?: string }>(req, 4000);
  if ("error" in parsed) return parsed.error;
  try {
    const session = await pairPcLink(viewer.sub, parsed.body.pairCode);
    return privateJson(session);
  } catch (err) {
    return pcLinkError(err);
  }
}
