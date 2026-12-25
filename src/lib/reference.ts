import { safeHttpUrl } from "./novaSearchShared";
import type { MapPart, MapSpec, ReferenceBlueprint, ThemeId } from "./types";

export const REFERENCE_BLOCKED_NOTE =
  "ลิงก์นี้เป็นส่วนตัวหรือถูกบล็อก — แนบภาพหน้าจอแทนได้";

const HEX = /^#[0-9a-fA-F]{6}$/;

export function isHexColor(value: string) {
  return HEX.test(value.trim());
}

export function cleanMapName(value: string) {
  return value
    .replace(/[|#].*$/, "")
    .replace(/[^\p{L}\p{M}\p{N}\s._-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 48);
}

export function deriveMapName(input: {
  mapName?: string;
  prompt?: string;
  title?: string;
  blueprint?: Pick<ReferenceBlueprint, "style" | "mood" | "landmarks"> | null;
}) {
  const named = cleanMapName(input.mapName || "");
  if (named) return named;
  const titled = cleanMapName(input.title || "");
  if (titled) return titled;
  const landmark = cleanMapName(input.blueprint?.landmarks?.[0] || "");
  if (landmark && landmark.toLowerCase() !== "landmark") return landmark;
  const style = cleanMapName(input.blueprint?.style || "");
  if (style && !/^stylized roblox$/i.test(style)) return style;
  const topic = cleanMapName(input.prompt || "");
  return topic || "แมพอ้างอิง";
}

export function oembedEndpoint(raw: string) {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (!safeHttpUrl(url.toString())) return null;
  const host = url.hostname.replace(/^www\./, "").toLowerCase();
  const encoded = encodeURIComponent(url.toString());
  if (host === "tiktok.com" || host.endsWith(".tiktok.com") || host === "vm.tiktok.com") {
    return { kind: "tiktok" as const, endpoint: `https://www.tiktok.com/oembed?url=${encoded}`, page: url.toString() };
  }
  if (host === "youtube.com" || host === "youtu.be" || host === "m.youtube.com" || host.endsWith(".youtube.com")) {
    return {
      kind: "youtube" as const,
      endpoint: `https://www.youtube.com/oembed?url=${encoded}&format=json`,
      page: url.toString(),
    };
  }
  return { kind: "page" as const, page: url.toString() };
}

export function parseOpenGraph(html: string) {
  const pick = (prop: string) => {
    const patterns = [
      new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']`, "i"),
      new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`, "i"),
    ];
    for (const pattern of patterns) {
      const match = pattern.exec(html);
      if (match?.[1]) return decodeHtml(match[1]).slice(0, 400);
    }
    return "";
  };
  const titleTag = /<title[^>]*>([^<]{1,200})<\/title>/i.exec(html)?.[1] || "";
  return {
    title: pick("og:title") || decodeHtml(titleTag).slice(0, 200),
    description: pick("og:description") || pick("description"),
    image: pick("og:image"),
  };
}

export function analyzePixels(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number) {
  const buckets = new Map<string, { r: number; g: number; b: number; n: number }>();
  let lumSum = 0;
  let satSum = 0;
  let samples = 0;
  const stride = Math.max(1, Math.floor((width * height) / 2500));
  for (let i = 0; i < width * height; i += stride) {
    const offset = i * 4;
    const a = rgba[offset + 3] ?? 255;
    if (a < 16) continue;
    const r = rgba[offset] ?? 0;
    const g = rgba[offset + 1] ?? 0;
    const b = rgba[offset + 2] ?? 0;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    lumSum += (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    satSum += max === 0 ? 0 : (max - min) / max;
    samples += 1;
    const key = `${Math.round(r / 32)}:${Math.round(g / 32)}:${Math.round(b / 32)}`;
    const bucket = buckets.get(key) || { r: 0, g: 0, b: 0, n: 0 };
    bucket.r += r;
    bucket.g += g;
    bucket.b += b;
    bucket.n += 1;
    buckets.set(key, bucket);
  }
  const palette = [...buckets.values()]
    .sort((a, b) => b.n - a.n)
    .slice(0, 8)
    .map((bucket) => rgbToHex(bucket.r / bucket.n, bucket.g / bucket.n, bucket.b / bucket.n))
    .filter((color, index, all) => all.findIndex((other) => colorDistance(color, other) < 28) === index)
    .slice(0, 5);
  const lum = samples ? lumSum / samples : 0.5;
  const sat = samples ? satSum / samples : 0.3;
  const timeOfDay = lum < 0.22 ? "night" : lum < 0.4 ? "dusk" : lum > 0.78 ? "noon" : "day";
  const mood = sat > 0.45 ? "vivid" : sat < 0.18 ? "muted" : lum < 0.3 ? "moody" : "calm";
  return { palette: palette.length ? palette : ["#55e6ff", "#1b2430"], timeOfDay, mood, luminance: lum };
}

export function blueprintFromText(text: string, palette: string[] = []): ReferenceBlueprint {
  const source = text.toLowerCase();
  const cyber = /cyber|neon|นีออน|เมือง|sci-?fi|อนาคต|future|night city/.test(source);
  const dungeon = /dungeon|lava|ลาวา|horror|สยอง|boss|บอส|fire|ไฟ|fog|หมอก/.test(source);
  const style = cyber ? "cyber neon" : dungeon ? "dark dungeon" : /temple|วัด|castle|ปราสาท|forest|ป่า/.test(source) ? "fantasy landmark" : "stylized roblox";
  const mood = /night|กลางคืน|dark|มืด/.test(source) ? "moody" : /sunset|เย็น|dusk/.test(source) ? "warm" : cyber ? "electric" : "adventurous";
  const timeOfDay = /night|กลางคืน|neon/.test(source) ? "night" : /sunset|dusk|เย็น/.test(source) ? "dusk" : /dawn|เช้า/.test(source) ? "dawn" : "day";
  const landmarks = unique([
    cyber ? "NeonTower" : "",
    dungeon ? "LavaSpire" : "",
    /temple|วัด/.test(source) ? "TempleGate" : "",
    /castle|ปราสาท/.test(source) ? "CastleKeep" : "",
    /bridge|สะพาน/.test(source) ? "SkyBridge" : "",
    /obby|parkour/.test(source) ? "ObbyGate" : "",
  ]);
  const props = unique([
    cyber ? "NeonSign" : "Lantern",
    dungeon ? "Torch" : "Crystal",
    /tree|ต้นไม้|forest|ป่า/.test(source) ? "Tree" : "Rock",
  ]);
  const vfxHints = unique([
    cyber ? "neon glow" : "soft bloom",
    dungeon || /fire|ไฟ|lava|ลาวา/.test(source) ? "fire particles" : "sparkles",
    /fog|หมอก|rain|ฝน/.test(source) ? "fog" : "",
    timeOfDay === "night" ? "night lighting" : "day lighting",
  ]);
  const colors = palette.filter(isHexColor).slice(0, 5);
  const summaryTh = `สไตล์ ${style} อารมณ์ ${mood} ช่วง${timeLabel(timeOfDay)} จุดเด่น ${landmarks.join(", ") || "ฉากหลัก"}`;
  return {
    style,
    mood,
    timeOfDay,
    colorPalette: colors.length ? colors : cyber ? ["#55e6ff", "#1b2430", "#ff4fd8"] : dungeon ? ["#ff5a1f", "#2a211c", "#c45c26"] : ["#c9b6ff", "#7dcea0", "#f4e7b2"],
    landmarks,
    props,
    vfxHints,
    summaryTh,
  };
}

export function mergeBlueprint(base: ReferenceBlueprint, overlay?: Partial<ReferenceBlueprint> | null): ReferenceBlueprint {
  if (!overlay) return base;
  const palette = [...(overlay.colorPalette || []), ...base.colorPalette].filter(isHexColor);
  const uniquePalette = palette.filter((color, index) => palette.findIndex((other) => other.toLowerCase() === color.toLowerCase()) === index).slice(0, 5);
  return {
    style: overlay.style?.trim() || base.style,
    mood: overlay.mood?.trim() || base.mood,
    timeOfDay: overlay.timeOfDay?.trim() || base.timeOfDay,
    colorPalette: uniquePalette.length ? uniquePalette : base.colorPalette,
    landmarks: unique([...(overlay.landmarks || []), ...base.landmarks]).slice(0, 6),
    props: unique([...(overlay.props || []), ...base.props]).slice(0, 6),
    vfxHints: unique([...(overlay.vfxHints || []), ...base.vfxHints]).slice(0, 6),
    summaryTh: overlay.summaryTh?.trim() || base.summaryTh,
  };
}

export function parseVisionBlueprint(text: string): Partial<ReferenceBlueprint> | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const json = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
    const list = (value: unknown) =>
      Array.isArray(value) ? value.map((item) => String(item).trim()).filter(Boolean).slice(0, 6) : [];
    return {
      style: typeof json.style === "string" ? json.style.slice(0, 80) : undefined,
      mood: typeof json.mood === "string" ? json.mood.slice(0, 80) : undefined,
      timeOfDay: typeof json.timeOfDay === "string" ? json.timeOfDay.slice(0, 40) : undefined,
      colorPalette: list(json.colorPalette).filter(isHexColor),
      landmarks: list(json.landmarks),
      props: list(json.props),
      vfxHints: list(json.vfxHints),
      summaryTh: typeof json.summaryTh === "string" ? json.summaryTh.slice(0, 220) : undefined,
    };
  } catch {
    return null;
  }
}

export function referenceTheme(blueprint: ReferenceBlueprint | null | undefined, fallback: ThemeId): ThemeId {
  if (!blueprint) return fallback;
  const text = `${blueprint.style} ${blueprint.mood} ${blueprint.landmarks.join(" ")} ${blueprint.summaryTh}`.toLowerCase();
  if (/cyber|neon|นีออน|เมือง|sci-?fi|อนาคต/.test(text)) return "cyber";
  if (/dungeon|lava|ลาวา|horror|สยอง|fire|ไฟ/.test(text)) return "dungeon";
  return fallback;
}

export const REFERENCE_FOCUS_CHIPS = ["เอาทั้งฉาก", "โครงสร้าง/ตึก", "โทนสีและแสง", "เอฟเฟกต์", "แอนิเมชั่น/ท่าทาง"] as const;

export type ReferenceFocus = {
  full: boolean;
  text: string;
  chips: string[];
  label: string;
  structure: boolean;
  palette: boolean;
  vfx: boolean;
  animation: boolean;
};

export function normalizeReferenceFocus(text = "", chips: string[] = []): ReferenceFocus {
  const cleanText = text.trim().slice(0, 240);
  const cleanChips = chips.filter((chip) => (REFERENCE_FOCUS_CHIPS as readonly string[]).includes(chip));
  const wantsFull = !cleanText && (cleanChips.length === 0 || cleanChips.includes("เอาทั้งฉาก"));
  const selected = wantsFull ? [] : cleanChips.filter((chip) => chip !== "เอาทั้งฉาก");
  const blob = `${cleanText} ${selected.join(" ")}`.toLowerCase();
  const structure = wantsFull || selected.includes("โครงสร้าง/ตึก") || /โครงสร้าง|ตึก|building|structure/.test(blob);
  const palette = wantsFull || selected.includes("โทนสีและแสง") || /โทนสี|แสง|สี|palette|light|color/.test(blob);
  const vfx = wantsFull || selected.includes("เอฟเฟกต์") || /เอฟเฟกต์|effect|vfx|particle/.test(blob);
  const animation = wantsFull || selected.includes("แอนิเมชั่น/ท่าทาง") || /แอนิเมช|ท่าทาง|animation|pose/.test(blob);
  const matched = structure || palette || vfx || animation;
  return {
    full: wantsFull || !matched,
    text: cleanText,
    chips: wantsFull ? ["เอาทั้งฉาก"] : selected,
    label: wantsFull ? "เอาทั้งฉาก" : [cleanText, ...selected].filter(Boolean).join(" · "),
    structure: wantsFull || !matched || structure,
    palette: wantsFull || !matched || palette,
    vfx: wantsFull || !matched || vfx,
    animation: wantsFull || !matched || animation,
  };
}

export function applyReference(map: MapSpec, blueprint: ReferenceBlueprint | null | undefined, focus?: ReferenceFocus | null): MapSpec {
  if (!blueprint?.colorPalette?.length) return map;
  const palette = blueprint.colorPalette.filter(isHexColor);
  if (!palette.length) return map;
  const plan = focus ?? normalizeReferenceFocus();
  const accent = palette[0];
  const ground = palette[1] || shade(accent, -0.45);
  const parts: MapPart[] = plan.palette
    ? map.parts.map((part, index) => ({
        ...part,
        color: /spawn|finish|core|crystal|lava|torch/i.test(part.name) ? accent : index % 3 === 0 ? ground : palette[index % palette.length],
      }))
    : [...map.parts];
  if (plan.structure) {
    const landmarks = blueprint.landmarks.length ? blueprint.landmarks : ["CenterTower"];
    landmarks.slice(0, 3).forEach((landmark, index) => {
      const name = asciiName(landmark, `Landmark_${index + 1}`);
      parts.push({
        id: `ref-${index}`,
        name,
        shape: index === 1 ? "cylinder" : "block",
        size: [4 + index, 10 + index * 2, 4 + index],
        position: [-18 + index * 16, 6 + index, 18],
        color: palette[index % palette.length],
        material: blueprint.style.includes("neon") || blueprint.style.includes("cyber") ? "Neon" : "SmoothPlastic",
        anchored: true,
      });
    });
  }
  return {
    ...map,
    ambient: plan.palette ? mix(accent, "#ffffff", 0.35) : map.ambient,
    fog: plan.palette ? shade(palette[palette.length - 1] || accent, -0.55) : map.fog,
    clockTime: plan.palette ? clockFor(blueprint.timeOfDay) : map.clockTime,
    parts,
    lights: plan.palette ? map.lights.map((light, index) => ({ ...light, color: palette[index % palette.length] })) : map.lights,
    emitters: plan.vfx
      ? map.emitters.map((emitter, index) => ({
          ...emitter,
          color: palette[index % palette.length],
          kind: blueprint.vfxHints.some((hint) => /fire|ไฟ/.test(hint)) && index === 0 ? "fire" : emitter.kind,
        }))
      : map.emitters,
  };
}

export function referencePromptLine(blueprint: ReferenceBlueprint | null | undefined, focus?: ReferenceFocus | null) {
  if (!blueprint) return "";
  const plan = focus ?? normalizeReferenceFocus();
  return `อ้างอิงภาพ: ${blueprint.summaryTh} · สี ${blueprint.colorPalette.join(" ")} · จุดเด่น ${blueprint.landmarks.join(", ")} · โฟกัส ${plan.label}`;
}

function clockFor(timeOfDay: string) {
  const value = timeOfDay.toLowerCase();
  if (value.includes("night")) return 0;
  if (value.includes("dusk") || value.includes("sunset")) return 18.4;
  if (value.includes("dawn")) return 6.4;
  if (value.includes("noon")) return 12;
  return 14;
}

function timeLabel(timeOfDay: string) {
  if (timeOfDay === "night") return "กลางคืน";
  if (timeOfDay === "dusk") return "เย็น";
  if (timeOfDay === "dawn") return "เช้า";
  if (timeOfDay === "noon") return "เที่ยง";
  return "กลางวัน";
}

function unique(values: string[]) {
  return values.map((value) => value.trim()).filter((value, index, all) => value && all.indexOf(value) === index);
}

function asciiName(value: string, fallback: string) {
  const cleaned = value.replace(/[^A-Za-z0-9_]/g, "").slice(0, 24);
  return cleaned || fallback;
}

function rgbToHex(r: number, g: number, b: number) {
  const hex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

function hexToRgb(hex: string) {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const;
}

function colorDistance(a: string, b: string) {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  return Math.hypot(ar - br, ag - bg, ab - bb);
}

function shade(hex: string, amount: number) {
  const [r, g, b] = hexToRgb(hex);
  const next = (channel: number) => channel + (amount < 0 ? channel * amount : (255 - channel) * amount);
  return rgbToHex(next(r), next(g), next(b));
}

function mix(a: string, b: string, amount: number) {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  return rgbToHex(ar + (br - ar) * amount, ag + (bg - ag) * amount, ab + (bb - ab) * amount);
}

function decodeHtml(value: string) {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}
