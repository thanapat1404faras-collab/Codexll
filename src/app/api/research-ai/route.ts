import type { NextRequest } from "next/server";
import { allowClientRequest, beginClientWork, endClientWork, readJsonLimited, sameOriginMutation } from "@/lib/netGuard";
import type { NovaSearchKeys } from "@/lib/novaSearch";
import { runResearchDivision } from "@/lib/researchServer";
import { privateJson } from "@/lib/requireViewer";

export const runtime = "nodejs";

type Body = {
  query?: string;
  lang?: string;
  searchKeys?: NovaSearchKeys;
};

export async function POST(req: NextRequest) {
  if (!sameOriginMutation(req)) return privateJson({ error: "forbidden" }, 403);
  if (!allowClientRequest(req, "research-ai", 12)) {
    return privateJson({ error: "rate_limited" }, 429);
  }
  if (!beginClientWork(req, "research-ai", 1)) {
    return privateJson({ error: "rate_limited" }, 429);
  }
  try {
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
  } finally {
    endClientWork(req, "research-ai");
  }
}
