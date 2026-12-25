import { NextRequest } from "next/server";
import { allowClientRequest, sameOriginMutation } from "@/lib/netGuard";
import { privateJson } from "@/lib/requireViewer";
import { MAX_ROBLOX_FILE_BYTES, mergeRobloxFile, parseRobloxFile } from "@/lib/robloxFile";
import type { ArtifactBundle } from "@/lib/types";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  if (!sameOriginMutation(req)) return privateJson({ error: "forbidden" }, 403);
  if (!allowClientRequest(req, "roblox-file", 24)) {
    return privateJson({ error: "rate_limited" }, 429);
  }

  const declared = Number(req.headers.get("content-length") || "0");
  if (Number.isFinite(declared) && declared > MAX_ROBLOX_FILE_BYTES + 2_000_000) {
    return privateJson({ error: "payload_too_large" }, 413);
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return privateJson({ error: "invalid_form" }, 400);
  }

  const action = String(form.get("action") || "parse");
  const file = form.get("file");
  if (!(file instanceof File)) return privateJson({ error: "missing_file" }, 400);
  if (file.size <= 0 || file.size > MAX_ROBLOX_FILE_BYTES) {
    return privateJson({ error: "file_too_large" }, 413);
  }

  const fileName = file.name.slice(0, 180) || "map.rbxl";
  const bytes = new Uint8Array(await file.arrayBuffer());

  try {
    if (action === "parse") {
      const parsed = parseRobloxFile(bytes, fileName);
      return privateJson({
        fileName,
        format: parsed.format,
        kind: parsed.kind,
        counts: parsed.counts,
        summary: parsed.summary,
        preview: parsed.preview,
      });
    }

    if (action === "merge") {
      const raw = String(form.get("artifacts") || "");
      if (!raw || raw.length > 1_500_000) return privateJson({ error: "invalid_artifacts" }, 400);
      const artifacts = JSON.parse(raw) as ArtifactBundle;
      if (!artifacts?.map || !Array.isArray(artifacts.map.parts) || !Array.isArray(artifacts.scripts)) {
        return privateJson({ error: "invalid_artifacts" }, 400);
      }
      const mapName = String(form.get("mapName") || "").slice(0, 48);
      const saved = mergeRobloxFile(bytes, fileName, artifacts, mapName);
      return new Response(Buffer.from(saved.bytes), {
        status: 200,
        headers: {
          "Content-Type": "application/octet-stream",
          "Cache-Control": "private, no-store",
          "X-File-Name": encodeURIComponent(saved.fileName),
          "X-File-Format": saved.format,
          "X-Save-Note": encodeURIComponent(saved.note),
        },
      });
    }

    return privateJson({ error: "unknown_action" }, 400);
  } catch (err) {
    const code = err instanceof Error ? err.message : "parse_failed";
    const status = code === "file_too_large" ? 413 : 400;
    const safe = /^[a-z0-9_]{1,64}$/.test(code) ? code : "parse_failed";
    return privateJson({ error: safe }, status);
  }
}
