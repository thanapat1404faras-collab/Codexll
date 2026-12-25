import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import { zstdCompressSync, zstdDecompressSync } from "node:zlib";
import { decompress } from "fzstd";
import { readBinary, readXml } from "rbx-dom";
import { parseBinaryPlace, readBinaryChunks } from "../src/lib/robloxBinary.ts";
import { detectRobloxFormat, mergeRobloxFile, parseRobloxFile } from "../src/lib/robloxFile.ts";
import { mergeRobloxFile as mergeRobloxFileClient, parseRobloxFile as parseRobloxFileClient } from "../src/lib/robloxFileClient.ts";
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

function withModernChunks(bytes: Uint8Array) {
  const parsed = readBinaryChunks(bytes);
  const workspace = parseBinaryPlace(bytes, "studio-place.rbxl").instances.find((inst) => inst.className === "Workspace");
  const extras = [
    zstdChunk("META", metaChunk()),
    zstdChunk("SSTR", sstrChunk()),
    zstdChunk("SIGN", new TextEncoder().encode("unsigned")),
    zstdChunk("ABCD", new Uint8Array([1, 2, 3, 4])),
    zstdChunk("PROP", unknownProp(workspace?.classId ?? 0)),
  ];
  const kept = parsed.chunks.filter((chunk) => chunk.name !== "PRNT" && chunk.name !== "END").map((chunk) => chunk.bytes);
  const tail = parsed.chunks.filter((chunk) => chunk.name === "PRNT" || chunk.name === "END").map((chunk) => chunk.bytes);
  const pieces = [bytes.slice(0, 32), ...extras.slice(0, 2), ...kept, ...extras.slice(2), ...tail];
  const length = pieces.reduce((sum, piece) => sum + piece.length, 0);
  const out = new Uint8Array(length);
  let offset = 0;
  for (const piece of pieces) {
    out.set(piece, offset);
    offset += piece.length;
  }
  return out;
}

function zstdChunk(name: string, data: Uint8Array) {
  const compressed = new Uint8Array(zstdCompressSync(Buffer.from(data)));
  const header = new Uint8Array(16);
  header.set(new TextEncoder().encode(name.padEnd(4, "\0")).subarray(0, 4), 0);
  const view = new DataView(header.buffer);
  view.setUint32(4, compressed.length, true);
  view.setUint32(8, data.length, true);
  const out = new Uint8Array(16 + compressed.length);
  out.set(header, 0);
  out.set(compressed, 16);
  return out;
}

function metaChunk() {
  return concatBytes([u32(1), rbxlString("ExplicitAutoJoints"), rbxlString("false")]);
}

function sstrChunk() {
  return concatBytes([u32(0), u32(0)]);
}

function unknownProp(classId: number) {
  return concatBytes([u32(classId), rbxlString("Mystery"), Uint8Array.of(0x99), new Uint8Array([9, 9, 9])]);
}

function rbxlString(value: string) {
  const data = new TextEncoder().encode(value);
  return concatBytes([u32(data.length), data]);
}

function u32(value: number) {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value, true);
  return out;
}

function concatBytes(parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function toZstdPlace(bytes: Uint8Array) {
  const parsed = readBinaryChunks(bytes);
  const header = bytes.slice(0, 32);
  const chunks = parsed.chunks.map((chunk) => {
    if (chunk.name === "END") return chunk.bytes;
    const compressed = new Uint8Array(zstdCompressSync(Buffer.from(chunk.data)));
    const headerBytes = new Uint8Array(16);
    headerBytes.set(chunk.bytes.subarray(0, 4), 0);
    const view = new DataView(headerBytes.buffer);
    view.setUint32(4, compressed.length, true);
    view.setUint32(8, chunk.data.length, true);
    const out = new Uint8Array(16 + compressed.length);
    out.set(headerBytes, 0);
    out.set(compressed, 16);
    return out;
  });
  const length = header.length + chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(length);
  out.set(header, 0);
  let offset = header.length;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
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
  const xmlClient = parseRobloxFileClient(xmlBytes, "place.rbxlx");
  assert.equal(xmlClient.format, "xml");
  assert.ok(xmlClient.preview.parts.some((part) => part.name === "KeepMe"));
  const xmlClientSaved = mergeRobloxFileClient(xmlBytes, "place.rbxlx", artifacts(), "เมืองอนาคต");
  assert.match(new TextDecoder().decode(xmlClientSaved.bytes), /AI_Generated_Map/);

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
  const reopened = parseBinaryPlace(binarySaved.bytes, "place.rbxl");
  const reopenedNames = reopened.instances.map((inst) => inst.name);
  assert.ok(reopenedNames.includes("KeepMe"));
  assert.ok(reopenedNames.includes("AI_Generated_Map"));
  assert.ok(reopenedNames.includes("AI_Animations"));
  assert.ok(reopenedNames.includes("AI_Blender_Models"));
  assert.ok(reopenedNames.includes("HeroProp"));
  assert.ok(reopenedNames.includes("AI_Pad"));
  const binaryAgain = parseRobloxFile(binarySaved.bytes, "place.rbxl");
  assert.ok(binaryAgain.preview.parts.some((part) => part.name === "KeepMe"));
  assert.ok(binaryAgain.counts.parts >= 2);
  const rbxDom = readBinary(binarySaved.bytes);
  const rbxXml = Buffer.from(rbxDom.toXml()).toString("utf8");
  assert.match(rbxXml, /KeepMe/);
  assert.match(rbxXml, /AI_Generated_Map/);
  assert.match(rbxXml, /HeroProp/);
});

