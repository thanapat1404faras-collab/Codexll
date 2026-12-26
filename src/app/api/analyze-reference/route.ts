import type { NextRequest } from "next/server";
import { allowClientRequest, beginClientWork, endClientWork, postPinnedJson, readJsonLimited, resolvePublicHost, sameOriginMutation } from "@/lib/netGuard";
import { isQuotaText, parseRetryAfter } from "@/lib/quota";
import {
  blueprintFromText,
  mergeBlueprint,
  normalizeReferenceFocus,
  parseVisionBlueprint,
  REFERENCE_BLOCKED_NOTE,
} from "@/lib/reference";
import { fetchImageDataUrl, readReferenceLink } from "@/lib/referenceFetch";
import { privateJson } from "@/lib/requireViewer";
import type { ReferenceBlueprint } from "@/lib/types";

export const runtime = "nodejs";

type Body = {
  url?: string;
  images?: string[];
  provider?: string;
  model?: string;
  apiKey?: string;
  referenceFocus?: string;
};

const IMAGE_DATA = /^data:image\/(png|jpeg|jpg|webp);base64,[a-z0-9+/=\s]+$/i;

export async function POST(req: NextRequest) {
  if (!sameOriginMutation(req)) return privateJson({ error: "forbidden" }, 403);
  if (!allowClientRequest(req, "analyze-reference", 10)) {
    return privateJson({ error: "rate_limited" }, 429);
  }
  if (!beginClientWork(req, "analyze-reference", 1)) {
    return privateJson({ error: "rate_limited" }, 429);
  }

  try {
    let body: Body;
    try {
      body = await readJsonLimited<Body>(req, 4_000_000);
    } catch (err) {
      const tooLarge = err instanceof Error && err.message === "payload_too_large";
      return privateJson({ error: tooLarge ? "payload_too_large" : "invalid_json" }, tooLarge ? 413 : 400);
    }

    try {
      return await analyzeReference(body);
    } catch {
      return privateJson({ error: "reference_failed" }, 500);
    }
  } finally {
    endClientWork(req, "analyze-reference");
  }
}

async function analyzeReference(body: Body) {
  const url = String(body.url || "").trim().slice(0, 500);
  const images = Array.isArray(body.images)
    ? body.images.filter((item) => typeof item === "string" && IMAGE_DATA.test(item) && item.length <= 1_800_000).slice(0, 3)
    : [];
  if (!url && !images.length) return privateJson({ error: "missing_reference" }, 400);

  const link = url ? await readReferenceLink(url) : null;
  const thumbnailDataUrl = link?.thumbnailUrl ? await fetchImageDataUrl(link.thumbnailUrl) : "";
  const focus = normalizeReferenceFocus(String(body.referenceFocus || ""));
  const text = [link?.title, link?.description, url, focus.label].filter(Boolean).join(" ");
  let blueprint: ReferenceBlueprint = blueprintFromText(text || "reference image", []);
  let vision = false;

  const provider = String(body.provider || "");
  const apiKey = String(body.apiKey || "");
  const model = String(body.model || "").trim();
  const visionImages = [...images, thumbnailDataUrl].filter(Boolean).slice(0, 2);
  if (apiKey && (provider === "openai" || provider === "grok") && visionImages.length && /^[a-zA-Z0-9._:\/-]{1,120}$/.test(model)) {
    try {
      const seen = await askVision({ provider, model, apiKey, text, images: visionImages, focus: focus.label });
      if (seen.quota) {
        return privateJson(
          { error: "quota_exhausted", detail: seen.detail, retryAfter: seen.retryAfter },
          429,
        );
      }
      if (seen.blueprint) {
        blueprint = mergeBlueprint(blueprint, seen.blueprint);
        vision = true;
      }
    } catch {
      vision = false;
    }
  }

  return privateJson({
    ok: Boolean(link?.ok || images.length || thumbnailDataUrl),
    blocked: Boolean(url && link && !link.ok),
    note: link && !link.ok ? link.note || REFERENCE_BLOCKED_NOTE : "",
    title: link?.title || "",
    description: link?.description || "",
    thumbnailDataUrl,
    blueprint,
    vision,
    referenceFocus: focus.label,
  });
}

async function askVision(opts: {
  provider: "openai" | "grok" | string;
  model: string;
  apiKey: string;
  text: string;
  images: string[];
  focus: string;
}) {
  const href =
    opts.provider === "grok"
      ? "https://api.x.ai/v1/chat/completions"
      : "https://api.openai.com/v1/chat/completions";
  const pinnedIp = await resolvePublicHost(new URL(href).hostname);
  const payload = JSON.stringify({
    model: opts.model,
    temperature: 0.2,
    max_tokens: 500,
    messages: [
      {
        role: "system",
        content:
          "Extract a Roblox map reference blueprint. Return ONLY JSON: {style, mood, timeOfDay, colorPalette:string[], landmarks:string[], props:string[], vfxHints:string[], summaryTh:string}. colorPalette must be #RRGGBB. summaryTh must be Thai.",
      },
      {
        role: "user",
        content: [
          { type: "text", text: `Reference text: ${opts.text.slice(0, 500)}. Focus: ${opts.focus}. If the focus is not the full scene, prioritize only those requested elements.` },
          ...opts.images.map((image) => ({ type: "image_url", image_url: { url: image } })),
        ],
      },
    ],
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const upstream = await postPinnedJson(
      href,
      pinnedIp,
      { "Content-Type": "application/json", Authorization: `Bearer ${opts.apiKey}` },
      payload,
      controller.signal,
    );
    if (isQuotaText(upstream.status, upstream.text)) {
      return {
        quota: true as const,
        detail: upstream.text.slice(0, 180),
        retryAfter: parseRetryAfter(upstream.retryAfter, upstream.text),
        blueprint: null,
      };
    }
    if (upstream.status < 200 || upstream.status >= 300) return { quota: false as const, blueprint: null };
    const data = JSON.parse(upstream.text) as { choices?: { message?: { content?: string } }[] };
    return { quota: false as const, blueprint: parseVisionBlueprint(data.choices?.[0]?.message?.content || "") };
  } finally {
    clearTimeout(timer);
  }
}
