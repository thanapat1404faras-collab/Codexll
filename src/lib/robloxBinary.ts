import { decompress as decompressFzstd } from "fzstd";
import type { ParsedRobloxMap, MapTreeNode } from "./robloxXml";
import type { ArtifactBundle, LuauScript, MapPart, MapSpec, MaterialName } from "./types";

const MAGIC = "<roblox!";
const SIGNATURE = [0x89, 0xff, 0x0d, 0x0a, 0x1a, 0x0a];
const ZSTD_MAGIC = [0x28, 0xb5, 0x2f, 0xfd];
const END_PAYLOAD = new TextEncoder().encode("</roblox>");

const PART_CLASSES = new Set(["Part", "MeshPart", "WedgePart", "SpawnLocation", "Seat", "VehicleSeat", "TrussPart", "CornerWedgePart"]);
const SCRIPT_CLASSES = new Set(["Script", "LocalScript", "ModuleScript"]);
const EFFECT_CLASSES = new Set(["ParticleEmitter", "Beam", "Trail", "PointLight", "SpotLight", "SurfaceLight", "Atmosphere", "BloomEffect", "Sky", "ColorCorrectionEffect", "SunRaysEffect"]);
const MATERIALS: Record<MapPart["material"], number> = {
  SmoothPlastic: 272,
  Neon: 288,
  Slate: 800,
  Grass: 1280,
  Metal: 1088,
  Glass: 1568,
  Wood: 512,
  Concrete: 816,
  Basalt: 788,
};
const MATERIAL_NAMES: Record<number, MaterialName> = {
  272: "SmoothPlastic",
  288: "Neon",
  800: "Slate",
  1280: "Grass",
  1088: "Metal",
  1568: "Glass",
  512: "Wood",
  5120: "Wood",
  816: "Concrete",
  788: "Basalt",
};

export type BinaryChunk = {
  name: string;
  compressed: boolean;
  zstd: boolean;
  raw: Uint8Array;
  data: Uint8Array;
  bytes: Uint8Array;
};

export type BinaryInstance = {
  referent: number;
  classId: number;
  className: string;
  name: string;
  parent: number;
  size?: [number, number, number];
  position?: [number, number, number];
  color?: string;
  material?: MaterialName;
};

export type ParsedBinaryPlace = ParsedRobloxMap & {
  instances: BinaryInstance[];
  preview: MapSpec;
  chunks: BinaryChunk[];
  classCount: number;
  instCount: number;
};

type NewInstance = {
  referent: number;
  className: string;
  parent: number;
  props: Record<string, PropValue>;
};

type PropValue =
  | { type: "string"; value: string }
  | { type: "bool"; value: boolean }
  | { type: "float"; value: number }
  | { type: "enum"; value: number }
  | { type: "vector3"; value: [number, number, number] }
  | { type: "cframe"; value: [number, number, number] }
  | { type: "color"; value: [number, number, number] }
  | { type: "color3"; value: [number, number, number] };

export function readBinaryChunks(bytes: Uint8Array): { classCount: number; instCount: number; chunks: BinaryChunk[] } {
  if (bytes.length < 32 || text(bytes.subarray(0, 8)) !== MAGIC) throw new Error("unsupported_map");
  for (let i = 0; i < SIGNATURE.length; i += 1) {
    if (bytes[8 + i] !== SIGNATURE[i]) throw new Error("unsupported_map");
  }
  const view = dataView(bytes);
  const classCount = view.getInt32(16, true);
  const instCount = view.getInt32(20, true);
  const chunks: BinaryChunk[] = [];
  let offset = 32;
  while (offset + 16 <= bytes.length) {
    const name = text(bytes.subarray(offset, offset + 4)).replace(/\0/g, "");
    const compressedLength = view.getUint32(offset + 4, true);
    const uncompressedLength = view.getUint32(offset + 8, true);
    const payloadLength = compressedLength > 0 ? compressedLength : uncompressedLength;
    const start = offset + 16;
    const end = start + payloadLength;
    if (end > bytes.length) throw new Error("parse_failed");
    const raw = bytes.slice(start, end);
    const zstd = compressedLength > 0 && isZstd(raw);
    let data: Uint8Array;
    try {
      data = compressedLength === 0 ? raw : zstd ? decompressZstd(raw) : decompressLz4(raw, uncompressedLength);
    } catch {
      throw new Error("parse_failed");
    }
    if (compressedLength > 0 && data.length !== uncompressedLength) throw new Error("parse_failed");
    chunks.push({
      name,
      compressed: compressedLength > 0,
      zstd,
      raw,
      data,
      bytes: bytes.slice(offset, end),
    });
    offset = end;
    if (name === "END") break;
  }
  if (!chunks.some((chunk) => chunk.name === "END")) throw new Error("parse_failed");
  return { classCount, instCount, chunks };
}

