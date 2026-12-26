import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";

const hits = new Map<string, { count: number; start: number }>();
const inflight = new Map<string, number>();
let globalInflight = 0;
const GLOBAL_INFLIGHT_MAX = 24;

export function requestClientKey(req: Request) {
  const forwarded = String(req.headers.get("x-forwarded-for") || "")
    .split(",")[0]
    ?.trim();
  const real = String(req.headers.get("x-real-ip") || "").trim();
  return (forwarded || real || "local").slice(0, 80) || "local";
}

export function allowClientRequest(req: Request, bucket: string, max: number, windowMs = 60_000) {
  return allowRequest(`${bucket}:${requestClientKey(req)}`, max, windowMs);
}

export function sameOriginMutation(req: Request) {
  const site = String(req.headers.get("sec-fetch-site") || "").trim().toLowerCase();
  if (site === "same-origin" || site === "none") return true;
  if (site) return false;
  const origin = String(req.headers.get("origin") || "").trim();
  // Published hosting rewrites Host to the provider address, so Origin cannot be
  // compared with req.url. Require a real Origin when Sec-Fetch-Site is absent.
  return Boolean(origin && origin !== "null");
}

export function beginClientWork(req: Request, bucket: string, maxConcurrent = 3) {
  if (globalInflight >= GLOBAL_INFLIGHT_MAX) return false;
  const key = `${bucket}:${requestClientKey(req)}`;
  const current = inflight.get(key) || 0;
  if (current >= maxConcurrent) return false;
  inflight.set(key, current + 1);
  globalInflight += 1;
  return true;
}

export function endClientWork(req: Request, bucket: string) {
  const key = `${bucket}:${requestClientKey(req)}`;
  const current = inflight.get(key) || 0;
  if (current <= 1) inflight.delete(key);
  else inflight.set(key, current - 1);
  globalInflight = Math.max(0, globalInflight - 1);
}

export function allowRequest(bucket: string, max: number, windowMs = 60_000) {
  const now = Date.now();
  if (hits.size > 4000) {
    for (const [key, value] of hits) {
      if (now - value.start > windowMs) hits.delete(key);
    }
  }
  const cur = hits.get(bucket);
  if (!cur || now - cur.start > windowMs) {
    hits.set(bucket, { count: 1, start: now });
    return true;
  }
  cur.count += 1;
  return cur.count <= max;
}

export async function readJsonLimited<T>(req: Request, maxBytes: number): Promise<T> {
  const declared = Number(req.headers.get("content-length") || "0");
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new Error("payload_too_large");
  }
  const text = await req.text();
  if (text.length > maxBytes) throw new Error("payload_too_large");
  return JSON.parse(text) as T;
}

export function unwrapIp(ip: string) {
  let value = ip.trim().toLowerCase();
  if (value.startsWith("[") && value.endsWith("]")) value = value.slice(1, -1);
  const zone = value.indexOf("%");
  if (zone >= 0) value = value.slice(0, zone);
  if (value.startsWith("::ffff:")) {
    const rest = value.slice(7);
    if (net.isIP(rest) === 4) return rest;
    const hex = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(rest);
    if (hex) {
      const hi = Number.parseInt(hex[1], 16);
      const lo = Number.parseInt(hex[2], 16);
      return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
    }
  }
  return value;
}

export function isBlockedAddress(ip: string) {
  const addr = unwrapIp(ip);
  const version = net.isIP(addr);
  if (version === 4) return isPrivateV4(addr);
  if (version === 6) return isPrivateV6(addr);
  return true;
}

export async function resolvePublicHost(hostname: string) {
  const host = hostname.trim().toLowerCase().replace(/\.$/, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("local_endpoint_use_browser");
  }
  if (host === "metadata.google.internal" || host === "metadata") {
    throw new Error("private_address_blocked");
  }

  const literal = unwrapIp(host);
  if (net.isIP(literal)) {
    if (isBlockedAddress(literal)) throw new Error("private_address_blocked");
    return literal;
  }

  const addresses = await dns.lookup(host, { all: true, verbatim: true });
  if (!addresses.length) throw new Error("dns_failed");
  for (const addr of addresses) {
    if (isBlockedAddress(addr.address)) throw new Error("private_address_blocked");
  }
  return unwrapIp(addresses[0].address);
}

