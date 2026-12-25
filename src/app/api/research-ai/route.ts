import { NextRequest } from "next/server";
import { allowClientRequest, readJsonLimited } from "@/lib/netGuard";
import type { NovaSearchKeys } from "@/lib/novaSearch";
import { runResearchDivision } from "@/lib/researchServer";
import { requireOwner, sameOriginMutation } from "@/lib/ownerAuth";
import { privateJson } from "@/lib/requireViewer";

export const runtime = "nodejs";

type Body = {
  query?: string;
  lang?: string;
  searchKeys?: NovaSearchKeys;
};

export async function POST(req: NextRequest) {
  if (!sameOriginMutation(req)) return privateJson({ error: "forbidden" }, 403);
  const denied = await requireOwner(req);
  if (denied) return denied;
  if (!allowClientRequest(req, "research-ai", 30)) {
    return privateJson({ error: "rate_limited" }, 429);
  }
  let body: Body;
  try {
    body = await readJsonLimited<Body>(req, 12_000);
  } catch (err) {
    const tooLarge = err instanceof Error && err.message === "payload_too_large";
    return privateJson({ error: tooLarge ? "payload_too_large" : "invalid_json" }, tooLarge ? 413 : 400);
  }
  const query = String(body.query || "").replace(/\s+/g, " ").trim().slice(0, 180);
  if (!query) return privateJson({ error: "missing_query" }, 400);
  const lang = body.lang === "en" ? "en" : "th";
  const result = await runResearchDivision({
    query,
    lang,
    searchKeys: body.searchKeys,
  });
  return privateJson(result);
}
