import assert from "node:assert/strict";
import test from "node:test";
import { POST } from "../src/app/api/nova-chat/route.ts";
import { novaFallbackReply, novaSystemPrompt, stripMapIdea } from "../src/lib/novaPersona.ts";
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
        messages: [{ role: "user", content: "อธิบายสถาปัตยกรรม Roblox Studio ให้หน่อย" }],
      }),
    }) as never,
  );
  assert.equal(response.headers.get("content-type")?.includes("application/json"), true);
  const data = (await response.json()) as { reply?: string; source?: string };
  assert.equal(response.status, 200);
  assert.equal(data.source, "fallback");
  assert.match(data.reply || "", /Roblox|เซิร์ฟเวอร์|Workspace/);
  assert.ok((data.reply || "").length > 120);
});
