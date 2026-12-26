import { QuotaError } from "./quota";
import { readJson } from "./readJson";
import { analyzePixels, blueprintFromText, deriveMapName, mergeBlueprint } from "./reference";
import type { ReferenceBlueprint } from "./types";

export type ReferenceImage = { id: string; name: string; dataUrl: string };

export async function fileToDataUrl(file: File) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error("unsupported_image");
  if (file.size > 2_000_000) throw new Error("image_too_large");
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return `data:${file.type};base64,${btoa(binary)}`;
}

export async function analyzeDataUrl(dataUrl: string) {
  const image = await loadImage(dataUrl);
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 96 / Math.max(image.width, image.height));
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas_unavailable");
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return analyzePixels(pixels.data, canvas.width, canvas.height);
}

export async function pullReference(opts: {
  url: string;
  images: string[];
  provider?: string;
  model?: string;
  apiKey?: string;
  referenceFocus?: string;
  signal?: AbortSignal;
}) {
  const localLooks = [];
  for (const image of opts.images.slice(0, 3)) {
    try {
      localLooks.push(await analyzeDataUrl(image));
    } catch {
      /* keep going with the other references */
    }
  }
  const localPalette = localLooks.flatMap((look) => look.palette).slice(0, 5);
  const localTime = localLooks[0]?.timeOfDay;
  const localMood = localLooks[0]?.mood;

  const res = await fetch("/api/analyze-reference", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: opts.signal,
    body: JSON.stringify({
      url: opts.url || undefined,
      images: opts.images.slice(0, 3),
      provider: opts.provider,
      model: opts.model,
      apiKey: opts.apiKey,
      referenceFocus: opts.referenceFocus || "",
    }),
  });
  let data: {
    error?: string;
    detail?: string;
    retryAfter?: number | null;
    note?: string;
    title?: string;
    thumbnailDataUrl?: string;
    blueprint?: ReferenceBlueprint;
    blocked?: boolean;
    vision?: boolean;
  };
  try {
    data = await readJson<typeof data>(res);
  } catch {
    throw new Error("reference_failed");
  }
  if (data.error === "quota_exhausted" || res.status === 429) {
    throw new QuotaError(data.detail || "quota_exhausted", data.retryAfter ?? null);
  }
  if (!res.ok) throw new Error(data.detail || data.error || "reference_failed");

  let thumbLook = null;
  if (data.thumbnailDataUrl) {
    try {
      thumbLook = await analyzeDataUrl(data.thumbnailDataUrl);
    } catch {
      thumbLook = null;
    }
  }
  const palette = (
    data.vision && data.blueprint?.colorPalette?.length
      ? data.blueprint.colorPalette
      : localPalette.length
        ? localPalette
        : thumbLook?.palette?.length
          ? thumbLook.palette
          : data.blueprint?.colorPalette || []
  ).slice(0, 5);
  const textBlueprint = blueprintFromText(
    [data.title, data.blueprint?.summaryTh, opts.url].filter(Boolean).join(" "),
    palette,
  );
  const blueprint = mergeBlueprint(textBlueprint, {
    ...data.blueprint,
    colorPalette: palette.length ? palette : data.blueprint?.colorPalette,
    timeOfDay: localTime || thumbLook?.timeOfDay || data.blueprint?.timeOfDay,
    mood: data.blueprint?.mood || localMood || thumbLook?.mood,
  });
  return {
    blueprint,
    title: data.title || "",
    thumbnail: data.thumbnailDataUrl || opts.images[0] || "",
    note: data.note || "",
    blocked: Boolean(data.blocked),
    mapName: deriveMapName({ title: data.title, blueprint }),
  };
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("image_load_failed"));
    image.src = src;
  });
}
