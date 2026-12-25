import assert from "node:assert/strict";
import test from "node:test";
import { POST } from "../src/app/api/analyze-reference/route.ts";
import { assembleArtifacts } from "../src/lib/pipeline.ts";
import {
  analyzePixels,
  applyReference,
  blueprintFromText,
  deriveMapName,
  normalizeReferenceFocus,
  oembedEndpoint,
  parseOpenGraph,
} from "../src/lib/reference.ts";
import { fetchPublicUrl } from "../src/lib/referenceFetch.ts";
import { buildMap } from "../src/lib/maps.ts";
import { expandBrief, validateAgentOutput } from "../src/lib/watchdog.ts";
import { demoOutput } from "../src/lib/pipeline.ts";
import { AGENT_ORDER } from "../src/lib/catalog.ts";

test("derives a map name from a reference title when the user leaves the name blank", () => {
  assert.equal(deriveMapName({ title: "Neon Rooftop Obby | clip", blueprint: null }), "Neon Rooftop Obby");
  assert.equal(deriveMapName({ blueprint: blueprintFromText("plain photo", ["#ff3366"]) }), "แมพอ้างอิง");
  assert.equal(deriveMapName({ mapName: "เมืองอนาคต", title: "ignored" }), "เมืองอนาคต");
  assert.match(expandBrief("", "", "th", "อ้างอิงภาพ: cyber neon"), /อ้างอิงภาพ/);
});

test("reads TikTok and YouTube oEmbed endpoints and OpenGraph tags", () => {
  assert.equal(oembedEndpoint("https://www.tiktok.com/@studio/video/1")?.kind, "tiktok");
  assert.match(oembedEndpoint("https://youtu.be/abc123")?.endpoint || "", /youtube.com\/oembed/);
  const meta = parseOpenGraph(`<html><head>
    <meta property="og:title" content="Lava Temple Run">
    <meta property="og:description" content="night lava obby">
    <meta property="og:image" content="https://cdn.example/thumb.jpg">
  </head></html>`);
  assert.equal(meta.title, "Lava Temple Run");
  assert.equal(meta.image, "https://cdn.example/thumb.jpg");
});

test("extracts a dominant palette and builds a keyword blueprint", () => {
  const rgba = new Uint8ClampedArray(4 * 4 * 4);
  for (let i = 0; i < 16; i += 1) {
    rgba[i * 4] = 255;
    rgba[i * 4 + 1] = 51;
    rgba[i * 4 + 2] = 102;
    rgba[i * 4 + 3] = 255;
  }
  const look = analyzePixels(rgba, 4, 4);
  assert.equal(look.palette[0], "#ff3366");
  const blueprint = blueprintFromText("neon cyber city at night #obby", look.palette);
  assert.equal(blueprint.style, "cyber neon");
  assert.equal(blueprint.timeOfDay, "night");
  assert.ok(blueprint.landmarks.includes("NeonTower"));
  assert.equal(blueprintFromText("plain photo", look.palette).landmarks.includes("Landmark"), false);
});

test("applies the reference palette to the generated map and packaged lighting", () => {
  const blueprint = blueprintFromText("neon cyber city", ["#ff3366", "#112233", "#44ffaa"]);
  const map = applyReference(buildMap("fantasy", "RefMap"), blueprint);
  assert.ok(map.parts.some((part) => part.color.toLowerCase() === "#ff3366"));
  assert.equal(map.clockTime, 0);
  const bundle = assembleArtifacts("reference only", "th", {}, undefined, undefined, "RefMap", blueprint);
  assert.ok(bundle.map.parts.some((part) => part.color.toLowerCase() === "#ff3366"));
  assert.match(bundle.vfxScript, /ClockTime = 0/);
});

test("demo roles that design the map mention the reference blueprint", () => {
  const reference = blueprintFromText("neon cyber city", ["#ff3366", "#112233"]);
  const handoff: Record<string, unknown> = { mapName: "เมืองนีออน", reference };
  for (const agent of AGENT_ORDER) {
    const output = demoOutput(agent, "อ้างอิงภาพ", "th", handoff);
    const check = validateAgentOutput(agent, output, { reference });
    assert.equal(check.ok, true, `${agent}: ${check.reasons.join(", ")}`);
    Object.assign(handoff, output.json, { reference, mapName: "เมืองนีออน" });
  }
});

test("blank reference focus recreates the full scene and a chosen focus narrows the build", () => {
  const blank = normalizeReferenceFocus();
  assert.equal(blank.full, true);
  assert.equal(blank.label, "เอาทั้งฉาก");
  const focused = normalizeReferenceFocus("เอาแค่ตึกตรงกลาง", ["โครงสร้าง/ตึก"]);
  assert.equal(focused.full, false);
  assert.equal(focused.structure, true);
  assert.equal(focused.palette, false);
  assert.equal(focused.animation, false);

  const blueprint = blueprintFromText("neon cyber city", ["#ff3366", "#112233", "#44ffaa"]);
  const base = buildMap("fantasy", "RefMap");
  const paletteOnly = applyReference(base, blueprint, normalizeReferenceFocus("", ["โทนสีและแสง"]));
  assert.ok(paletteOnly.parts.some((part) => part.color.toLowerCase() === "#ff3366"));
  assert.equal(paletteOnly.parts.some((part) => part.id.startsWith("ref-")), false);

  const animationOnly = applyReference(base, blueprint, normalizeReferenceFocus("", ["แอนิเมชั่น/ท่าทาง"]));
  assert.equal(animationOnly.parts[0]?.color, base.parts[0]?.color);
  assert.equal(animationOnly.parts.some((part) => part.id.startsWith("ref-")), false);

  const paletteBundle = assembleArtifacts("reference only", "th", {}, undefined, undefined, "RefMap", blueprint, normalizeReferenceFocus("", ["โทนสีและแสง"]));
  assert.ok(paletteBundle.map.parts.some((part) => part.color.toLowerCase() === "#ff3366"));
  assert.equal(paletteBundle.map.parts.some((part) => part.id.startsWith("ref-")), false);

  const bundle = assembleArtifacts("reference only", "th", {}, undefined, undefined, "RefMap", blueprint, focused);
  assert.ok(bundle.map.parts.some((part) => part.id.startsWith("ref-")));
  const output = demoOutput("animator", "อ้างอิงภาพ", "th", {
    mapName: "เมืองนีออน",
    reference: blueprint,
    referenceFocus: focused.label,
  });
  assert.match(output.summary, /โครงสร้าง\/ตึก|เอาแค่ตึกตรงกลาง/);
});

test("analyze-reference rejects a private link without crashing", async () => {
  await assert.rejects(() => fetchPublicUrl("http://127.0.0.1/secret"), /private_address_blocked|local_endpoint|invalid_url|host_not_allowed/);
  await assert.rejects(() => fetchPublicUrl("https://example.com/"), /host_not_allowed|private_address_blocked/);
  const response = await POST(
    new Request("http://localhost/api/analyze-reference", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost",
        "sec-fetch-site": "same-origin",
      },
      body: JSON.stringify({ url: "http://127.0.0.1/private-video", referenceFocus: "โทนสีและแสง" }),
    }) as never,
  );
  assert.equal(response.status, 200);
  const data = (await response.json()) as { blocked?: boolean; note?: string; referenceFocus?: string; blueprint?: { summaryTh?: string } };
  assert.equal(data.blocked, true);
  assert.match(data.note || "", /แนบภาพหน้าจอ/);
  assert.equal(data.referenceFocus, "โทนสีและแสง");
  assert.ok(data.blueprint?.summaryTh);
});
