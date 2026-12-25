import { queuePcCommand } from "@/lib/pcLink";
import { pcLinkBody, pcLinkError, pcLinkRate, pcLinkViewer } from "@/lib/pcLinkHttp";
import { privateJson } from "@/lib/requireViewer";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const limited = pcLinkRate("pc-link-command", 60);
  if (limited) return limited;
  const viewer = await pcLinkViewer(req);
  if ("error" in viewer) return viewer.error;
  const parsed = await pcLinkBody<Record<string, unknown>>(req, 8000);
  if ("error" in parsed) return parsed.error;
  try {
    const command = await queuePcCommand(viewer.sub, parsed.body);
    return privateJson({ ok: true, command });
  } catch (err) {
    return pcLinkError(err);
  }
}
