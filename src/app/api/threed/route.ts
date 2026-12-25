import { NextRequest, NextResponse } from "next/server";
import { allowRequest, readJsonLimited } from "@/lib/netGuard";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  if (!allowRequest("threed", 8)) return NextResponse.json({ error: "rate_limited" }, { status: 429 });

  let body: { vendor?: string; apiKey?: string; prompt?: string };
  try {
    body = await readJsonLimited<typeof body>(req, 8_000);
  } catch (err) {
    const tooLarge = err instanceof Error && err.message === "payload_too_large";
    return NextResponse.json({ error: tooLarge ? "payload_too_large" : "invalid_json" }, { status: tooLarge ? 413 : 400 });
  }

  const vendor = body.vendor === "tripo" ? "tripo" : body.vendor === "meshy" ? "meshy" : "";
  const apiKey = String(body.apiKey || "");
  const prompt = String(body.prompt || "").slice(0, 400);
  if (!vendor || !apiKey || !prompt) {
    return NextResponse.json({ error: "missing_fields" }, { status: 400 });
  }
  if (apiKey.length > 400) {
    return NextResponse.json({ error: "invalid_key" }, { status: 400 });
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
        body: JSON.stringify({
          mode: "preview",
          prompt,
          art_style: "realistic",
          should_remesh: true,
        }),
      });
      const data = (await created.json()) as { result?: string; message?: string };
      if (!created.ok || !data.result) {
        return NextResponse.json(
          { error: "meshy_failed", detail: String(data.message || created.status) },
          { status: 502 },
        );
      }
      const modelUrl = await pollMeshy(data.result, apiKey);
      return NextResponse.json({ vendor, taskId: data.result, modelUrl });
    }

    const created = await fetch("https://api.tripo3d.ai/v2/openapi/task", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      redirect: "error",
      body: JSON.stringify({
        type: "text_to_model",
        prompt,
      }),
    });
    const data = (await created.json()) as { data?: { task_id?: string }; message?: string };
    const taskId = data.data?.task_id;
    if (!created.ok || !taskId) {
      return NextResponse.json(
        { error: "tripo_failed", detail: String(data.message || created.status) },
        { status: 502 },
      );
    }
    const modelUrl = await pollTripo(taskId, apiKey);
    return NextResponse.json({ vendor, taskId, modelUrl });
  } catch (err) {
    const message = err instanceof Error ? err.message : "threed_failed";
    return NextResponse.json({ error: "threed_failed", detail: message.slice(0, 200) }, { status: 502 });
  }
}

async function pollMeshy(id: string, apiKey: string) {
  for (let i = 0; i < 8; i += 1) {
    await wait(2500);
    const res = await fetch(`https://api.meshy.ai/openapi/v2/text-to-3d/${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      redirect: "error",
    });
    const data = (await res.json()) as {
      status?: string;
      model_urls?: { glb?: string };
    };
    if (data.status === "SUCCEEDED" && data.model_urls?.glb) return data.model_urls.glb;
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
    });
    const data = (await res.json()) as {
      data?: { status?: string; output?: { model?: string; pbr_model?: string } };
    };
    const status = data.data?.status;
    const url = data.data?.output?.pbr_model || data.data?.output?.model;
    if (status === "success" && url) return url;
    if (status === "failed") throw new Error("tripo_task_failed");
  }
  return "";
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