export function parseBinaryPlace(bytes: Uint8Array, fileName: string): ParsedBinaryPlace {
  const { classCount, instCount, chunks } = readBinaryChunks(bytes);
  const classes = new Map<number, { className: string; referents: number[] }>();
  const names = new Map<number, string>();
  const sizes = new Map<number, [number, number, number]>();
  const positions = new Map<number, [number, number, number]>();
  const colors = new Map<number, string>();
  const materials = new Map<number, MaterialName>();

  for (const chunk of chunks) {
    if (chunk.name !== "INST") continue;
    const decoded = readInst(chunk.data);
    classes.set(decoded.classId, { className: decoded.className, referents: decoded.referents });
  }

  for (const chunk of chunks) {
    if (chunk.name !== "PROP") continue;
    try {
      readProp(chunk.data, classes, { names, sizes, positions, colors, materials });
    } catch {
      // Unknown or truncated property payloads stay in the original file and are skipped for display.
    }
  }

  const parents = new Map<number, number>();
  const prnt = chunks.find((chunk) => chunk.name === "PRNT");
  if (!prnt) throw new Error("parse_failed");
  const links = readPrnt(prnt.data);
  for (let i = 0; i < links.children.length; i += 1) parents.set(links.children[i], links.parents[i]);

  const instances: BinaryInstance[] = [];
  for (const [classId, info] of classes) {
    for (const referent of info.referents) {
      instances.push({
        referent,
        classId,
        className: info.className,
        name: names.get(referent) || info.className,
        parent: parents.get(referent) ?? -1,
        size: sizes.get(referent),
        position: positions.get(referent),
        color: colors.get(referent),
        material: materials.get(referent),
      });
    }
  }

  const children = new Map<number, BinaryInstance[]>();
  for (const inst of instances) {
    const list = children.get(inst.parent) ?? [];
    list.push(inst);
    children.set(inst.parent, list);
  }

  const workspace = instances.find((inst) => inst.className === "Workspace");
  const kind = workspace ? "place" : "model";
  const counts = { models: 0, scripts: 0, effects: 0, parts: 0 };
  for (const inst of instances) {
    if (inst.className === "Model") counts.models += 1;
    if (SCRIPT_CLASSES.has(inst.className)) counts.scripts += 1;
    if (EFFECT_CLASSES.has(inst.className)) counts.effects += 1;
    if (PART_CLASSES.has(inst.className)) counts.parts += 1;
  }

  const treeOf = (inst: BinaryInstance): MapTreeNode => ({
    name: inst.name,
    className: inst.className,
    children: (children.get(inst.referent) ?? []).slice(0, 24).map(treeOf),
  });
  const serviceChildren = (className: string) => {
    const service = instances.find((inst) => inst.className === className);
    return service ? (children.get(service.referent) ?? []).slice(0, 24).map(treeOf) : [];
  };
  const roots = (children.get(-1) ?? []).filter((inst) => inst.className !== "Workspace" && !isService(inst.className));
  const tree = {
    Workspace: workspace ? serviceChildren("Workspace") : roots.slice(0, 24).map(treeOf),
    Lighting: serviceChildren("Lighting"),
    ServerScriptService: serviceChildren("ServerScriptService"),
    ReplicatedStorage: serviceChildren("ReplicatedStorage"),
  };
  const summary = {
    fileName,
    kind,
    counts,
    workspace: tree.Workspace.map((node) => node.name),
    lighting: tree.Lighting.map((node) => node.name),
    scripts: instances.filter((inst) => SCRIPT_CLASSES.has(inst.className)).map((inst) => inst.name).slice(0, 16),
    zones: tree.Workspace.map((node) => node.name).slice(0, 12),
  };

  const parts: MapPart[] = [];
  for (const inst of instances) {
    if (!PART_CLASSES.has(inst.className) || parts.length >= 180) continue;
    parts.push({
      id: String(inst.referent),
      name: inst.name,
      shape: inst.className === "WedgePart" ? "wedge" : "block",
      size: inst.size ?? [4, 1, 4],
      position: inst.position ?? [0, 0, 0],
      color: inst.color ?? "#9aa3ad",
      material: inst.material ?? "SmoothPlastic",
      anchored: true,
    });
  }

  return {
    kind,
    xml: "",
    counts,
    tree,
    summary,
    instances,
    preview: {
      name: fileName,
      theme: "fantasy",
      ambient: "#8aa0b8",
      fog: "#0b1220",
      parts,
      lights: [],
      emitters: [],
    },
    chunks,
    classCount: Math.max(classCount, classes.size),
    instCount: Math.max(instCount, instances.length),
  };
}