test("reads Zstd-compressed rbxl chunks and merges without rewriting original payloads", () => {
  const zstdPlace = withModernChunks(toZstdPlace(binaryPlace()));
  const original = readBinaryChunks(zstdPlace);
  assert.ok(original.chunks.some((chunk) => chunk.name === "SSTR"));
  assert.ok(original.chunks.some((chunk) => chunk.name === "META"));
  assert.ok(original.chunks.some((chunk) => chunk.name === "SIGN"));
  assert.ok(original.chunks.filter((chunk) => chunk.name !== "END").every((chunk) => chunk.zstd));
  assert.ok(original.chunks.filter((chunk) => chunk.zstd).every((chunk) => chunk.raw[0] === 0x28 && chunk.raw[1] === 0xb5 && chunk.raw[2] === 0x2f && chunk.raw[3] === 0xfd));
  assert.equal(original.chunks.at(-1)?.name, "END");
  assert.equal(original.chunks.at(-1)?.compressed, false);

  const parsed = parseRobloxFile(zstdPlace, "studio-place.rbxl");
  assert.equal(parsed.format, "binary");
  assert.equal(parsed.kind, "place");
  assert.ok(parsed.preview.parts.some((part) => part.name === "KeepMe"));
  assert.ok(JSON.stringify(parsed.summary).includes("KeepMe"));

  const saved = mergeRobloxFile(zstdPlace, "studio-place.rbxl", artifacts(), "เมืองอนาคต");
  assert.equal(saved.format, "binary");
  const merged = readBinaryChunks(saved.bytes);
  const header = new DataView(saved.bytes.buffer, saved.bytes.byteOffset, saved.bytes.byteLength);
  const instChunks = merged.chunks.filter((chunk) => chunk.name === "INST");
  assert.equal(header.getInt32(16, true), instChunks.length);
  assert.equal(header.getInt32(20, true), parseBinaryPlace(saved.bytes, "studio-place.rbxl").instances.length);

  for (const chunk of original.chunks) {
    if (chunk.name === "PRNT" || chunk.name === "END") continue;
    assert.ok(
      merged.chunks.some((next) => next.name === chunk.name && Buffer.from(next.bytes).equals(Buffer.from(chunk.bytes))),
      `original ${chunk.name} chunk was rewritten`,
    );
  }

  const reopened = parseBinaryPlace(saved.bytes, "studio-place.rbxl");
  const workspace = reopened.instances.find((inst) => inst.className === "Workspace");
  assert.ok(workspace);
  assert.ok(reopened.instances.some((inst) => inst.name === "KeepMe"));
  for (const folder of ["AI_Generated_Map", "AI_VFX", "AI_Scripts", "AI_Animations", "AI_Blender_Models"]) {
    const inst = reopened.instances.find((item) => item.name === folder);
    assert.ok(inst, folder);
    if (folder !== "AI_Scripts") assert.equal(inst?.parent, workspace?.referent);
  }
  assert.ok(reopened.instances.some((inst) => inst.name === "AI_Pad"));
  assert.ok(reopened.instances.some((inst) => inst.name === "HeroProp"));
  assert.ok(reopened.instances.some((inst) => inst.name === "TweenMover"));
  const again = parseRobloxFile(saved.bytes, "studio-place.rbxl");
  assert.ok(again.preview.parts.some((part) => part.name === "KeepMe"));
  assert.ok(again.preview.parts.some((part) => part.name === "AI_Pad"));
  const rbxDom = readBinary(saved.bytes);
  const rbxXml = Buffer.from(rbxDom.toXml()).toString("utf8");
  assert.match(rbxXml, /KeepMe/);
  assert.match(rbxXml, /AI_Generated_Map/);
  assert.match(rbxXml, /HeroProp/);
});

test("rejects files that are not Roblox maps", () => {
  assert.throws(() => parseRobloxFile(new TextEncoder().encode("not a map"), "notes.txt"), /unsupported_map/);
});

