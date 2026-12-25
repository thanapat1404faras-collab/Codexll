import { reportPcResult } from "@/lib/pcLink";
import { pcLinkBody, pcLinkError, pcLinkRate, requirePcLinkToken } from "@/lib/pcLinkHttp";
import { privateJson } from "@/lib/requireViewer";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const limited = pcLinkRate("pc-link-result", 120, req);
  if (limited) return limited;
  const parsed = await pcLinkBody<{ token?: string; commandId?: string; ok?: boolean; message?: string; runningApps?: unknown }>(
    req,
    32_000,
  );
  if ("error" in parsed) return parsed.error;
  const auth = requirePcLinkToken(req, parsed.body);
  if ("error" in auth) return auth.error;
  try {
    const result = await reportPcResult({
      token: auth.token,
      commandId: parsed.body.commandId,
      ok: parsed.body.ok,
      message: parsed.body.message,
      runningApps: parsed.body.runningApps,
    });
    return privateJson({ ok: true, result });
  } catch (err) {
    return pcLinkError(err);
  }
}
