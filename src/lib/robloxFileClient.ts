import { mergeBinaryPlace, parseBinaryPlace } from "./robloxBinary";
import { mergeGeneratedIntoMap, parseRobloxXml, type ParsedRobloxMap } from "./robloxXml";
import type { ArtifactBundle, MapPart, MapSpec, MaterialName } from "./types";

export const MAX_ROBLOX_FILE_BYTES = 64 * 1024 * 1024;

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
  if (bytes.length >= 8 && new TextDecoder().decode(bytes.subarray(0, 8)) === "<roblox!") return "binary";
  const head = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 200))).trimStart();
  if (head.includes("<roblox")) return "xml";
  return null;
}

function ownedBytes(bytes: Uint8Array) {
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
  const xml = new TextDecoder().decode(owned);
  const parsed = parseRobloxXml(xml, fileName);
  return {
    ...parsed,
    format,
    preview: previewFromXml(parsed.xml, fileName),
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

function previewFromXml(xml: string, fileName: string): MapSpec {
  const parts: MapPart[] = [];
  let cursor = 0;
  while (parts.length < 180) {
    const open = xml.indexOf("<Item ", cursor);
    if (open < 0) break;
    const tagEnd = xml.indexOf(">", open);
    if (tagEnd < 0) break;
    const tag = xml.slice(open, tagEnd + 1);
    const className = /class="([^"]+)"/.exec(tag)?.[1] || "";
    const referent = /referent="([^"]+)"/.exec(tag)?.[1] || String(parts.length);
    cursor = tagEnd + 1;
    if (!PART_CLASSES.has(className)) continue;
    const propsStart = xml.indexOf("<Properties>", tagEnd);
    const nextItem = xml.indexOf("<Item ", tagEnd);
    if (propsStart < 0 || (nextItem >= 0 && propsStart > nextItem)) continue;
    const propsEnd = xml.indexOf("</Properties>", propsStart);
    if (propsEnd < 0) break;
    const props = xml.slice(propsStart, propsEnd);
    parts.push({
      id: referent,
      name: xmlString(props, "Name") || className,
      shape: className === "WedgePart" ? "wedge" : "block",
      size: xmlVector(props, "Size") ?? xmlVector(props, "size") ?? [4, 1, 4],
      position: xmlCFrame(props) ?? [0, 0, 0],
      color: xmlColor(props),
      material: xmlMaterial(props),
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

function xmlString(props: string, name: string) {
  const match = new RegExp(`<string name="${name}">([\\s\\S]*?)</string>`).exec(props);
  if (!match) return "";
  const raw = match[1].trim();
  const cdata = /^<!\[CDATA\[([\s\S]*)\]\]>$/.exec(raw);
  return decodeXml(cdata ? cdata[1] : raw).trim();
}

function xmlVector(props: string, name: string): [number, number, number] | null {
  const match = new RegExp(`<Vector3 name="${name}">([\\s\\S]*?)</Vector3>`).exec(props);
  if (!match) return null;
  return [xmlNumber(match[1], "X"), xmlNumber(match[1], "Y"), xmlNumber(match[1], "Z")];
}

function xmlCFrame(props: string): [number, number, number] | null {
  const match = /<CoordinateFrame name="CFrame">([\s\S]*?)<\/CoordinateFrame>/.exec(props);
  if (!match) return null;
  return [xmlNumber(match[1], "X"), xmlNumber(match[1], "Y"), xmlNumber(match[1], "Z")];
}

function xmlColor(props: string) {
  const uint8 = /<Color3uint8 name="(?:Color|Color3uint8)">([\s\S]*?)<\/Color3uint8>/.exec(props);
  if (uint8) {
    const packed = Number(uint8[1].trim());
    if (Number.isFinite(packed)) {
      return `#${[(packed >> 16) & 255, (packed >> 8) & 255, packed & 255].map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
    }
  }
  const color = /<Color3 name="(?:Color|Color3)">([\s\S]*?)<\/Color3>/.exec(props);
  if (!color) return "#9aa3ad";
  const channels = [xmlNumber(color[1], "R"), xmlNumber(color[1], "G"), xmlNumber(color[1], "B")];
  const scale = channels.every((channel) => channel <= 1) ? 255 : 1;
  return `#${channels.map((channel) => Math.max(0, Math.min(255, Math.round(channel * scale))).toString(16).padStart(2, "0")).join("")}`;
}

function xmlMaterial(props: string): MaterialName {
  const match = /<token name="Material">(\d+)<\/token>/.exec(props);
  return MATERIALS[Number(match?.[1])] ?? "SmoothPlastic";
}

function xmlNumber(block: string, tag: string) {
  const match = new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(block);
  return Number(match?.[1]) || 0;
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

function safeBaseName(value: string) {
  const cleaned = value.replace(/[^\p{L}\p{M}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 48);
  return cleaned || "studio-flow-map";
}

function escapeXml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function decodeXml(value: string) {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
}