export function mergeBinaryPlace(bytes: Uint8Array, artifacts: ArtifactBundle): Uint8Array {
  const parsed = parseBinaryPlace(bytes, "map.rbxl");
  const original = readBinaryChunks(bytes);
  const workspace = parsed.instances.find((inst) => inst.className === "Workspace");
  const lighting = parsed.instances.find((inst) => inst.className === "Lighting");
  const server = parsed.instances.find((inst) => inst.className === "ServerScriptService");
  const replicated = parsed.instances.find((inst) => inst.className === "ReplicatedStorage");
  const rootParent = workspace?.referent ?? -1;
  let nextReferent = parsed.instances.reduce((max, inst) => Math.max(max, inst.referent), -1) + 1;
  const created: NewInstance[] = [];
  const alloc = () => nextReferent++;

  const add = (className: string, parent: number, props: Record<string, PropValue>) => {
    const referent = alloc();
    created.push({ referent, className, parent, props });
    return referent;
  };

  const mapFolder = add("Folder", rootParent, { Name: str("AI_Generated_Map") });
  for (const part of artifacts.map.parts) addPart(add, mapFolder, part);

  const vfxFolder = add("Folder", rootParent, { Name: str("AI_VFX") });
  for (const light of artifacts.map.lights) {
    const host = add("Part", vfxFolder, partProps({
      name: light.name,
      anchored: true,
      canCollide: false,
      transparency: 1,
      material: "SmoothPlastic",
      shape: "block",
      color: light.color,
      size: [0.4, 0.4, 0.4],
      position: light.position,
    }));
    add("PointLight", host, {
      Name: str("PointLight"),
      Brightness: float(light.brightness),
      Range: float(light.range),
      Color: color3(light.color),
    });
  }
  for (const emitter of artifacts.map.emitters) {
    const host = add("Part", vfxFolder, partProps({
      name: emitter.name,
      anchored: true,
      canCollide: false,
      transparency: 1,
      material: "SmoothPlastic",
      shape: "block",
      color: emitter.color,
      size: [1, 1, 1],
      position: emitter.position,
    }));
    add("ParticleEmitter", host, {
      Name: str("Emitter"),
      Rate: float(emitter.rate),
    });
  }

  const animationFolder = add("Folder", rootParent, { Name: str("AI_Animations") });
  const blenderFolder = add("Folder", rootParent, { Name: str("AI_Blender_Models") });
  for (const part of artifacts.blenderPlaceholders ?? []) addPart(add, blenderFolder, part);

  const lightingParent = lighting?.referent ?? rootParent;
  const theme = artifacts.theme;
  add("Atmosphere", lightingParent, {
    Name: str("AI_Atmosphere"),
    Density: float(theme === "dungeon" ? 0.42 : theme === "cyber" ? 0.34 : 0.28),
    Haze: float(theme === "dungeon" ? 2.4 : 1.2),
  });
  add("BloomEffect", lightingParent, {
    Name: str("AI_Bloom"),
    Intensity: float(theme === "cyber" ? 1.15 : theme === "dungeon" ? 0.95 : 0.8),
    Size: float(theme === "cyber" ? 36 : 28),
    Threshold: float(0.82),
  });
  if (!parsed.instances.some((inst) => inst.className === "Sky")) {
    add("Sky", lightingParent, { Name: str("AI_Sky") });
  }

  const serverParent = server?.referent ?? rootParent;
  const moduleParent = replicated?.referent ?? rootParent;
  const serverFolder = add("Folder", serverParent, { Name: str("AI_Scripts") });
  const moduleFolder = add("Folder", moduleParent, { Name: str("AI_Scripts") });
  const animationScripts = artifacts.scripts.filter((script) => script.parent === "AI_Animations");
  const gameplay = artifacts.scripts.filter((script) => script.parent !== "AI_Animations");
  for (const script of gameplay.filter((item) => item.className === "Script")) addScript(add, serverFolder, script);
  if (artifacts.vfxScript.trim()) add("Script", serverFolder, { Name: str("AtmosphereFX"), Source: str(artifacts.vfxScript) });
  for (const script of gameplay.filter((item) => item.className === "ModuleScript")) addScript(add, moduleFolder, script);
  const localScripts = gameplay.filter((item) => item.className === "LocalScript");
  if (localScripts.length) {
    const starter = parsed.instances.find((inst) => inst.className === "StarterPlayer");
    const starterParent = starter?.referent ?? add("StarterPlayer", -1, { Name: str("StarterPlayer") });
    const starterScripts = parsed.instances.find((inst) => inst.className === "StarterPlayerScripts" && inst.parent === starterParent);
    const localParent = starterScripts?.referent ?? add("StarterPlayerScripts", starterParent, { Name: str("StarterPlayerScripts") });
    for (const script of localScripts) addScript(add, localParent, script);
  }
  for (const script of animationScripts) addScript(add, animationFolder, script);

  let nextClassId = parsed.instances.reduce((max, inst) => Math.max(max, inst.classId), -1) + 1;
  const grouped = new Map<string, NewInstance[]>();
  for (const inst of created) {
    const list = grouped.get(inst.className) ?? [];
    list.push(inst);
    grouped.set(inst.className, list);
  }

  const newInst: Uint8Array[] = [];
  const newProp: Uint8Array[] = [];
  for (const [className, list] of grouped) {
    const classId = nextClassId++;
    newInst.push(writeChunk("INST", writeInst(classId, className, list.map((inst) => inst.referent))));
    const propNames = [...new Set(list.flatMap((inst) => Object.keys(inst.props)))];
    for (const propName of propNames) {
      const values = list.map((inst) => inst.props[propName]);
      if (values.some((value) => !value)) throw new Error("parse_failed");
      newProp.push(writeChunk("PROP", writeProp(classId, propName, values as PropValue[])));
    }
  }

  const links = parentOrder(parsed.instances, created);
  const prnt = writeChunk("PRNT", writePrnt(links.children, links.parents));
  const end = writeChunk("END", END_PAYLOAD);
  const instChunks = original.chunks.filter((chunk) => chunk.name === "INST").length + grouped.size;
  const rebuilt: Uint8Array[] = [rewriteHeader(bytes, instChunks, parsed.instances.length + created.length)];
  for (const chunk of original.chunks) {
    if (chunk.name === "PRNT" || chunk.name === "END") continue;
    rebuilt.push(chunk.bytes);
  }
  rebuilt.push(...newInst, ...newProp, prnt, end);
  return concat(rebuilt);
}

