import { getPinned, resolvePublicHost } from "./netGuard";
import { oembedEndpoint, parseOpenGraph, REFERENCE_BLOCKED_NOTE } from "./reference";

export type PublicFetch = {
  status: number;
  contentType: string;
  body: Buffer;
  finalUrl: string;
};

export async function fetchPublicUrl(raw: string, maxBytes = 800_000): Promise<PublicFetch> {
  let current = raw.trim();
  for (let hop = 0; hop < 4; hop += 1) {
    const url = new URL(current);
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("invalid_protocol");
    if (url.username || url.password) throw new Error("invalid_url");
    const pinnedIp = await resolvePublicHost(url.hostname);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    try {
      const response = await getPinned(url.toString(), pinnedIp, controller.signal, maxBytes);
      if (response.status >= 300 && response.status < 400 && response.location) {
        current = new URL(response.location, url).toString();
        continue;
      }
      return { ...response, finalUrl: url.toString() };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error("too_many_redirects");
}

export async function readReferenceLink(raw: string) {
  const target = oembedEndpoint(raw);
  if (!target) {
    return { ok: false as const, note: REFERENCE_BLOCKED_NOTE, title: "", description: "", thumbnailUrl: "", provider: "page" };
  }
  try {
    if (target.kind === "tiktok" || target.kind === "youtube") {
      const oembed = await fetchPublicUrl(target.endpoint, 200_000);
      if (oembed.status >= 200 && oembed.status < 300) {
        const json = JSON.parse(oembed.body.toString("utf8")) as {
          title?: string;
          author_name?: string;
          thumbnail_url?: string;
        };
        return {
          ok: true as const,
          note: "",
          title: String(json.title || "").slice(0, 200),
          description: String(json.author_name || "").slice(0, 200),
          thumbnailUrl: String(json.thumbnail_url || ""),
          provider: target.kind,
        };
      }
    }
    const page = await fetchPublicUrl(target.page, 500_000);
    if (page.status < 200 || page.status >= 300) {
      return { ok: false as const, note: REFERENCE_BLOCKED_NOTE, title: "", description: "", thumbnailUrl: "", provider: target.kind };
    }
    if (/^image\//i.test(page.contentType)) {
      return {
        ok: true as const,
        note: "",
        title: "",
        description: "",
        thumbnailUrl: target.page,
        provider: "image",
      };
    }
    const meta = parseOpenGraph(page.body.toString("utf8"));
    if (!meta.title && !meta.description && !meta.image) {
      return { ok: false as const, note: REFERENCE_BLOCKED_NOTE, title: "", description: "", thumbnailUrl: "", provider: target.kind };
    }
    return {
      ok: true as const,
      note: "",
      title: meta.title,
      description: meta.description,
      thumbnailUrl: meta.image,
      provider: target.kind === "page" ? "opengraph" : target.kind,
    };
  } catch {
    return { ok: false as const, note: REFERENCE_BLOCKED_NOTE, title: "", description: "", thumbnailUrl: "", provider: target.kind };
  }
}

export async function fetchImageDataUrl(raw: string) {
  if (!raw) return "";
  if (raw.startsWith("data:image/")) return raw.length <= 1_800_000 ? raw : "";
  try {
    const image = await fetchPublicUrl(raw, 1_200_000);
    if (image.status < 200 || image.status >= 300) return "";
    const type = image.contentType.split(";")[0].trim().toLowerCase();
    if (!/^image\/(png|jpeg|jpg|webp)$/.test(type)) return "";
    return `data:${type === "image/jpg" ? "image/jpeg" : type};base64,${image.body.toString("base64")}`;
  } catch {
    return "";
  }
}
