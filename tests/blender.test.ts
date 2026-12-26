import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { blenderBatName, blenderPlaceholders, blenderScriptName, buildBlenderBat, buildBlenderScript, designHeroModels } from "../src/lib/blender.ts";
import { assembleArtifacts, demoOutput } from "../src/lib/pipeline.ts";
import { validateAgentOutput } from "../src/lib/watchdog.ts";
import { buildMap } from "../src/lib/maps.ts";

test("Grok artist design includes stud dimensions and PBR values", () => {
  const output = demoOutput("artist", "เมืองอนาคต", "th", { mapName: "เมืองอนาคต" });
  const models = output.json.models as { sizeStuds?: number[]; roughness?: number; metallic?: number; emission?: string }[];
  assert.ok(Array.isArray(models) && models.length >= 2);
  assert.equal(models[0]?.sizeStuds?.length, 3);
  assert.equal(typeof models[0]?.roughness, "number");
  assert.equal(typeof models[0]?.metallic, "number");
  assert.match(String(models[0]?.emission), /^#/);
  assert.equal(validateAgentOutput("artist", output).ok, true);
});

test("Codex sculptor returns a Blender 5.3 script name and export formats", () => {
  const artist = demoOutput("artist", "เมืองอนาคต", "th", { mapName: "เมืองอนาคต" });
  const output = demoOutput("sculptor", "เมืองอนาคต", "th", { mapName: "เมืองอนาคต", ...artist.json });
  assert.equal(output.json.scriptName, "blender53_เมืองอนาคต.py");
  assert.equal(output.json.studMeters, 0.28);
  assert.deepEqual(output.json.exports, ["fbx", "glb"]);
  assert.equal(validateAgentOutput("sculptor", output).ok, true);
});

test("generated Blender script sculpts, unwraps, and exports fbx and glb at Roblox scale", () => {
  const map = buildMap("cyber", "NeonCity");
  const models = designHeroModels("NeonCity", { palette: ["#ff3366", "#44ffaa"], props: [{ name: "NeonTower" }] }, map, null);
  const script = buildBlenderScript({ mapName: "NeonCity", models });
  assert.match(script, /import bmesh/);
  assert.match(script, /STUD = 0.28/);
  assert.match(script, /collections\.new/);
  assert.match(script, /Principled BSDF/);
  assert.match(script, /BEVEL/);
  assert.match(script, /SUBSURF/);
  assert.match(script, /BOOLEAN/);
  assert.match(script, /uv\.smart_project/);
  assert.match(script, /export_scene\.fbx/);
  assert.match(script, /export_scene\.gltf/);
  assert.match(script, /exports/);
  assert.match(script, /#ff3366/);
  assert.match(script, /positionStuds/);
  const placeholders = blenderPlaceholders(models);
  assert.equal(placeholders[0]?.anchored, true);
  assert.deepEqual(placeholders[0]?.size, models[0]?.sizeStuds);
  assert.deepEqual(placeholders[0]?.position, models[0]?.positionStuds);

  const dir = mkdtempSync(join(tmpdir(), "blender53-"));
  const file = join(dir, blenderScriptName("NeonCity"));
  writeFileSync(file, script);
  const compiled = spawnSync(process.env.PYTHON || (process.platform === "win32" ? "python" : "python3"), ["-m", "py_compile", file], { encoding: "utf8" });
  assert.equal(compiled.status, 0, compiled.stderr);

  const bundle = assembleArtifacts("เมืองอนาคต", "th", {}, undefined, undefined, "เมืองอนาคต");
  assert.equal(blenderScriptName(bundle.title), "blender53_เมืองอนาคต.py");
  assert.match(bundle.blenderScript, /STUD = 0.28/);
  assert.match(bundle.blenderScript, /positionStuds/);
  assert.equal(blenderBatName(bundle.title), "blender53_เมืองอนาคต.bat");
  assert.ok(bundle.blenderPlaceholders.length >= 2);
  assert.equal(bundle.blenderPlaceholders[0]?.anchored, true);
  assert.match(bundle.rbxmx, /AI_Blender_Models/);
  assert.match(bundle.commandBar, /AI_Blender_Models/);
  assert.match(bundle.commandBar, /CFrame\.new/);
});

test("keeps Grok hero model size, CFrame, and PBR on the Blender markers", () => {
  const map = buildMap("cyber", "NeonCity");
  const models = designHeroModels("NeonCity", {
    models: [{
      name: "NeonTower",
      kind: "cylinder",
      silhouette: "tall tower",
      sizeStuds: [5, 14, 5],
      positionStuds: [-8, 7, 22],
      baseColor: "#ff3366",
      roughness: 0.22,
      metallic: 0.4,
      emission: "#ff3366",
    }],
  }, map, null);
  assert.equal(models[0]?.name, "NeonTower");
  assert.deepEqual(models[0]?.sizeStuds, [5, 14, 5]);
  assert.deepEqual(models[0]?.positionStuds, [-8, 7, 22]);
  assert.equal(models[0]?.roughness, 0.22);
  const marker = blenderPlaceholders(models)[0];
  assert.deepEqual(marker?.size, [5, 14, 5]);
  assert.deepEqual(marker?.position, [-8, 7, 22]);
  assert.equal(marker?.anchored, true);
  const script = buildBlenderScript({ mapName: "NeonCity", models });
  assert.match(script, /-8/);
  assert.match(script, /22/);
});

test("Windows runner finds Blender 5.3 and launches the script in the background", () => {
  const bat = buildBlenderBat("เมืองอนาคต");
  assert.match(bat, /Blender Foundation\\Blender 5\.3\\blender\.exe/);
  assert.match(bat, /where blender/);
  assert.match(bat, /--background --python/);
  assert.match(bat, /blender53_เมืองอนาคต\.py/);
});