test("reads the user's real Studio rbxl, including every Zstd chunk", () => {
  const bytes = new Uint8Array(fs.readFileSync(new URL("./fixtures/user-real-studio.rbxl", import.meta.url)));
  assert.equal(bytes.byteLength, 90528);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), "396f1a5898e6c4e6455168bd64014320f5f091bf779f56246347e2e8e09ad422");

  const chunks = readBinaryChunks(bytes);
  assert.equal(chunks.classCount, 85);
  assert.equal(chunks.instCount, 88);
  assert.equal(chunks.chunks.filter((chunk) => chunk.zstd).length, 1640);
  assert.ok(chunks.chunks.filter((chunk) => chunk.zstd).every((chunk) => chunk.data.byteOffset === 0));

  let native = 0;
  let fallback = 0;
  for (const chunk of chunks.chunks) {
    if (!chunk.zstd) continue;
    const fromNode = zstdDecompressSync(chunk.raw);
    const fromFzstd = decompress(chunk.raw);
    assert.equal(fromFzstd.byteOffset, 12);
    assert.equal(fromNode.length, chunk.data.length);
    assert.equal(fromFzstd.length, chunk.data.length);
    assert.deepEqual(new Uint8Array(fromNode), chunk.data);
    assert.deepEqual(new Uint8Array(fromFzstd), chunk.data);
    native += 1;
    fallback += 1;
  }
  assert.equal(native, 1640);
  assert.equal(fallback, 1640);

  const shifted = new Uint8Array(bytes.byteLength + 12);
  shifted.set(bytes, 12);
  const view = shifted.subarray(12);
  assert.equal(view.byteOffset, 12);
  const parsed = parseBinaryPlace(view, "user-real-studio.rbxl");
  assert.equal(parsed.classCount, 85);
  assert.equal(parsed.instCount, 88);
  assert.equal(parsed.instances.length, 88);
  for (const className of ["Workspace", "Part", "SpawnLocation", "Terrain"]) {
    assert.ok(parsed.instances.some((inst) => inst.className === className), className);
  }
  assert.ok(parsed.instances.some((inst) => inst.name === "Baseplate"));

  const file = parseRobloxFile(view, "user-real-studio.rbxl");
  assert.equal(file.format, "binary");
  assert.equal(file.kind, "place");

  const saved = mergeRobloxFile(view, "user-real-studio.rbxl", artifacts(), "เมืองอนาคต");
  const original = readBinaryChunks(bytes);
  const merged = readBinaryChunks(saved.bytes);
  for (const chunk of original.chunks) {
    if (chunk.name === "PRNT" || chunk.name === "END") continue;
    assert.ok(
      merged.chunks.some((next) => next.name === chunk.name && Buffer.from(next.bytes).equals(Buffer.from(chunk.bytes))),
      `original ${chunk.name} chunk was rewritten`,
    );
  }
  const reopened = parseBinaryPlace(saved.bytes, saved.fileName);
  const workspace = reopened.instances.find((inst) => inst.className === "Workspace");
  assert.ok(workspace);
  for (const folder of ["AI_Generated_Map", "AI_VFX", "AI_Scripts", "AI_Animations", "AI_Blender_Models"]) {
    const inst = reopened.instances.find((item) => item.name === folder);
    assert.ok(inst, folder);
    if (folder !== "AI_Scripts") assert.equal(inst?.parent, workspace?.referent);
  }
  assert.ok(reopened.instances.some((inst) => inst.name === "Baseplate"));
  assert.ok(reopened.instances.some((inst) => inst.name === "AI_Pad"));

  const clientParsed = parseRobloxFileClient(view, "user-real-studio.rbxl");
  assert.equal(clientParsed.format, "binary");
  assert.equal(clientParsed.kind, "place");
  assert.ok(clientParsed.preview.parts.some((part) => part.name === "Baseplate"));
  const clientSaved = mergeRobloxFileClient(view, "user-real-studio.rbxl", artifacts(), "เมืองอนาคต");
  const clientReopened = parseBinaryPlace(clientSaved.bytes, clientSaved.fileName);
  assert.ok(clientReopened.instances.some((inst) => inst.name === "AI_Generated_Map"));
  assert.ok(clientReopened.instances.some((inst) => inst.name === "Baseplate"));
  for (const chunk of original.chunks) {
    if (chunk.name === "PRNT" || chunk.name === "END") continue;
    assert.ok(
      readBinaryChunks(clientSaved.bytes).chunks.some((next) => next.name === chunk.name && Buffer.from(next.bytes).equals(Buffer.from(chunk.bytes))),
      `client merge rewrote ${chunk.name}`,
    );
  }
});

test("browser map modules stay free of Node and rbx-dom imports", () => {
  for (const file of ["../src/lib/robloxBinary.ts", "../src/lib/robloxFileClient.ts", "../src/lib/mapFileClient.ts", "../src/lib/robloxXml.ts"]) {
    const source = fs.readFileSync(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(source, /from ["']node:|from ["']rbx-dom["']|require\(/);
    assert.doesNotMatch(source, /\bBuffer\b/);
  }
  const client = fs.readFileSync(new URL("../src/lib/mapFileClient.ts", import.meta.url), "utf8");
  assert.doesNotMatch(client, /\/api\/roblox-file/);
});
