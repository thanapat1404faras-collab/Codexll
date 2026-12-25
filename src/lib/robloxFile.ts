import { readXml, type Dom, type InstanceView } from "rbx-dom";
import { mergeBinaryPlace, parseBinaryPlace } from "./robloxBinary";
import { mergeGeneratedIntoMap, parseRobloxXml, type ParsedRobloxMap } from "./robloxXml";
import type { ArtifactBundle, MapPart, MapSpec, MaterialName } from "./types";

export const MAX_ROBLOX_FILE_BYTES = 12_000_000;

export type RobloxFileFormat = "binary" | "xml";

export type ParsedRobloxFile = ParsedRobloxMap & {
  format: RobloxFileFormat;
  preview: MapSpec;
};

export type SavedRobloxFile = {
  fileName: string;
  bytes: Uint8Array;
  format: RobloxFileFormat;
  note: string;
};

const PART_CLASSES = new Set(["Part", "MeshPart", "WedgePart", "SpawnLocation", "Seat", "VehicleSeat", "TrussPart", "CornerWedgePart"]);
const MATERIALS: Record<number, MaterialName> = {
  272: "SmoothPlastic",
  288: "Neon",
  800: "Slate",
  1280: "Grass",
  1088: "Metal",
  1568: "Glass",
  512: "Wood",
  816: "Concrete",
  788: "Basalt",
};

export function detectRobloxFormat(bytes: Uint8Array): RobloxFileFormat | null {
  if (bytes.length >= 8 && String.fromCharCode(...bytes.slice(0, 8)) === "<roblox!") return "binary";
  const head = new TextDecoder().decode(bytes.slice(0, 200)).trimStart();
  if (head.includes("<roblox")) return "xml";
  return null;
}

function ownedBytes(bytes: Uint8Array) {
  if (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength && bytes.buffer instanceof ArrayBuffer) return bytes;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

export function parseRobloxFile(bytes: Uint8Array, fileName: string): ParsedRobloxFile {
  const owned = ownedBytes(bytes);
  if (owned.byteLength > MAX_ROBLOX_FILE_BYTES) throw new Error("file_too_large");
  const format = detectRobloxFormat(owned);
  if (!format) throw new Error("unsupported_map");
  if (format === "binary") {
    const parsed = parseBinaryPlace(owned, fileName);
    return {
      kind: parsed.kind,
      xml: parsed.xml,
      counts: parsed.counts,
      tree: parsed.tree,
      summary: parsed.summary,
      format,
      preview: parsed.preview,
    };
  }
  const dom = readXml(ownedBytes(bytes));
  const xml = Buffer.from(dom.toXml()).toString("utf8");
  const parsed = parseRobloxXml(xml, fileName);
  return {
    ...parsed,
    format,
    preview: previewFromDom(dom, fileName),
  };
}

export function mergeRobloxFile(
  bytes: Uint8Array,
  fileName: string,
  artifacts: ArtifactBundle,
  mapName?: string,
): SavedRobloxFile {
  const owned = ownedBytes(bytes);
  const parsed = parseRobloxFile(owned, fileName);
  const base = safeBaseName(mapName || fileName.replace(/\.(rbxlx|rbxmx|rbxl|rbxm)$/i, ""));

  if (parsed.format === "xml") {
    const mergedXml = mergeGeneratedIntoMap(parsed.xml, artifacts);
    const namedXml = applyMapName(mergedXml, mapName);
    const ext = fileName.toLowerCase().endsWith(".rbxmx") ? "rbxmx" : "rbxlx";
    return {
      fileName: `${base}.${ext}`,
      bytes: new TextEncoder().encode(namedXml),
      format: "xml",
      note: "",
    };
  }

  const binary = mergeBinaryPlace(owned, artifacts);
  const roundTrip = parseBinaryPlace(binary, fileName);
  const names = roundTrip.instances.map((inst) => inst.name);
  if (!names.includes("AI_Generated_Map") || detectRobloxFormat(binary) !== "binary") {
    throw new Error("binary_roundtrip_failed");
  }
  const ext = fileName.toLowerCase().endsWith(".rbxm") || parsed.kind === "model" ? "rbxm" : "rbxl";
  return {
    fileName: fileName.toLowerCase().endsWith(".rbxl") || fileName.toLowerCase().endsWith(".rbxm")
      ? fileName
      : `${base}.${ext}`,
    bytes: binary,
    format: "binary",
    note: "",
  };
}

function applyMapName(xml: string, mapName?: string) {
  const name = mapName?.trim();
  if (!name) return xml;
  const meta = `<Meta name="MapName">${escapeXml(name)}</Meta>`;
  if (/<Meta name="MapName">[\s\S]*?<\/Meta>/i.test(xml)) {
    return xml.replace(/<Meta name="MapName">[\s\S]*?<\/Meta>/i, meta);
  }
  return xml.replace(/<roblox\b[^>]*>/i, (open) => `${open}\n  ${meta}`);
}

function previewFromDom(dom: Dom, fileName: string): MapSpec {
  const parts: MapPart[] = [];
  for (const inst of dom.descendants()) {
    if (!PART_CLASSES.has(inst.className) || parts.length >= 180) continue;
    const size = vector3(inst, "Size") ?? [4, 1, 4];
    const position = cframePosition(inst) ?? [0, 0, 0];
    parts.push({
      id: inst.referent,
      name: inst.name || inst.className,
      shape: inst.className === "WedgePart" ? "wedge" : "block",
      size,
      position,
      color: colorOf(inst),
      material: materialOf(inst),
      anchored: true,
    });
  }
  return {
    name: fileName,
    theme: "fantasy",
    ambient: "#8aa0b8",
    fog: "#0b1220",
    parts,
    lights: [],
    emitters: [],
  };
}

function vector3(inst: InstanceView, key: string): [number, number, number] | null {
  const value = inst.properties[key];
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>).Vector3 : null;
  if (!Array.isArray(raw) || raw.length < 3) return null;
  return [Number(raw[0]) || 0, Number(raw[1]) || 0, Number(raw[2]) || 0];
}

function cframePosition(inst: InstanceView): [number, number, number] | null {
  const value = inst.properties.CFrame;
  const frame = value && typeof value === "object" ? (value as Record<string, unknown>).CFrame : null;
  const position = frame && typeof frame === "object" ? (frame as Record<string, unknown>).position : null;
  if (!Array.isArray(position) || position.length < 3) return null;
  return [Number(position[0]) || 0, Number(position[1]) || 0, Number(position[2]) || 0];
}

function colorOf(inst: InstanceView) {
  const value = inst.properties.Color ?? inst.properties.Color3uint8;
  const record = value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  const rgb = (record?.Color3uint8 ?? record?.Color3) as unknown;
  if (!Array.isArray(rgb) || rgb.length < 3) return "#9aa3ad";
  const scale = Number(rgb[0]) <= 1 && Number(rgb[1]) <= 1 && Number(rgb[2]) <= 1 ? 255 : 1;
  const hex = [rgb[0], rgb[1], rgb[2]]
    .map((channel) => Math.max(0, Math.min(255, Math.round(Number(channel) * scale))).toString(16).padStart(2, "0"))
    .join("");
  return `#${hex}`;
}

function materialOf(inst: InstanceView): MaterialName {
  const value = inst.properties.Material;
  const token = value && typeof value === "object" ? Number((value as Record<string, unknown>).Enum) : NaN;
  return MATERIALS[token] ?? "SmoothPlastic";
}

function safeBaseName(value: string) {
  const cleaned = value.replace(/[^\p{L}\p{M}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 48);
  return cleaned || "studio-flow-map";
}

function escapeXml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