function addPart(add: (className: string, parent: number, props: Record<string, PropValue>) => number, parent: number, part: MapPart) {
  add("Part", parent, partProps(part));
}

function partProps(part: Pick<MapPart, "name" | "anchored" | "canCollide" | "transparency" | "material" | "shape" | "color" | "size" | "position">): Record<string, PropValue> {
  return {
    Name: str(part.name),
    Anchored: bool(part.anchored),
    CanCollide: bool(part.canCollide !== false),
    Transparency: float(part.transparency ?? 0),
    Material: en(MATERIALS[part.material]),
    shape: en(part.shape === "ball" ? 0 : part.shape === "cylinder" ? 2 : 1),
    Color3uint8: color(part.color),
    size: vec(part.size),
    CFrame: cframe(part.position),
  };
}

function addScript(add: (className: string, parent: number, props: Record<string, PropValue>) => number, parent: number, script: LuauScript) {
  add(script.className, parent, { Name: str(script.name), Source: str(script.source) });
}

function readInst(data: Uint8Array) {
  const view = cursor(data);
  const classId = view.u32();
  const className = view.string();
  const objectFormat = view.u8();
  const count = view.u32();
  const referents = decodeReferents(view.take(count * 4), count);
  if (objectFormat === 1) view.take(count);
  return { classId, className, referents };
}

