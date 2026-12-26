import type { NextRequest } from "next/server";
import { allowClientRequest, beginClientWork, endClientWork, readJsonLimited, sameOriginMutation } from "@/lib/netGuard";
import { safeHttpUrl } from "@/lib/novaSearchShared";
import { privateJson } from "@/lib/requireViewer";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  if (!sameOriginMutation(req)) return privateJson({ error: "forbidden" }, 403);
  if (!allowClientRequest(req, "threed", 4)) return privateJson({ error: "rate_limited" }, 429);
  if (!beginClientWork(req, "threed", 1)) return privateJson({ error: "rate_limited" }, 429);

  try {
    return await handleThreed(req);
  } finally {
    endClientWork(req, "threed");
  }
}

async function handleThreed(req: NextRequest) {
  let body: { vendor?: string; apiKey?: string; prompt?: string };
  try {
    body = await readJsonLimited<typeof body>(req, 8_000);
  } catch (err) {
    const tooLarge = err instanceof Error && err.message === "payload_too_large";
    return privateJson({ error: tooLarge ? "payload_too_large" : "invalid_json" }, tooLarge ? 413 : 400);
  }

  const vendor = body.vendor === "tripo" ? "tripo" : body.vendor === "meshy" ? "meshy" : "";
  const apiKey = String(body.apiKey || "");
  const prompt = String(body.prompt || "").slice(0, 400);
  if (!vendor || !apiKey || !prompt) {
    return privateJson({ error: "missing_fields" }, 400);
  }
  if (apiKey.length > 400) {
    return privateJson({ error: "invalid_key" }, 400);
  }

  try {
    if (vendor === "meshy") {
      const created = await fetch("https://api.meshy.ai/openapi/v2/text-to-3d", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        redirect: "error",
        signal: AbortSignal.timeout(12_000),
        body: JSON.stringify({
          mode: "preview",
          prompt,
          art_style: "realistic",
          should_remesh: true,
        }),
      });
      const data = (await created.json()) as { result?: string; message?: string };
      if (!created.ok || !data.result) {
        return privateJson({ error: "meshy_failed", detail: String(data.message || created.status) }, 502);
      }
      const modelUrl = await pollMeshy(data.result, apiKey);
      return privateJson({ vendor, taskId: data.result, modelUrl });
    }

    const created = await fetch("https://api.tripo3d.ai/v2/openapi/task", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      redirect: "error",
      signal: AbortSignal.timeout(12_000),
      body: JSON.stringify({
        type: "text_to_model",
        prompt,
      }),
    });
    const data = (await created.json()) as { data?: { task_id?: string }; message?: string };
    const taskId = data.data?.task_id;
    if (!created.ok || !taskId) {
      return privateJson({ error: "tripo_failed", detail: String(data.message || created.status) }, 502);
    }
    const modelUrl = await pollTripo(taskId, apiKey);
    return privateJson({ vendor, taskId, modelUrl });
  } catch (err) {
    const message = err instanceof Error ? err.message : "threed_failed";
    return privateJson({ error: "threed_failed", detail: message.slice(0, 200) }, 502);
  }
}

async function pollMeshy(id: string, apiKey: string) {
  for (let i = 0; i < 8; i += 1) {
    await wait(2500);
    const res = await fetch(`https://api.meshy.ai/openapi/v2/text-to-3d/${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      redirect: "error",
      signal: AbortSignal.timeout(8_000),
    });
    const data = (await res.json()) as {
      status?: string;
      model_urls?: { glb?: string };
    };
    if (data.status === "SUCCEEDED" && data.model_urls?.glb) return safeModelUrl(data.model_urls.glb);
    if (data.status === "FAILED") throw new Error("meshy_task_failed");
  }
  return "";
}

async function pollTripo(id: string, apiKey: string) {
  for (let i = 0; i < 8; i += 1) {
    await wait(2500);
    const res = await fetch(`https://api.tripo3d.ai/v2/openapi/task/${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      redirect: "error",
      signal: AbortSignal.timeout(8_000),
    });
    const data = (await res.json()) as {
      data?: { status?: string; output?: { model?: string; pbr_model?: string } };
    };
    const status = data.data?.status;
    const url = data.data?.output?.pbr_model || data.data?.output?.model;
    if (status === "success" && url) return safeModelUrl(url);
    if (status === "failed") throw new Error("tripo_task_failed");
  }
  return "";
}

function safeModelUrl(value: string) {
  const href = safeHttpUrl(value);
  if (!href) return "";
  try {
    return new URL(href).protocol === "https:" ? href : "";
  } catch {
    return "";
  }
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