export async function postPinnedJson(
  target: string,
  pinnedIp: string,
  headers: Record<string, string>,
  body: string,
  signal: AbortSignal,
) {
  if (isBlockedAddress(pinnedIp)) throw new Error("private_address_blocked");
  const url = new URL(target);
  const lib = url.protocol === "https:" ? https : http;
  const port = url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80;

  return new Promise<{ status: number; text: string; retryAfter: string | null }>((resolve, reject) => {
    const req = lib.request(
      {
        protocol: url.protocol,
        hostname: pinnedIp,
        servername: url.hostname,
        port,
        path: `${url.pathname}${url.search}`,
        method: "POST",
        headers: {
          ...headers,
          Host: url.host,
          "Content-Length": Buffer.byteLength(body),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > 2_000_000) {
            req.destroy();
            reject(new Error("upstream_too_large"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          const retry = res.headers["retry-after"];
          resolve({
            status: res.statusCode || 502,
            text: Buffer.concat(chunks).toString("utf8"),
            retryAfter: Array.isArray(retry) ? retry[0] ?? null : retry ?? null,
          });
        });
      },
    );

    const onAbort = () => {
      req.destroy();
      reject(new Error("aborted"));
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener("abort", onAbort, { once: true });
    req.setTimeout(45_000, () => {
      req.destroy();
      reject(new Error("timeout"));
    });
    req.on("error", reject);
    req.on("close", () => signal.removeEventListener("abort", onAbort));
    req.write(body);
    req.end();
  });
}

export async function getPinned(
  target: string,
  pinnedIp: string,
  signal: AbortSignal,
  maxBytes = 1_500_000,
  extraHeaders: Record<string, string> = {},
) {
  if (isBlockedAddress(pinnedIp)) throw new Error("private_address_blocked");
  const url = new URL(target);
  const lib = url.protocol === "https:" ? https : http;
  const port = url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80;

  return new Promise<{
    status: number;
    contentType: string;
    location: string;
    body: Buffer;
  }>((resolve, reject) => {
    const req = lib.request(
      {
        protocol: url.protocol,
        hostname: pinnedIp,
        servername: url.hostname,
        port,
        path: `${url.pathname}${url.search}`,
        method: "GET",
        headers: {
          Host: url.host,
          Accept: "text/html,application/json,image/avif,image/webp,image/png,image/jpeg,*/*;q=0.5",
          "User-Agent": "studio-flow-reference",
          ...extraHeaders,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) {
            req.destroy();
            reject(new Error("upstream_too_large"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          const location = res.headers.location;
          const type = res.headers["content-type"];
          resolve({
            status: res.statusCode || 502,
            contentType: Array.isArray(type) ? type[0] || "" : type || "",
            location: Array.isArray(location) ? location[0] || "" : location || "",
            body: Buffer.concat(chunks),
          });
        });
      },
    );
    const onAbort = () => {
      req.destroy();
      reject(new Error("aborted"));
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener("abort", onAbort, { once: true });
    req.setTimeout(8_000, () => {
      req.destroy();
      reject(new Error("timeout"));
    });
    req.on("error", reject);
    req.on("close", () => signal.removeEventListener("abort", onAbort));
    req.end();
  });
}

function isPrivateV4(ip: string) {
  const parts = ip.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 192 && b === 0 && c === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateV6(ip: string) {
  if (ip === "::" || ip === "::1") return true;
  const first = Number.parseInt(ip.split(":")[0] || "0", 16);
  if (!Number.isFinite(first)) return true;
  if ((first & 0xfe00) === 0xfc00) return true;
  if ((first & 0xffc0) === 0xfe80) return true;
  if ((first & 0xff00) === 0xff00) return true;
  return false;
}
