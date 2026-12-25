import assert from "node:assert/strict";
import test from "node:test";

process.env.PGLITE_MEMORY = "1";
import { GET, POST, DELETE } from "../src/app/api/auth/owner/route.ts";
import { POST as pair } from "../src/app/api/pc-link/pair/route.ts";
import { sql } from "../src/lib/db.ts";
import { OWNER_PASSWORD, loginOwnerCookie, resetOwnerAndPcLink, sameOriginHeaders } from "./ownerSession.ts";

test("owner auth never lets a visitor claim the passcode", async () => {
  await resetOwnerAndPcLink();
  const previous = process.env.OWNER_PASSCODE;
  delete process.env.OWNER_PASSCODE;

  const before = await GET(new Request("https://studio-flow.apps.grok.bot/api/auth/owner"));
  assert.deepEqual(await before.json(), { configured: false, authenticated: false });

  const claim = await POST(
    new Request("https://studio-flow.apps.grok.bot/api/auth/owner", {
      method: "POST",
      headers: sameOriginHeaders(),
      body: JSON.stringify({ password: OWNER_PASSWORD }),
    }),
  );
  assert.equal(claim.status, 503);
  assert.equal(((await claim.json()) as { error?: string }).error, "owner_passcode_not_configured");
  assert.equal(claim.headers.get("set-cookie"), null);

  const lockedPair = await pair(
    new Request("https://studio-flow.apps.grok.bot/api/pc-link/pair", {
      method: "POST",
      headers: sameOriginHeaders(),
      body: JSON.stringify({ issueToken: true }),
    }),
  );
  assert.equal(lockedPair.status, 503);

  const rows = await sql<{ n: string | number }>("select count(*) as n from owner_credentials");
  assert.equal(Number(rows[0]?.n || 0), 0);

  process.env.OWNER_PASSCODE = previous || OWNER_PASSWORD;
});

test("owner auth checks OWNER_PASSCODE and issues a signed cookie", async () => {
  await resetOwnerAndPcLink();
  process.env.OWNER_PASSCODE = OWNER_PASSWORD;

  const before = await GET(new Request("https://studio-flow.apps.grok.bot/api/auth/owner"));
  assert.deepEqual(await before.json(), { configured: true, authenticated: false });

  const cross = await POST(
    new Request("https://studio-flow.apps.grok.bot/api/auth/owner", {
      method: "POST",
      headers: { "Content-Type": "application/json", "sec-fetch-site": "cross-site" },
      body: JSON.stringify({ password: OWNER_PASSWORD }),
    }),
  );
  assert.equal(cross.status, 403);

  const created = await loginOwnerCookie();
  assert.equal(created.response.status, 200);
  assert.match(created.cookie, /^aetherforge_owner=/);
  const setCookie = created.response.headers.get("set-cookie") || "";
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);
  assert.match(setCookie, /Path=\//i);
  assert.match(setCookie, /Secure/i);

  const rows = await sql<{ n: string | number }>("select count(*) as n from owner_credentials");
  assert.equal(Number(rows[0]?.n || 0), 0);

  const authed = await GET(
    new Request("https://studio-flow.apps.grok.bot/api/auth/owner", {
      headers: { cookie: created.cookie },
    }),
  );
  assert.deepEqual(await authed.json(), { configured: true, authenticated: true });

  const wrong = await POST(
    new Request("https://studio-flow.apps.grok.bot/api/auth/owner", {
      method: "POST",
      headers: sameOriginHeaders(),
      body: JSON.stringify({ password: "wrong-pass" }),
    }),
  );
  assert.equal(wrong.status, 401);

  const logout = await DELETE(
    new Request("https://studio-flow.apps.grok.bot/api/auth/owner", {
      method: "DELETE",
      headers: sameOriginHeaders({ cookie: created.cookie }),
    }),
  );
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get("set-cookie") || "", /Max-Age=0/);

  const after = await GET(new Request("https://studio-flow.apps.grok.bot/api/auth/owner"));
  assert.deepEqual(await after.json(), { configured: true, authenticated: false });
});
