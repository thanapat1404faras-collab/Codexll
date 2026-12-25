import assert from "node:assert/strict";
import test from "node:test";

process.env.PGLITE_MEMORY = "1";
import { POST } from "../src/app/api/research-ai/route.ts";
import { loginOwnerCookie, resetOwnerAndPcLink, sameOriginHeaders } from "./ownerSession.ts";
import { DIVISIONS, FORGE_UNITS } from "../src/lib/enterprise.ts";
import { parseNovaCommand, zoneSwitchedReply } from "../src/lib/novaCommands.ts";
import { executiveResearchAnswer, plainResearchText, queryBreakdown, superviseResearchAnswer } from "../src/lib/researchAnswer.ts";
import { tidySnippet } from "../src/lib/researchServer.ts";
import { looksFaultyReply, makeReplacement } from "../src/lib/zeroError.ts";

test("enterprise directory keeps four separated divisions and forge units", () => {
  assert.equal(DIVISIONS.length, 4);
  assert.deepEqual(
    DIVISIONS.map((item) => item.id),
    ["map", "nova", "research", "apps"],
  );
  assert.equal(FORGE_UNITS.length, 7);
  assert.equal(FORGE_UNITS[1]?.titleEn, "Blender 5.3 3D Sculptor");
});

test("zero-error supervisor replaces a faulty research agent", () => {
  assert.equal(looksFaultyReply(""), "empty");
  assert.equal(looksFaultyReply("ขอโทษ ทำไม่ได้"), "refusal");
  const entry = makeReplacement({ division: "research", role: "Research", generation: 1, reason: "refusal" });
  assert.match(entry.terminated, /TERMINATED/);
  assert.match(entry.replacement, /ACTIVE/);
  const supervised = superviseResearchAnswer("Roblox Studio", [], "th", "ขอโทษ ทำไม่ได้");
  assert.equal(supervised.audit.length, 1);
  assert.match(supervised.reply, /ยังไม่เจอแหล่ง|Roblox/);
  assert.equal(queryBreakdown("อากาศกรุงเทพ").length >= 2, true);
  assert.match(executiveResearchAnswer("test", [], "en"), /No verified sources/);
  assert.equal(plainResearchText("# Title [Get Studio](/docs) **bold**"), "Title Get Studio bold");
  assert.match(
    executiveResearchAnswer(
      "Roblox",
      [{ title: "Docs", url: "https://create.roblox.com/docs", snippet: `${"Roblox Studio is free to use and has everything you need to start publishing creations. ".repeat(8)}` }],
      "en",
    ),
    /…$/,
  );
  assert.doesNotMatch(
    executiveResearchAnswer("Roblox", [{ title: "Docs", url: "https://create.roblox.com/docs", snippet: "# Roblox Studio [Get Studio](/docs) is free" }], "th"),
    /#|\[Get Studio\]/,
  );
  assert.equal(tidySnippet("es. Get Studio Build, script, test, and publish"), "Get Studio Build, script, test, and");
  assert.match(tidySnippet("dows 10 macOS 10.14 Windows 11 macOS 14+ extra"), /^10 macOS/);
});

test("NOVA can switch to the research division", () => {
  assert.deepEqual(parseNovaCommand("ไปแผนกค้นหาข้อมูล"), { type: "zone", zone: "research" });
  assert.equal(zoneSwitchedReply("research", "th"), "ไปแผนกค้นหาข้อมูลให้แล้วนะ");
});

test("research-ai returns JSON sources and an executive answer", async () => {
  await resetOwnerAndPcLink();
  const owner = await loginOwnerCookie();
  const response = await POST(
    new Request("http://127.0.0.1/api/research-ai", {
      method: "POST",
      headers: sameOriginHeaders({ cookie: owner.cookie }),
      body: JSON.stringify({ query: "Roblox Studio documentation", lang: "th" }),
    }) as never,
  );
  assert.equal(response.headers.get("content-type")?.includes("application/json"), true);
  assert.equal(response.status, 200);
  const data = (await response.json()) as { reply?: string; sources?: { url?: string }[]; breakdown?: string[]; division?: string };
  assert.equal(data.division, "research");
  assert.ok((data.reply || "").length > 8);
  assert.ok(Array.isArray(data.breakdown) && data.breakdown.length > 0);
  assert.ok(Array.isArray(data.sources));
});
