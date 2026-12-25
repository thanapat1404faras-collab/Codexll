import type { Lang } from "./types";

export const BOT_KEY = "roblox-ai-studio-flow:bot";

export type BotVoiceId = "premwadee" | "niwat" | "achara" | "browser";
export type BotSpeed = 0.9 | 1 | 1.1;

export type NovaBrainMode = "fusion" | "google" | "gpt" | "grok";

export type BotPrefs = {
  name: string;
  muted: boolean;
  wakeMode: boolean;
  liveVoice: boolean;
  liveSearch: boolean;
  brainMode: NovaBrainMode;
  speechLang: "th-TH" | "en-US";
  deviceId: string;
  voice: BotVoiceId;
  speed: BotSpeed;
};

export function defaultBotPrefs(): BotPrefs {
  return {
    name: "NOVA",
    muted: false,
    wakeMode: false,
    liveVoice: false,
    liveSearch: true,
    brainMode: "fusion",
    speechLang: "th-TH",
    deviceId: "",
    voice: "premwadee",
    speed: 1,
  };
}

export function loadBotPrefs(): BotPrefs {
  if (typeof window === "undefined") return defaultBotPrefs();
  try {
    const raw = localStorage.getItem(BOT_KEY);
    if (!raw) return defaultBotPrefs();
    const parsed = { ...defaultBotPrefs(), ...(JSON.parse(raw) as Partial<BotPrefs>) };
    if (!["premwadee", "niwat", "achara", "browser"].includes(parsed.voice)) parsed.voice = "premwadee";
    if (parsed.speed !== 0.9 && parsed.speed !== 1.1) parsed.speed = 1;
    if (!["fusion", "google", "gpt", "grok"].includes(parsed.brainMode)) parsed.brainMode = "fusion";
    if (typeof parsed.liveSearch !== "boolean") parsed.liveSearch = true;
    return parsed;
  } catch {
    return defaultBotPrefs();
  }
}

export function saveBotPrefs(prefs: BotPrefs) {
  localStorage.setItem(BOT_KEY, JSON.stringify(prefs));
}

export function cleanBotName(name: string) {
  const trimmed = name.replace(/\s+/g, " ").trim().slice(0, 24);
  return trimmed || "NOVA";
}

export function normalizeSpeech(text: string) {
  return text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
}

export function findWakeCommand(transcript: string, botName: string) {
  const heard = normalizeSpeech(transcript);
  if (!heard) return null;
  const names = Array.from(new Set([normalizeSpeech(botName), "nova", "โนวา"].filter(Boolean)));
  for (const name of names) {
    const index = heard.indexOf(name);
    if (index < 0) continue;
    const before = heard.slice(0, index).trim();
    const after = heard.slice(index + name.length).trim();
    if (before && !/^(hey|hi|hello|ok|okay|สวัสดี|หวัดดี|นี่|คุณ)$/.test(before)) continue;
    return after;
  }
  return null;
}

export function isMapCommand(text: string) {
  const value = normalizeSpeech(text);
  return /(แมพ|แผนที่|obby|map|สร้าง|ทำแมพ|แก้แมพ|เพิ่ม|โมเดล|vfx|สคริปต์|build|create|edit|make a map|roblox)/i.test(value);
}

export function extractSpokenMapName(text: string) {
  const value = text.replace(/\s+/g, " ").trim();
  if (!value) return "";
  const match =
    /(?:ชื่อแมพ(?:คือ|ว่า)?|ตั้งชื่อแมพ(?:ว่า)?|map name(?: is)?|name(?: the)? map)\s*[:：]?\s*(.+)$/i.exec(value);
  if (!match?.[1]) return "";
  return match[1]
    .split(/\s+(?:แนวทาง|prompt|direction|สไตล์|style|สร้าง|ทำแมพ|build|create)\b/i)[0]
    .replace(/[.!?]+$/g, "")
    .trim()
    .slice(0, 48);
}

