import { heartbeatPcLink } from "@/lib/pcLink";
import { pcLinkBody, pcLinkError, pcLinkRate, requirePcLinkToken } from "@/lib/pcLinkHttp";
import { privateJson } from "@/lib/requireViewer";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const limited = pcLinkRate("pc-link-heartbeat", 240, req);
  if (limited) return limited;
  const parsed = await pcLinkBody<{ token?: string; pcName?: string; runningApps?: unknown; installedApps?: unknown; telemetry?: unknown }>(req, 64_000);
  if ("error" in parsed) return parsed.error;
  const auth = requirePcLinkToken(req, parsed.body);
  if ("error" in auth) return auth.error;
  try {
    const session = await heartbeatPcLink({
      token: auth.token,
      pcName: parsed.body.pcName,
      runningApps: parsed.body.runningApps,
      installedApps: parsed.body.installedApps,
      telemetry: parsed.body.telemetry,
    });
    return privateJson({ ok: true, online: session.online, pcName: session.pcName });
  } catch (err) {
    return pcLinkError(err);
  }
}