function readProp(
  data: Uint8Array,
  classes: Map<number, { className: string; referents: number[] }>,
  out: {
    names: Map<number, string>;
    sizes: Map<number, [number, number, number]>;
    positions: Map<number, [number, number, number]>;
    colors: Map<number, string>;
    materials: Map<number, MaterialName>;
  },
) {
  const view = cursor(data);
  const classId = view.u32();
  const propName = view.string();
  const typeId = view.u8();
  const referents = classes.get(classId)?.referents;
  if (!referents) return;
  if (typeId === 0x01 && propName === "Name") {
    for (const referent of referents) out.names.set(referent, view.string());
    return;
  }
  if ((typeId === 0x0e) && (propName === "Size" || propName === "size")) {
    const values = decodeVector3(view.rest(), referents.length);
    referents.forEach((referent, index) => out.sizes.set(referent, values[index]));
    return;
  }
  if (typeId === 0x10 && propName === "CFrame") {
    const values = decodeCFramePositions(view.rest(), referents.length);
    referents.forEach((referent, index) => out.positions.set(referent, values[index]));
    return;
  }
  if (typeId === 0x1a && (propName === "Color3uint8" || propName === "Color")) {
    const values = decodeColor3uint8(view.rest(), referents.length);
    referents.forEach((referent, index) => out.colors.set(referent, values[index]));
    return;
  }
  if (typeId === 0x0c && (propName === "Color" || propName === "Color3")) {
    const values = decodeColor3(view.rest(), referents.length);
    referents.forEach((referent, index) => out.colors.set(referent, values[index]));
    return;
  }
  if (typeId === 0x12 && propName === "Material") {
    const values = decodeEnums(view.rest(), referents.length);
    referents.forEach((referent, index) => {
      const material = MATERIAL_NAMES[values[index]];
      if (material) out.materials.set(referent, material);
    });
  }
}

function readPrnt(data: Uint8Array) {
  const view = cursor(data);
  view.u8();
  const count = view.u32();
  const children = decodeReferents(view.take(count * 4), count);
  const parents = decodeReferents(view.take(count * 4), count);
  return { children, parents };
}

function writeInst(classId: number, className: string, referents: number[]) {
  const parts = [i32le(classId), stringBytes(className), u8(0), u32le(referents.length), encodeReferents(referents)];
  return concat(parts);
}