export function stripSpokenMapName(text: string) {
  const name = extractSpokenMapName(text);
  if (!name) return text.replace(/\s+/g, " ").trim();
  return text
    .replace(name, "")
    .replace(/(?:ชื่อแมพ(?:คือ|ว่า)?|ตั้งชื่อแมพ(?:ว่า)?|map name(?: is)?|name(?: the)? map)\s*[:：]?\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function isConnectCommand(text: string) {
  const spaced = normalizeSpeech(text);
  const compact = spaced.replace(/\s+/g, "");
  if (!spaced) return false;
  if (compact.includes("เชื่อมต่อrobloxstudio") || compact.includes("เชื่อมrobloxstudio") || compact.includes("เชื่อมroblox")) {
    return true;
  }
  if (/connect(\s*to)?\s*roblox(\s*studio)?/.test(spaced)) return true;
  if (/เชื่อม(ต่อ)?\s*roblox(\s*studio)?/.test(spaced)) return true;
  if (compact.includes("เชื่อมต่อสตูดิโอ") || compact.includes("connectstudio")) return true;
  return false;
}

export function demoBotReply(botName: string, text: string, lang: Lang, mapReady: boolean) {
  const value = normalizeSpeech(text);
  if (!value) {
    return lang === "th" ? `${botName} พร้อมรับคำสั่งแล้ว` : `${botName} is ready.`;
  }
  if (isMapCommand(text)) {
    return lang === "th"
      ? `รับทราบ ฉันจะให้ทีม AI ${mapReady ? "ต่อยอดแมพที่ใส่ไว้" : "สร้างแมพใหม่"} จากคำสั่งนี้: ${text}`
      : `Got it. I will have the AI team ${mapReady ? "extend the uploaded map" : "build a new map"} from: ${text}`;
  }
  if (/(สวัสดี|hello|หวัดดี|\bhi\b)/i.test(value)) {
    return lang === "th"
      ? `สวัสดี ฉันคือ ${botName} เรียกชื่อฉันแล้วสั่งสร้างแมพได้เลย หรือพิมพ์ในช่องคุยก็ได้`
      : `Hello, I am ${botName}. Say my name and ask for a map, or type in the chat box.`;
  }
  if (/(ช่วย|ทำอะไร|how|help|ใช้ยังไง)/i.test(value)) {
    return lang === "th"
      ? `กดเชื่อมต่อ Roblox Studio แล้วเลือกไฟล์แมพ จากนั้นใส่ชื่อแมพและแนวทาง หรือบอกฉันด้วยเสียง แล้วบันทึกกลับลงไฟล์เดิมได้เลย`
      : `Connect Roblox Studio by choosing a map file, set the map name and direction, then save back to the same file.`;
  }
  return lang === "th"
    ? `${botName} ได้ยินแล้ว: “${text}” ถ้าต้องการให้ทีม AI ลงมือ ให้บอกว่าสร้างหรือแก้แมพแบบไหน`
    : `${botName} heard: “${text}”. To start the AI team, ask me to create or edit a map.`;
}

export function botSystemPrompt(botName: string, lang: Lang, mapSummary: string) {
  return [
    `You are ${botName}, a concise Roblox map studio assistant.`,
    `Reply in ${lang === "th" ? "Thai" : "English"} in at most 3 short sentences.`,
    "If the user names the map, include one line exactly like MAP_NAME: <map name>.",
    "If the user wants to create or edit a Roblox map, include one final line exactly like MAP_PROMPT: <their map request>.",
    mapSummary ? `Uploaded map summary: ${mapSummary}` : "No map file is uploaded yet.",
  ].join(" ");
}

export function extractMapPrompt(reply: string) {
  const match = /MAP_PROMPT:\s*(.+)$/im.exec(reply);
  return match?.[1]?.trim() || "";
}

export function extractMapName(reply: string) {
  const match = /MAP_NAME:\s*(.+)$/im.exec(reply);
  return match?.[1]?.trim().slice(0, 48) || "";
}

export function stripMapPrompt(reply: string) {
  return reply
    .replace(/\n?MAP_NAME:\s*.+$/im, "")
    .replace(/\n?MAP_PROMPT:\s*.+$/im, "")
    .trim();
}
