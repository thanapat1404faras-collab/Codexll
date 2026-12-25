import assert from "node:assert/strict";
import test from "node:test";

process.env.PGLITE_MEMORY = "1";
import { GET, POST, DELETE } from "../src/app/api/auth/owner/route.ts";
import { sql } from "../src/lib/db.ts";
import { OWNER_PASSWORD, loginOwnerCookie, resetOwnerAndPcLink, sameOriginHeaders } from "./ownerSession.ts";

test("owner auth configures a hashed passcode and issues a signed cookie", async () => {
  await resetOwnerAndPcLink();

  const before = await GET(new Request("https://studio-flow.apps.grok.bot/api/auth/owner"));
  assert.deepEqual(await before.json(), { configured: false, authenticated: false });

  const short = await POST(
    new Request("https://studio-flow.apps.grok.bot/api/auth/owner", {
      method: "POST",
      headers: sameOriginHeaders(),
      body: JSON.stringify({ password: "short" }),
    }),
  );
  assert.equal(short.status, 400);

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

  const rows = await sql<{ password_hash: string }>("select password_hash from owner_credentials where id = 1");
  assert.match(rows[0]?.password_hash || "", /^[a-f0-9]{32}:[a-f0-9]{128}$/);
  assert.equal((rows[0]?.password_hash || "").includes(OWNER_PASSWORD), false);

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
