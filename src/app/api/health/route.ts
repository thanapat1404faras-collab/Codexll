import { allowClientRequest } from "@/lib/netGuard";
import { privateJson } from "@/lib/requireViewer";

export const runtime = "nodejs";

export async function GET(req: Request) {
  if (!allowClientRequest(req, "health", 60)) {
    return privateJson({ error: "rate_limited" }, 429);
  }
  return privateJson({ ok: true });
}
