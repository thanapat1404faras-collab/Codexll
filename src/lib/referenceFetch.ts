import { getPinned, resolvePublicHost } from "./netGuard";
import { safeHttpUrl } from "./novaSearchShared";
import { oembedEndpoint, REFERENCE_BLOCKED_NOTE } from "./reference";

export type PublicFetch = {
  status: number;
  contentType: string;
  body: Buffer;
  finalUrl: string;
};

const OEMBED_HOSTS = new Set(["www.tiktok.com", "tiktok.com", "www.youtube.com", "youtube.com"]);
const THUMB_HOSTS = [
  "i.ytimg.com",
  "img.youtube.com",
  "i9.ytimg.com",
  "yt3.ggpht.com",
];

export async function fetchPublicUrl(raw: string, maxBytes = 800_000): Promise<PublicFetch> {
  let current = safeHttpUrl(raw);
  if (!current) throw new Error("invalid_url");
  for (let hop = 0; hop < 4; hop += 1) {
    const url = new URL(current);
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("invalid_protocol");
    if (url.username || url.password) throw new Error("invalid_url");
    if (!isAllowedFetchHost(url.hostname)) throw new Error("host_not_allowed");
    const pinnedIp = await resolvePublicHost(url.hostname);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    try {
      const response = await getPinned(url.toString(), pinnedIp, controller.signal, maxBytes);
      if (response.status >= 300 && response.status < 400 && response.location) {
        current = safeHttpUrl(new URL(response.location, url).toString());
        if (!current) throw new Error("invalid_redirect");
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
          thumbnailUrl: allowedThumbnail(String(json.thumbnail_url || "")),
          provider: target.kind,
        };
      }
    }
    return { ok: false as const, note: REFERENCE_BLOCKED_NOTE, title: "", description: "", thumbnailUrl: "", provider: target.kind };
  } catch {
    return { ok: false as const, note: REFERENCE_BLOCKED_NOTE, title: "", description: "", thumbnailUrl: "", provider: target.kind };
  }
}

export async function fetchImageDataUrl(raw: string) {
  if (!raw) return "";
  if (raw.startsWith("data:image/")) return raw.length <= 1_800_000 ? raw : "";
  const href = allowedThumbnail(raw);
  if (!href) return "";
  try {
    const image = await fetchPublicUrl(href, 1_200_000);
    if (image.status < 200 || image.status >= 300) return "";
    const type = image.contentType.split(";")[0].trim().toLowerCase();
    if (!/^image\/(png|jpeg|jpg|webp)$/.test(type)) return "";
    return `data:${type === "image/jpg" ? "image/jpeg" : type};base64,${image.body.toString("base64")}`;
  } catch {
    return "";
  }
}

function allowedThumbnail(raw: string) {
  const href = safeHttpUrl(raw);
  if (!href) return "";
  try {
    const host = new URL(href).hostname.toLowerCase();
    if (THUMB_HOSTS.includes(host) || host.endsWith(".tiktokcdn.com") || host.endsWith(".tiktokcdn-us.com")) return href;
    return "";
  } catch {
    return "";
  }
}

function isAllowedFetchHost(hostname: string) {
  const host = hostname.trim().toLowerCase().replace(/\.$/, "");
  if (OEMBED_HOSTS.has(host)) return true;
  if (THUMB_HOSTS.includes(host)) return true;
  if (host.endsWith(".tiktokcdn.com") || host.endsWith(".tiktokcdn-us.com")) return true;
  return false;
}
