import assert from "node:assert/strict";
import test from "node:test";
import { POST } from "../src/app/api/nova-chat/route.ts";
import { novaFallbackReply, novaSystemPrompt, stripMapIdea } from "../src/lib/novaPersona.ts";
import {
  deepWebSearch,
  extractReadableText,
  extractUserUrls,
  liveWebSearch,
  needsLiveSearch,
  parseBingRss,
  parseGoogleCse,
  parseSerper,
  safeHttpUrl,
  searchQueryFromUser,
} from "../src/lib/novaSearch.ts";
import { splitSpeechChunks } from "../src/lib/ttsText.ts";

test("NOVA fallback remembers a name and answers in Thai beyond a one-liner", () => {
  const first = novaFallbackReply({
    botName: "NOVA",
    lang: "th",
    messages: [{ role: "user", content: "ฉันชื่อมิน ช่วยอธิบายแรงโน้มถ่วงหน่อย" }],
  });
  assert.match(first.reply, /แรงโน้มถ่วง|นิวตัน|ไอน์สไตน์/);
  assert.ok(first.reply.length > 180);
  assert.equal(first.mapIdea, null);

  const second = novaFallbackReply({
    botName: "NOVA",
    lang: "th",
    messages: [
      { role: "user", content: "ฉันชื่อมิน ช่วยอธิบายแรงโน้มถ่วงหน่อย" },
      { role: "assistant", content: first.reply },
      { role: "user", content: "จำได้ไหมว่าฉันชื่ออะไร" },
    ],
  });
  assert.match(second.reply, /มิน/);
  assert.ok(second.reply.length > 80);
});

test("NOVA fallback proposes a transferable map idea", () => {
  const result = novaFallbackReply({
    botName: "NOVA",
    lang: "th",
    messages: [{ role: "user", content: "ช่วยคิดแนวคิดแมพเมืองอนาคตให้หน่อย" }],
  });
  assert.ok(result.mapIdea);
  assert.match(result.mapIdea?.name || "", /นีออน|อนาคต|เมือง/);
  assert.match(result.reply, /MAP_IDEA:/);
  assert.doesNotMatch(stripMapIdea(result.reply), /MAP_IDEA:/);
});

test("NOVA system prompt is Year 3026 and keeps zones separate", () => {
  const prompt = novaSystemPrompt({
    botName: "NOVA",
    lang: "th",
    mapContext: { fileName: "user-real-studio.rbxl", mapName: "เมืองอนาคต" },
  });
  assert.match(prompt, /3026/);
  assert.match(prompt, /PhD|scientist/i);
  assert.match(prompt, /MAP_IDEA/);
  assert.match(prompt, /user-real-studio\.rbxl/);
});

test("speech chunks start short enough for quick Thai playback", () => {
  const chunks = splitSpeechChunks(
    "สวัสดีค่ะ ฉันคือ NOVA แรงโน้มถ่วงในชั้นนิวตันใช้ได้ดีเมื่อความเร็วต่ำ และในชั้นไอน์สไตน์คือความโค้งของกาลอวกาศ ซึ่งอธิบายได้ว่าทำไมแสงจึงเบนใกล้ดาวฤกษ์",
  );
  assert.ok(chunks.length >= 2);
  assert.ok(chunks.every((chunk) => chunk.length <= 180));
});

test("nova-chat returns JSON fallback without an API key", async () => {
  const response = await POST(
    new Request("http://127.0.0.1/api/nova-chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        botName: "NOVA",
        lang: "th",
        brain: "fusion",
        liveSearch: true,
        messages: [{ role: "user", content: "อธิบายสถาปัตยกรรม Roblox Studio ให้หน่อย" }],
      }),
    }) as never,
  );
  assert.equal(response.headers.get("content-type")?.includes("application/json"), true);
  const data = (await response.json()) as { reply?: string; source?: string; sources?: { url?: string }[]; googleSearchUrl?: string };
  assert.equal(response.status, 200);
  assert.equal(data.source, "fallback");
  assert.match(data.reply || "", /Roblox|เซิร์ฟเวอร์|Workspace/);
  assert.ok((data.reply || "").length > 120);
  assert.ok(Array.isArray(data.sources));
  assert.match(data.googleSearchUrl || "", /^https:\/\/www\.google\.com\/search\?/);
});

test("live search helpers keep only safe source links", () => {
  assert.equal(needsLiveSearch("สวัสดี", "fusion", true), false);
  assert.equal(needsLiveSearch("อธิบายเอกสาร Roblox Studio ล่าสุด", "fusion", true), true);
  assert.equal(safeHttpUrl("javascript:alert(1)"), "");
  assert.deepEqual(extractUserUrls("อ่าน https://create.roblox.com/docs/studio/setup ให้หน่อย"), [
    "https://create.roblox.com/docs/studio/setup",
  ]);
  assert.match(extractReadableText("<html><head><title>Docs</title><style>x{}</style></head><body><script>alert(1)</script><p>Roblox Studio setup</p></body></html>").text, /Roblox Studio setup/);
  assert.equal(parseGoogleCse({ items: [{ title: "Hub", link: "https://create.roblox.com/", snippet: "Docs" }] })[0]?.url, "https://create.roblox.com/");
  assert.equal(parseSerper({ organic: [{ title: "Hub", link: "https://create.roblox.com/docs", snippet: "Docs" }] })[0]?.title, "Hub");
  const sources = parseBingRss(`
    <rss><channel>
      <item><title>Roblox Creator Hub</title><link>https://create.roblox.com/</link><description>Docs</description></item>
      <item><title>Bad</title><link>javascript:alert(1)</link><description>Nope</description></item>
    </channel></rss>
  `);
  assert.equal(sources.length, 1);
  assert.equal(sources[0]?.url, "https://create.roblox.com/");
});

test("live web search returns real source links", async () => {
  assert.match(searchQueryFromUser("อธิบายเอกสาร Roblox Studio ล่าสุดให้หน่อย"), /Roblox Studio/);
  assert.match(searchQueryFromUser("อธิบายเอกสาร Roblox Studio ล่าสุดให้หน่อย"), /เอกสาร/);
  const sources = await liveWebSearch("อธิบายเอกสาร Roblox Studio ล่าสุดให้หน่อย");
  assert.ok(sources.length > 0);
  assert.ok(sources.every((source) => source.url.startsWith("http")));
  assert.ok(sources.some((source) => /roblox/i.test(`${source.title} ${source.url} ${source.snippet}`)));
  const deep = await deepWebSearch("อ่านเอกสารที่ https://create.roblox.com/docs/studio/setup");
  assert.match(deep.googleSearchUrl, /^https:\/\/www\.google\.com\/search\?/);
  assert.ok(deep.sources.some((source) => /create\.roblox\.com/i.test(source.url)));
  assert.ok(deep.sources.some((source) => (source.excerpt || "").length > 80));
});
