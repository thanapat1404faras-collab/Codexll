import { pcLinkStatus, pcLinkStatusByToken } from "@/lib/pcLink";
import { pcLinkError, pcLinkRate, pcLinkViewer } from "@/lib/pcLinkHttp";
import { privateJson } from "@/lib/requireViewer";

export const runtime = "nodejs";

const EMPTY = {
  pairCode: "",
  deviceToken: "",
  online: false,
  pcName: "",
  lastSeen: 0,
  runningApps: [],
  installedApps: [],
  results: [],
  telemetry: null,
};

export async function GET(req: Request) {
  const limited = pcLinkRate("pc-link-status", 600);
  if (limited) return limited;
  const token = new URL(req.url).searchParams.get("token") || "";
  if (token) {
    try {
      return privateJson(await pcLinkStatusByToken(token));
    } catch (err) {
      return pcLinkError(err);
    }
  }
  const viewer = await pcLinkViewer(req);
  if ("error" in viewer) return viewer.error;
  const session = await pcLinkStatus(viewer.sub);
  return privateJson(session || EMPTY);
}
