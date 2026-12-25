import { pairPcLink } from "@/lib/pcLink";
import { pcLinkBody, pcLinkError, pcLinkJson, pcLinkRate } from "@/lib/pcLinkHttp";
import { requireOwner, sameOriginMutation } from "@/lib/ownerAuth";
import { privateJson } from "@/lib/requireViewer";

export const runtime = "nodejs";

export async function POST(req: Request) {
  if (!sameOriginMutation(req)) return privateJson({ error: "forbidden" }, 403);
  const denied = await requireOwner(req);
  if (denied) return denied;
  const limited = pcLinkRate("pc-link-pair", 8, req);
  if (limited) return limited;
  const parsed = await pcLinkBody<{ issueToken?: boolean; pairCode?: string }>(req, 4000);
  if ("error" in parsed) return parsed.error;
  if (String(parsed.body.pairCode || "").trim()) {
    return pcLinkJson({ error: "pair_code_disabled" }, 400);
  }
  try {
    const issueToken = Boolean(parsed.body.issueToken);
    const session = await pairPcLink({ issueToken });
    if (!issueToken) return pcLinkJson({ ...session, deviceToken: "" });
    return pcLinkJson(session);
  } catch (err) {
    return pcLinkError(err);
  }
}
