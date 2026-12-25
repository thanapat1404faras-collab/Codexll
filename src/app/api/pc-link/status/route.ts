import { pcLinkStatusByToken } from "@/lib/pcLink";
import { pcLinkError, pcLinkJson, pcLinkRate, readPcLinkToken } from "@/lib/pcLinkHttp";

export const runtime = "nodejs";

const EMPTY = {
  paired: false,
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
  const limited = pcLinkRate("pc-link-status", 600, req);
  if (limited) return limited;
  const token = readPcLinkToken(req);
  if (!token) return pcLinkJson(EMPTY);
  try {
    return pcLinkJson(await pcLinkStatusByToken(token));
  } catch (err) {
    if (err instanceof Error && err.message === "invalid_token") return pcLinkJson(EMPTY);
    return pcLinkError(err);
  }
}