function writeProp(classId: number, name: string, values: PropValue[]) {
  const typeId = propType(values[0]);
  const body = [i32le(classId), stringBytes(name), u8(typeId), encodePropValues(values)];
  return concat(body);
}

function writePrnt(children: number[], parents: number[]) {
  return concat([u8(0), u32le(children.length), encodeReferents(children), encodeReferents(parents)]);
}

function encodePropValues(values: PropValue[]) {
  const first = values[0];
  if (!first) return new Uint8Array();
  if (first.type === "string") return concat(values.map((value) => stringBytes(value.type === "string" ? value.value : "")));
  if (first.type === "bool") return Uint8Array.from(values.map((value) => (value.type === "bool" && value.value ? 1 : 0)));
  if (first.type === "float") return interleave32(values.map((value) => encodeFloat(value.type === "float" ? value.value : 0)));
  if (first.type === "enum") return interleave32(values.map((value) => (value.type === "enum" ? value.value : 0) >>> 0));
  if (first.type === "vector3") return encodeVector3(values.map((value) => (value.type === "vector3" ? value.value : [0, 0, 0])));
  if (first.type === "cframe") {
    const ids = values.map(() => 0x02);
    const positions = encodeVector3(values.map((value) => (value.type === "cframe" ? value.value : [0, 0, 0])));
    return concat([Uint8Array.from(ids), positions]);
  }
  if (first.type === "color3") {
    return encodeVector3(values.map((value) => (value.type === "color3" ? value.value : [0.64, 0.64, 0.65])));
  }
  const colors = values.map((value) => (value.type === "color" ? value.value : [163, 162, 165]));
  return Uint8Array.from([
    ...colors.map((value) => value[0]),
    ...colors.map((value) => value[1]),
    ...colors.map((value) => value[2]),
  ]);
}

function propType(value: PropValue | undefined) {
  if (!value) return 0x01;
  if (value.type === "string") return 0x01;
  if (value.type === "bool") return 0x02;
  if (value.type === "float") return 0x04;
  if (value.type === "vector3") return 0x0e;
  if (value.type === "cframe") return 0x10;
  if (value.type === "enum") return 0x12;
  if (value.type === "color3") return 0x0c;
  return 0x1a;
}

function decodeReferents(bytes: Uint8Array, count: number) {
  const raw = deinterleave32(bytes, count);
  const values: number[] = [];
  let acc = 0;
  for (const item of raw) {
    acc += unzigzag(item);
    values.push(acc);
  }
  return values;
}

function encodeReferents(values: number[]) {
  const deltas: number[] = [];
  let prev = 0;
  for (const value of values) {
    deltas.push(zigzag(value - prev));
    prev = value;
  }
  return interleave32(deltas);
}

function decodeVector3(bytes: Uint8Array, count: number) {
  const x = deinterleaveFloat(bytes.subarray(0, count * 4), count);
  const y = deinterleaveFloat(bytes.subarray(count * 4, count * 8), count);
  const z = deinterleaveFloat(bytes.subarray(count * 8, count * 12), count);
  return x.map((value, index) => [value, y[index], z[index]] as [number, number, number]);
}

function encodeVector3(values: [number, number, number][]) {
  return concat([
    interleave32(values.map((value) => encodeFloat(value[0]))),
    interleave32(values.map((value) => encodeFloat(value[1]))),
    interleave32(values.map((value) => encodeFloat(value[2]))),
  ]);
}

function decodeCFramePositions(bytes: Uint8Array, count: number) {
  let offset = 0;
  for (let i = 0; i < count; i += 1) {
    const id = bytes[offset];
    offset += 1;
    if (id === 0) offset += 36;
  }
  return decodeVector3(bytes.subarray(offset), count);
}

function decodeColor3uint8(bytes: Uint8Array, count: number) {
  return Array.from({ length: count }, (_, index) => rgbHex(bytes[index], bytes[count + index], bytes[count * 2 + index]));
}

