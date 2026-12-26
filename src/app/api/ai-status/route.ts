import { getAiStatus, statusContainsSecret, readServerAiKeys } from "@/lib/aiStatus";
import { allowClientRequest, beginClientWork, endClientWork } from "@/lib/netGuard";
import { privateJson } from "@/lib/requireViewer";

export const runtime = "nodejs";

export async function GET(req: Request) {
  if (!allowClientRequest(req, "ai-status", 20)) {
    return privateJson({ error: "rate_limited" }, 429);
  }
  if (!beginClientWork(req, "ai-status", 1)) {
    return privateJson({ error: "rate_limited" }, 429);
  }
  try {
    const payload = await getAiStatus();
    const keys = readServerAiKeys();
    if (statusContainsSecret(payload, [keys.grok, keys.codex])) {
      return privateJson({ error: "status_unavailable" }, 500);
    }
    return privateJson(payload);
  } catch {
    return privateJson({ error: "status_unavailable" }, 500);
  } finally {
    endClientWork(req, "ai-status");
  }
}
