import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { sql } from "./db";
import { allowClientRequest } from "./netGuard";
import { privateJson } from "./requireViewer";

export const OWNER_COOKIE = "aetherforge_owner";
const SESSION_MS = 1000 * 60 * 60 * 24 * 30;
const MIN_PASSCODE_LENGTH = 8;

type SecretRow = { secret: string };

export type OwnerStatus = {
  configured: boolean;
  authenticated: boolean;
};

function cookieSecure(req: Request) {
  const proto = (req.headers.get("x-forwarded-proto") || new URL(req.url).protocol.replace(":", "")).split(",")[0]?.trim();
  if (proto === "https") return true;
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || new URL(req.url).host)
    .split(",")[0]
    ?.trim()
    .toLowerCase();
  const local = Boolean(host && (host.startsWith("127.0.0.1") || host.startsWith("localhost") || host.startsWith("[::1]")));
  return !local;
}

export function ownerCookie(value: string, req: Request, maxAgeSec: number) {
  const secure = cookieSecure(req) ? "; Secure" : "";
  return `${OWNER_COOKIE}=${encodeURIComponent(value)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSec}${secure}`;
}

export function clearOwnerCookie(req: Request) {
  return ownerCookie("", req, 0);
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

export function readCookie(req: Request, name: string) {
  const raw = req.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf("=");
    const key = eq >= 0 ? trimmed.slice(0, eq) : trimmed;
    if (key !== name) continue;
    const value = eq >= 0 ? trimmed.slice(eq + 1) : "";
    try {
      return decodeURIComponent(value).trim();
    } catch {
      return value.trim();
    }
  }
  return "";
}

export function ownerPasscodeConfigured() {
  return ownerPasscodeValue().length >= MIN_PASSCODE_LENGTH;
}

function ownerPasscodeValue() {
  return String(process.env.OWNER_PASSCODE || "").trim();
}

function sha256(value: string) {
  return createHash("sha256").update(value).digest();
}

function passcodesMatch(submitted: string, expected: string) {
  const left = sha256(submitted);
  const right = sha256(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

async function signingSecret() {
  const fromEnv = String(process.env.SESSION_SECRET || "").trim();
  if (fromEnv.length >= 32) return fromEnv;
  const existing = await sql<SecretRow>("select secret from app_secrets where id = $1", ["owner-session"]);
  if (existing[0]?.secret) return existing[0].secret;
  const secret = randomBytes(32).toString("hex");
  await sql(
    `insert into app_secrets (id, secret) values ($1, $2)
     on conflict (id) do nothing`,
    ["owner-session", secret],
  );
  const again = await sql<SecretRow>("select secret from app_secrets where id = $1", ["owner-session"]);
  return again[0]?.secret || secret;
}

function signSession(secret: string, exp: number, nonce: string) {
  return createHmac("sha256", secret).update(`v1.${exp}.${nonce}`).digest("hex");
}

export async function mintOwnerSession() {
  const secret = await signingSecret();
  const exp = Date.now() + SESSION_MS;
  const nonce = randomBytes(16).toString("hex");
  const sig = signSession(secret, exp, nonce);
  return `v1.${exp}.${nonce}.${sig}`;
}

export async function ownerSessionValid(token: string) {
  const parts = String(token || "").split(".");
  if (parts.length !== 4 || parts[0] !== "v1") return false;
  const exp = Number(parts[1]);
  const nonce = parts[2] || "";
  const sig = parts[3] || "";
  if (!Number.isFinite(exp) || exp < Date.now() || !/^[a-f0-9]{32}$/.test(nonce) || !/^[a-f0-9]{64}$/.test(sig)) {
    return false;
  }
  const secret = await signingSecret();
  const expected = signSession(secret, exp, nonce);
  const left = Buffer.from(sig, "hex");
  const right = Buffer.from(expected, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function readOwnerStatus(req: Request): Promise<OwnerStatus> {
  const configured = ownerPasscodeConfigured();
  const authenticated = configured && (await ownerSessionValid(readCookie(req, OWNER_COOKIE)));
  return { configured, authenticated };
}

export async function requireOwner(req: Request) {
  if (!ownerPasscodeConfigured()) {
    return privateJson({ error: "owner_passcode_not_configured", configured: false, authenticated: false }, 503);
  }
  const status = await readOwnerStatus(req);
  if (status.authenticated) return null;
  return privateJson({ error: "unauthorized", configured: true, authenticated: false }, 401);
}

export function verifyOwnerPasscode(password: string) {
  if (!ownerPasscodeConfigured()) throw new Error("owner_passcode_not_configured");
  const clean = String(password || "");
  if (!passcodesMatch(clean, ownerPasscodeValue())) throw new Error("invalid_password");
}

export function ownerRateLimit(req: Request) {
  if (allowClientRequest(req, "owner-auth", 5)) return null;
  return privateJson({ error: "rate_limited" }, 429);
}

export async function resetOwnerStore() {
  await sql("delete from owner_credentials");
  await sql("delete from app_secrets where id = $1", ["owner-session"]);
}