function decodeColor3(bytes: Uint8Array, count: number) {
  const values = decodeVector3(bytes, count);
  return values.map((value) => rgbHex(Math.round(value[0] * 255), Math.round(value[1] * 255), Math.round(value[2] * 255)));
}

function decodeEnums(bytes: Uint8Array, count: number) {
  return deinterleave32(bytes, count);
}

function decompressLz4(input: Uint8Array, expected: number) {
  const out = new Uint8Array(expected);
  let ip = 0;
  let op = 0;
  while (ip < input.length) {
    const token = input[ip++];
    let literalLength = token >> 4;
    if (literalLength === 15) {
      let next = 255;
      while (next === 255) {
        next = input[ip++];
        literalLength += next;
      }
    }
    if (ip + literalLength > input.length || op + literalLength > out.length) throw new Error("parse_failed");
    out.set(input.subarray(ip, ip + literalLength), op);
    ip += literalLength;
    op += literalLength;
    if (ip >= input.length) break;
    if (ip + 2 > input.length) throw new Error("parse_failed");
    const offset = input[ip] | (input[ip + 1] << 8);
    ip += 2;
    if (offset === 0 || offset > op) throw new Error("parse_failed");
    let matchLength = token & 0x0f;
    if (matchLength === 15) {
      let next = 255;
      while (next === 255) {
        next = input[ip++];
        matchLength += next;
      }
    }
    matchLength += 4;
    if (op + matchLength > out.length) throw new Error("parse_failed");
    for (let i = 0; i < matchLength; i += 1) out[op + i] = out[op - offset + i];
    op += matchLength;
  }
  if (op !== expected) throw new Error("parse_failed");
  return out;
}

function rewriteHeader(bytes: Uint8Array, classCount: number, instCount: number) {
  const header = bytes.slice(0, 32);
  const view = dataView(header);
  view.setInt32(16, classCount, true);
  view.setInt32(20, instCount, true);
  return header;
}

function parentOrder(original: BinaryInstance[], created: NewInstance[]) {
  const parentOf = new Map<number, number>();
  const children = new Map<number, number[]>();
  const addChild = (child: number, parent: number) => {
    parentOf.set(child, parent);
    const list = children.get(parent) ?? [];
    list.push(child);
    children.set(parent, list);
  };
  for (const inst of original) addChild(inst.referent, inst.parent);
  for (const inst of created) addChild(inst.referent, inst.parent);

  const orderedChildren: number[] = [];
  const orderedParents: number[] = [];
  const seen = new Set<number>();
  const walk = (referent: number) => {
    if (seen.has(referent)) return;
    seen.add(referent);
    for (const child of children.get(referent) ?? []) walk(child);
    orderedChildren.push(referent);
    orderedParents.push(parentOf.get(referent) ?? -1);
  };
  for (const root of children.get(-1) ?? []) walk(root);
  for (const referent of parentOf.keys()) walk(referent);
  return { children: orderedChildren, parents: orderedParents };
}

function writeChunk(name: string, data: Uint8Array) {
  const header = new Uint8Array(16);
  const label = name === "END" ? "END\0" : name;
  header.set(new TextEncoder().encode(label), 0);
  const view = dataView(header);
  view.setUint32(4, 0, true);
  view.setUint32(8, data.length, true);
  return concat([header, data]);
}

function cursor(data: Uint8Array) {
  let offset = 0;
  const view = dataView(data);
  return {
    u8() {
      return data[offset++];
    },
    u32() {
      const value = view.getUint32(offset, true);
      offset += 4;
      return value;
    },
    string() {
      const length = view.getUint32(offset, true);
      offset += 4;
      const value = new TextDecoder().decode(data.subarray(offset, offset + length));
      offset += length;
      return value;
    },
    take(length: number) {
      const slice = data.subarray(offset, offset + length);
      offset += length;
      return slice;
    },
    rest() {
      return data.subarray(offset);
    },
  };
}

