import assert from "node:assert/strict";
import test from "node:test";

process.env.PGLITE_MEMORY = "1";
import { POST } from "../src/app/api/nova-chat/route.ts";
import { novaFallbackReply, novaSystemPrompt, stripMapIdea } from "../src/lib/novaPersona.ts";
import {
  appOpenedReply,
  bangkokDateReply,
  bangkokTimeReply,
  parseNovaCommand,
  zoneSwitchedReply,
} from "../src/lib/novaCommands.ts";
import { findWakeCommand } from "../src/lib/botVoice.ts";
import { cleanSpeechText } from "../src/lib/ttsText.ts";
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

function novaHeaders() {
  return {
    "content-type": "application/json",
    origin: "http://127.0.0.1",
    "sec-fetch-site": "same-origin",
  };
}

test("NOVA fallback talks casually and still remembers a name", () => {
  const hello = novaFallbackReply({
    botName: "NOVA",
    lang: "th",
    messages: [{ role: "user", content: "หวัดดี" }],
  });
  assert.ok(hello.reply.length < 80);
  assert.doesNotMatch(hello.reply, /3026|Quantum|ระบบประมวลผล|Tri-Core|แหล่งข้อมูลสด/);
  assert.doesNotMatch(hello.reply, /^[-*]\s/m);

  const bored = novaFallbackReply({
    botName: "NOVA",
    lang: "th",
    messages: [{ role: "user", content: "เบื่อจังทำไรดี" }],
  });
  assert.match(bored.reply, /เบื่อ|พัก|ทำ/);
  assert.ok(bored.reply.length < 180);

  const first = novaFallbackReply({
    botName: "NOVA",
    lang: "th",
    messages: [{ role: "user", content: "ฉันชื่อมิน ช่วยอธิบายแรงโน้มถ่วงหน่อย" }],
  });
  assert.match(first.reply, /แรงโน้มถ่วง|นิวตัน|ไอน์สไตน์/);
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

test("NOVA system prompt stays human and keeps zones separate", () => {
  const prompt = novaSystemPrompt({
    botName: "NOVA",
    lang: "th",
    mapContext: { fileName: "user-real-studio.rbxl", mapName: "เมืองอนาคต" },
  });
  assert.match(prompt, /warm, sharp friend/i);
  assert.match(prompt, /PhD-deep/);
  assert.match(prompt, /Siri-like 1 to 2 sentence/);
  assert.match(prompt, /MAP_IDEA/);
  assert.match(prompt, /user-real-studio\.rbxl/);
  assert.doesNotMatch(prompt, /Year 3026 Quantum Cognitive AI/);
});

test("speech chunks start short enough for quick Thai playback", () => {
  const chunks = splitSpeechChunks(
    "สวัสดีค่ะ ฉันคือ NOVA แรงโน้มถ่วงในชั้นนิวตันใช้ได้ดีเมื่อความเร็วต่ำ และในชั้นไอน์สไตน์คือความโค้งของกาลอวกาศ ซึ่งอธิบายได้ว่าทำไมแสงจึงเบนใกล้ดาวฤกษ์",
  );
  assert.ok(chunks.length >= 2);
  assert.ok(chunks.every((chunk) => chunk.length <= 180));
});

test("speech cleaner strips markdown, links, and symbols", () => {
  const spoken = cleanSpeechText("**หวัดดี** ดู [เอกสาร](https://create.roblox.com/docs) แล้ว `print(1)` ✨");
  assert.equal(spoken.includes("**"), false);
  assert.equal(spoken.includes("https://"), false);
  assert.equal(spoken.includes("`"), false);
  assert.match(spoken, /หวัดดี/);
  assert.match(spoken, /เอกสาร/);
});

test("nova-chat returns JSON fallback without an API key", async () => {
  const response = await POST(
    new Request("http://127.0.0.1/api/nova-chat", {
      method: "POST",
      headers: novaHeaders(),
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
  assert.match(data.reply || "", /Roblox|เซิร์ฟเวอร์|Workspace|Creator Hub/);
  assert.doesNotMatch(data.reply || "", /แหล่งข้อมูลสดจากเว็บ|ระบบประมวลผล|Tri-Core|รับทราบคำสั่ง|Documentation index|For Agents/);
  assert.ok((data.reply || "").length > 40);
  assert.ok(Array.isArray(data.sources));
  assert.match(data.googleSearchUrl || "", /^https:\/\/www\.google\.com\/search\?/);
});

test("nova-chat keeps casual Thai chat short and human", async () => {
  const response = await POST(
    new Request("http://127.0.0.1/api/nova-chat", {
      method: "POST",
      headers: novaHeaders(),
      body: JSON.stringify({
        botName: "NOVA",
        lang: "th",
        brain: "fusion",
        liveSearch: true,
        messages: [{ role: "user", content: "หวัดดี" }],
      }),
    }) as never,
  );
  const data = (await response.json()) as { reply?: string; sources?: unknown[] };
  assert.equal(response.status, 200);
  assert.ok((data.reply || "").length < 80);
  assert.doesNotMatch(data.reply || "", /3026|แหล่งข้อมูลสด|[-*]\s+\*\*/);
  assert.equal((data.sources || []).length, 0);
});

test("NOVA commands open apps, switch zones, and answer Bangkok time", () => {
  const discord = parseNovaCommand("เปิด Discord");
  assert.equal(discord?.type, "app");
  if (discord?.type === "app") {
    assert.equal(discord.app.protocol, "discord://");
    assert.equal(appOpenedReply(discord.app, "th"), "เปิด Discord ให้แล้วนะ");
  }
  assert.equal(parseNovaCommand("เปิด Roblox Studio")?.type, "app");
  assert.equal(parseNovaCommand("เปิด LINE")?.type, "app");
  assert.equal(parseNovaCommand("เปิด VS Code")?.type, "app");
  assert.equal(parseNovaCommand("เปิด Antigravity")?.type, "app");
  assert.equal(parseNovaCommand("เปิด Steam")?.type, "app");
  assert.equal(parseNovaCommand("เปิด TikTok LIVE Studio")?.type, "app");
  assert.equal(parseNovaCommand("เปิด Roblox")?.type, "app");
  assert.equal(parseNovaCommand("เปิด Grok Bot")?.type, "app");
  assert.equal(parseNovaCommand("เปิด Blender"), null);
  assert.equal(parseNovaCommand("เปิดเครื่องคิดเลข"), null);
  assert.equal(parseNovaCommand("ปิด Discord"), null);
  assert.equal(parseNovaCommand("คอมเปิดอะไรอยู่บ้าง"), null);
  assert.equal(parseNovaCommand("ปิดเสียงคอม"), null);
  assert.equal(parseNovaCommand("ล็อกหน้าจอคอม"), null);
  const studio = parseNovaCommand("เปิด Roblox Studio");
  const player = parseNovaCommand("เปิด Roblox");
  assert.equal(studio?.type === "app" ? studio.app.id : "", "roblox-studio");
  assert.equal(player?.type === "app" ? player.app.id : "", "roblox-player");
  assert.deepEqual(parseNovaCommand("ไปโซนสร้างแมพ"), { type: "zone", zone: "map" });
  assert.deepEqual(parseNovaCommand("เปิดหน้าแอป"), { type: "zone", zone: "apps" });
  assert.equal(zoneSwitchedReply("map", "th"), "ไปโซนสร้างแมพให้แล้วนะ");
  assert.equal(parseNovaCommand("กี่โมงแล้ว")?.type, "time");
  assert.equal(parseNovaCommand("วันนี้วันอะไร")?.type, "date");
  assert.match(bangkokTimeReply("th", new Date("2026-12-25T07:53:00Z")), /14:53/);
  assert.match(bangkokDateReply("th", new Date("2026-12-25T07:53:00Z")), /วันศุกร์|25/);
  assert.equal(parseNovaCommand("ค้นหา อากาศกรุงเทพ")?.type, "search");
  assert.equal(findWakeCommand("หวัดดี NOVA เปิด Discord", "NOVA"), "เปิด discord");
  assert.equal(findWakeCommand("Hey NOVA", "NOVA"), "");
});

test("nova-chat answers live Bangkok time without searching", async () => {
  const response = await POST(
    new Request("http://127.0.0.1/api/nova-chat", {
      method: "POST",
      headers: novaHeaders(),
      body: JSON.stringify({
        botName: "NOVA",
        lang: "th",
        brain: "fusion",
        liveSearch: true,
        messages: [{ role: "user", content: "กี่โมงแล้ว" }],
      }),
    }) as never,
  );
  const data = (await response.json()) as { reply?: string; sources?: unknown[] };
  assert.equal(response.status, 200);
  assert.match(data.reply || "", /ตอนนี้ .+ ตามเวลาไทย/);
  assert.equal((data.sources || []).length, 0);
});

test("live search helpers keep only safe source links", () => {
  assert.equal(needsLiveSearch("สวัสดี", "fusion", true), false);
  assert.equal(needsLiveSearch("เบื่อจังทำไรดี", "fusion", true), false);
  assert.equal(needsLiveSearch("อยากทำแมพแนวไซเบอร์พังก์", "fusion", true), false);
  assert.equal(needsLiveSearch("อธิบายเอกสาร Roblox Studio ล่าสุด", "fusion", true), true);
  assert.equal(needsLiveSearch("อากาศวันนี้กรุงเทพ", "fusion", true), true);
  assert.equal(needsLiveSearch("กี่โมงแล้ว", "fusion", true), false);
  assert.equal(safeHttpUrl("javascript:alert(1)"), "");
  assert.equal(safeHttpUrl("http://127.0.0.1/"), "");
  assert.equal(safeHttpUrl("http://localhost/admin"), "");
  assert.equal(safeHttpUrl("http://192.168.0.8/"), "");
  assert.equal(safeHttpUrl("http://10.0.0.4/"), "");
  assert.equal(safeHttpUrl("https://create.roblox.com/docs"), "https://create.roblox.com/docs");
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
  let pinned = false;
  try {
    const { resolvePublicHost } = await import("../src/lib/netGuard.ts");
    await resolvePublicHost("create.roblox.com");
    pinned = true;
  } catch {
    pinned = false;
  }
  if (pinned) {
    assert.ok(deep.sources.some((source) => (source.excerpt || "").length > 80));
  }
});
