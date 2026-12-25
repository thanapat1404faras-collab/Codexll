import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

const hits = new Map<string, { count: number; start: number }>();

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!allow(ip)) return NextResponse.json({ error: "rate_limited" }, { status: 429 });

  let body: { vendor?: string; apiKey?: string; prompt?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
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

function allow(ip: string) {
  const now = Date.now();
  const cur = hits.get(ip);
  if (!cur || now - cur.start > 60_000) {
    hits.set(ip, { count: 1, start: now });
    return true;
  }
  cur.count += 1;
  return cur.count <= 8;
}
