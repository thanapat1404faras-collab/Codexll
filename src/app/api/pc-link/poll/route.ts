import { pollPcCommand } from "@/lib/pcLink";
import { pcLinkError, pcLinkRate, requirePcLinkToken } from "@/lib/pcLinkHttp";
import { privateJson } from "@/lib/requireViewer";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const limited = pcLinkRate("pc-link-poll", 360, req);
  if (limited) return limited;
  const auth = requirePcLinkToken(req);
  if ("error" in auth) return auth.error;
  try {
    const started = Date.now();
    let command = await pollPcCommand(auth.token);
    while (!command && Date.now() - started < 1200) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      command = await pollPcCommand(auth.token);
    }
    return privateJson({ command });
  } catch (err) {
    return pcLinkError(err);
  }
}
