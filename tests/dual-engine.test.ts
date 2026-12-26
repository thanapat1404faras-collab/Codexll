import assert from "node:assert/strict";
import test from "node:test";
import { assembleArtifacts } from "../src/lib/pipeline.ts";
import { DUAL_STAGES, demoCompanionJson, resolveLaneProvider } from "../src/lib/dualEngine.ts";
import { defaultSettings } from "../src/lib/catalog.ts";
import { mergeRobloxFile } from "../src/lib/robloxFileClient.ts";

test("every build stage has a Grok lane and a Codex lane", () => {
  assert.equal(DUAL_STAGES.length, 6);
  for (const stage of DUAL_STAGES) {
    assert.ok(stage.grok.length || stage.grokActionTh);
    assert.ok(stage.codex.length || stage.codexActionTh);
    assert.match(demoCompanionJson(stage, "grok", "TestMap").summary, /Grok/);
    assert.match(demoCompanionJson(stage, "codex", "TestMap").summary, /Codex/);
  }
});

test("max-performance lanes stay on demo until keys exist", () => {
  const settings = defaultSettings();
  assert.equal(resolveLaneProvider(settings, "grok").provider, "demo");
  assert.equal(resolveLaneProvider(settings, "codex").provider, "demo");
});

test("assembled maps pass pre-merge QA and keep modular Luau parents", () => {
  const bundle = assembleArtifacts("เมืองอนาคต", "th", {}, undefined, undefined, "เมืองอนาคต");
  assert.equal(bundle.qa.ok, true, bundle.qa.issues.join(" · "));
  assert.ok(bundle.map.parts.length > 20);
  assert.ok(bundle.scripts.some((script) => script.name === "MapBootstrap" && script.parent === "ServerScriptService"));
  assert.ok(bundle.scripts.some((script) => script.name === "MapConfig" && script.parent === "ReplicatedStorage"));
  assert.ok(bundle.scripts.some((script) => script.name === "ClientAmbience" && script.parent === "StarterPlayerScripts"));
  assert.match(bundle.vfxScript, /Atmosphere/);
  assert.match(bundle.vfxScript, /BloomEffect/);
  assert.match(bundle.blenderScript, /Blender 5\.3/);
});

test("xml merge writes LocalScripts into StarterPlayerScripts", () => {
  const bundle = assembleArtifacts("เมืองอนาคต", "th", {}, undefined, undefined, "เมืองอนาคต");
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<roblox version="4">
  <Item class="Workspace" referent="RBX0"><Properties><string name="Name">Workspace</string></Properties></Item>
  <Item class="ServerScriptService" referent="RBX1"><Properties><string name="Name">ServerScriptService</string></Properties></Item>
</roblox>`;
  const merged = mergeRobloxFile(new TextEncoder().encode(xml), "place.rbxlx", bundle, "เมืองอนาคต");
  const text = new TextDecoder().decode(merged.bytes);
  assert.match(text, /StarterPlayerScripts/);
  assert.match(text, /ClientAmbience/);
  assert.match(text, /AI_Bloom/);
  assert.match(text, /AI_Atmosphere/);
});
