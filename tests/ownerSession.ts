process.env.PGLITE_MEMORY = "1";

import { POST as ownerPost } from "../src/app/api/auth/owner/route.ts";
import { resetOwnerStore } from "../src/lib/ownerAuth.ts";
import { resetPcLinkStore } from "../src/lib/pcLink.ts";

export const OWNER_PASSWORD = "owner-pass-ok";
process.env.OWNER_PASSCODE = OWNER_PASSWORD;

export function sameOriginHeaders(extra: Record<string, string> = {}) {
  return {
    "Content-Type": "application/json",
    "sec-fetch-site": "same-origin",
    ...extra,
  };
}

export async function resetOwnerAndPcLink() {
  await resetOwnerStore();
  await resetPcLinkStore();
}

export async function loginOwnerCookie(password = OWNER_PASSWORD) {
  const response = await ownerPost(
    new Request("https://studio-flow.apps.grok.bot/api/auth/owner", {
      method: "POST",
      headers: sameOriginHeaders(),
      body: JSON.stringify({ password }),
    }),
  );
  const cookie = response.headers.get("set-cookie") || "";
  return { response, cookie: cookie.split(";")[0] || "" };
}
