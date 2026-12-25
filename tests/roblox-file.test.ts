import assert from "node:assert/strict";
import test from "node:test";
import { readBinary, readXml } from "rbx-dom";
import { detectRobloxFormat, mergeRobloxFile, parseRobloxFile } from "../src/lib/robloxFile.ts";
import type { ArtifactBundle } from "../src/lib/types.ts";

const PLACE_XML = `<?xml version="1.0" encoding="utf-8"?>
<roblox version="4">
  <Item class="Workspace" referent="RBX0">
    <Properties><string name="Name">Workspace</string></Properties>
    <Item class="Part" referent="RBX1">
      <Properties>
        <string name="Name">KeepMe</string>
        <Vector3 name="size"><X>16</X><Y>1</Y><Z>16</Z></Vector3>
        <CoordinateFrame name="CFrame"><X>0</X><Y>0</Y><Z>0</Z><R00>1</R00><R01>0</R01><R02>0</R02><R10>0</R10><R11>1</R11><R12>0</R12><R20>0</R20><R21>0</R21><R22>1</R22></CoordinateFrame>
      </Properties>
    </Item>
  </Item>
  <Item class="ServerScriptService" referent="RBX2">
    <Properties><string name="Name">ServerScriptService</string></Properties>
  </Item>
</roblox>`;

function artifacts(): ArtifactBundle {
  return {
    title: "เมืองอนาคต",
    prompt: "สร้างแมพ",
    theme: "cyber",
    blueprint: {},
    design: {},
    layout: {},
    map: {
      name: "เมืองอนาคต",
      theme: "cyber",
      ambient: "#111111",
      fog: "#000000",
      parts: [
        {
          id: "p1",
          name: "AI_Pad",
          shape: "block",
          size: [4, 1, 4],
          position: [0, 2, 0],
          color: "#55e6ff",
          material: "Neon",
          anchored: true,
        },
      ],
      lights: [],
      emitters: [],
    },
    modelNotes: "",
    modelScript: "",
    blenderScript: "",
    blenderBat: "",
    blenderModels: [],
    blenderPlaceholders: [
      {
        id: "blender-0",
        name: "HeroProp",
        shape: "block",
        size: [6, 10, 6],
        position: [-16, 5, 18],
        color: "#55e6ff",
        material: "Neon",
        anchored: true,
        transparency: 0.35,
        canCollide: false,
      },
    ],
    vfxScript: "print('vfx')",
    scripts: [
      { name: "Main", className: "Script", parent: "ServerScriptService", source: "print('ai')" },
      { name: "TweenMover", className: "Script", parent: "AI_Animations", source: "print('anim')" },
    ],
    qa: { ok: true, issues: [], partCount: 1, scriptCount: 1 },
    rbxmx: "",
    commandBar: "",
  };
}

function binaryPlace() {
  const dom = readXml(Buffer.from(PLACE_XML));
  return new Uint8Array(dom.toBinary({ compression: "lz4" }));
}

test("detects binary and xml Roblox headers", () => {
  const binary = binaryPlace();
  assert.equal(detectRobloxFormat(binary), "binary");
  assert.equal(String.fromCharCode(...binary.slice(0, 8)), "<roblox!");
  assert.equal(detectRobloxFormat(new TextEncoder().encode(PLACE_XML)), "xml");
});

test("parses a binary rbxl and keeps workspace parts", () => {
  const parsed = parseRobloxFile(binaryPlace(), "place.rbxl");
  assert.equal(parsed.format, "binary");
  assert.equal(parsed.kind, "place");
  assert.ok(parsed.counts.parts >= 1);
  assert.ok(parsed.preview.parts.some((part) => part.name === "KeepMe"));
  assert.ok(JSON.stringify(parsed.summary).includes("KeepMe"));
});

test("merges AI content into xml and binary places and round-trips", () => {
  const xmlBytes = new TextEncoder().encode(PLACE_XML);
  const xmlSaved = mergeRobloxFile(xmlBytes, "place.rbxlx", artifacts(), "เมืองอนาคต");
  assert.equal(xmlSaved.format, "xml");
  assert.match(xmlSaved.fileName, /\.rbxlx$/);
  const xmlText = new TextDecoder().decode(xmlSaved.bytes);
  assert.match(xmlText, /KeepMe/);
  assert.match(xmlText, /AI_Generated_Map/);
  assert.match(xmlText, /AI_Animations/);
  assert.match(xmlText, /AI_Blender_Models/);
  assert.match(xmlText, /HeroProp/);
  assert.match(xmlText, /<X>-16<\/X><Y>5<\/Y><Z>18<\/Z>/);
  assert.match(xmlText, /<X>6<\/X><Y>10<\/Y><Z>6<\/Z>/);
  assert.match(xmlText, /TweenMover/);
  assert.match(xmlText, /เมืองอนาคต/);
  assert.match(xmlText, /<Meta name="MapName">เมืองอนาคต<\/Meta>/);
  const xmlAgain = parseRobloxFile(xmlSaved.bytes, xmlSaved.fileName);
  assert.ok(xmlAgain.counts.parts >= 2);

  const binarySaved = mergeRobloxFile(binaryPlace(), "place.rbxl", artifacts(), "เมืองอนาคต");
  assert.equal(binarySaved.format, "binary");
  assert.equal(binarySaved.fileName, "place.rbxl");
  assert.equal(detectRobloxFormat(binarySaved.bytes), "binary");
  const reopened = readBinary(binarySaved.bytes);
  const reopenedXml = Buffer.from(reopened.toXml()).toString("utf8");
  assert.match(reopenedXml, /KeepMe/);
  assert.match(reopenedXml, /AI_Generated_Map/);
  assert.match(reopenedXml, /AI_Animations/);
  assert.match(reopenedXml, /AI_Blender_Models/);
  assert.match(reopenedXml, /HeroProp/);
  assert.match(reopenedXml, /AI_Pad/);
  const binaryAgain = parseRobloxFile(binarySaved.bytes, "place.rbxl");
  assert.ok(binaryAgain.preview.parts.some((part) => part.name === "KeepMe"));
  assert.ok(binaryAgain.counts.parts >= 2);
});

test("rejects files that are not Roblox maps", () => {
  assert.throws(() => parseRobloxFile(new TextEncoder().encode("not a map"), "notes.txt"), /unsupported_map/);
});