function deinterleave32(bytes: Uint8Array, count: number) {
  const values = new Array<number>(count);
  for (let i = 0; i < count; i += 1) {
    values[i] = ((bytes[i] << 24) | (bytes[count + i] << 16) | (bytes[count * 2 + i] << 8) | bytes[count * 3 + i]) >>> 0;
  }
  return values;
}

function interleave32(values: number[]) {
  const count = values.length;
  const out = new Uint8Array(count * 4);
  for (let i = 0; i < count; i += 1) {
    const value = values[i] >>> 0;
    out[i] = (value >>> 24) & 0xff;
    out[count + i] = (value >>> 16) & 0xff;
    out[count * 2 + i] = (value >>> 8) & 0xff;
    out[count * 3 + i] = value & 0xff;
  }
  return out;
}

function deinterleaveFloat(bytes: Uint8Array, count: number) {
  return deinterleave32(bytes, count).map(decodeFloat);
}

function encodeFloat(value: number) {
  const bytes = new Uint8Array(4);
  const view = dataView(bytes);
  view.setFloat32(0, value, false);
  const bits = view.getUint32(0, false);
  return ((bits << 1) | (bits >>> 31)) >>> 0;
}

function decodeFloat(value: number) {
  const bits = ((value >>> 1) | ((value & 1) << 31)) >>> 0;
  const bytes = new Uint8Array(4);
  const view = dataView(bytes);
  view.setUint32(0, bits, false);
  return view.getFloat32(0, false);
}

function zigzag(value: number) {
  return ((value << 1) ^ (value >> 31)) >>> 0;
}

function unzigzag(value: number) {
  return (value >>> 1) ^ -(value & 1);
}

function decompressZstd(raw: Uint8Array) {
  return ownedBytes(decompressFzstd(ownedBytes(raw)));
}

function ownedBytes(bytes: Uint8Array) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

function dataView(bytes: Uint8Array) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function isZstd(bytes: Uint8Array) {
  return bytes.length >= 4 && ZSTD_MAGIC.every((byte, index) => bytes[index] === byte);
}

function isService(className: string) {
  return ["Workspace", "Lighting", "ServerScriptService", "ReplicatedStorage", "ServerStorage", "StarterGui", "StarterPack", "StarterPlayer", "SoundService", "Chat", "Teams"].includes(className);
}

function stringBytes(value: string) {
  const data = new TextEncoder().encode(value);
  return concat([u32le(data.length), data]);
}

function concat(parts: Uint8Array[]) {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function text(bytes: Uint8Array) {
  return String.fromCharCode(...bytes);
}

function rgbHex(r: number, g: number, b: number) {
  return `#${[r, g, b].map((channel) => Math.max(0, Math.min(255, channel | 0)).toString(16).padStart(2, "0")).join("")}`;
}

function u8(value: number) {
  return Uint8Array.of(value);
}
function u32le(value: number) {
  const out = new Uint8Array(4);
  dataView(out).setUint32(0, value, true);
  return out;
}
function i32le(value: number) {
  const out = new Uint8Array(4);
  dataView(out).setInt32(0, value, true);
  return out;
}

function str(value: string): PropValue {
  return { type: "string", value };
}
function bool(value: boolean): PropValue {
  return { type: "bool", value };
}
function float(value: number): PropValue {
  return { type: "float", value };
}
function en(value: number): PropValue {
  return { type: "enum", value };
}
function vec(value: [number, number, number]): PropValue {
  return { type: "vector3", value };
}
function cframe(value: [number, number, number]): PropValue {
  return { type: "cframe", value };
}
function color(hex: string): PropValue {
  const value = hex.replace("#", "");
  const n = Number.parseInt(value, 16);
  return { type: "color", value: [(n >> 16) & 255, (n >> 8) & 255, n & 255] };
}
function color3(hex: string): PropValue {
  const value = hex.replace("#", "");
  const n = Number.parseInt(value, 16);
  return { type: "color3", value: [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255] };
}
