import { LOCAL_APPS, type LocalApp } from "./localApps";
import { normalizeSpeech } from "./botVoice";

export type NovaZone = "map" | "nova" | "research" | "apps" | "sheet";

export type NovaCommand =
  | { type: "app"; app: LocalApp }
  | { type: "zone"; zone: NovaZone }
  | { type: "time" }
  | { type: "date" }
  | { type: "search"; query: string }
  | { type: "pc-open"; appName: string; fallback?: LocalApp }
  | { type: "pc-close"; appName: string }
  | { type: "pc-list" }
  | { type: "pc-volume"; mute?: boolean; level?: number }
  | { type: "pc-lock" }
  | { type: "pc-url"; url: string };

const APP_ALIASES: { id: string; pattern: RegExp }[] = [
  { id: "roblox-studio", pattern: /(roblox\s*studio|โรบล็อกซ์\s*สตูดิโอ|สตูดิโอโรบล็อก)/i },
  { id: "vscode", pattern: /(vs\s*code|vscode|visual studio code|วีเอสโค้ด)/i },
  { id: "antigravity-ide", pattern: /(antigravity|แอนติกราวิตี)/i },
  { id: "grok-bot", pattern: /(grok\s*bot|grokbot|กร็อกบอท)/i },
  { id: "discord", pattern: /(discord|ดิสคอร์ด)/i },
  { id: "line", pattern: /(\bline\b|ไลน์)/i },
  { id: "tiktok-live-studio", pattern: /(tiktok\s*live|live studio|ติ๊กต็อกไลฟ์)/i },
  { id: "roblox-player", pattern: /(roblox\s*player|เปิด\s*roblox|เปิดโรบล็อก)/i },
  { id: "steam", pattern: /(steam|สตีม)/i },
];

export function parseNovaCommand(text: string): NovaCommand | null {
  const clean = text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(?:หน่อย|ที|นะ|ครับ|ค่ะ|คะ)+$/g, "")
    .trim();
  if (!clean) return null;
  const speech = normalizeSpeech(clean);

  if (/(กี่โมง|เวลาเท่าไหร่|ตอนนี้กี่โมง|what time|current time)/i.test(clean)) return { type: "time" };
  if (/(วันนี้วันอะไร|วันที่เท่าไหร่|วันนี้วันที่|what day|today'?s date)/i.test(clean)) return { type: "date" };

  if (/(ไปโซนสร้างแมพ|เปิดโซนสร้างแมพ|ไปหน้าสร้างแมพ|ไปแผนกสร้างเกม|เปิดแผนกสร้างเกม|open map (studio|builder)|go to map|game forge)/i.test(clean)) {
    return { type: "zone", zone: "map" };
  }
  if (/(ไปคุยกับ nova|เปิดหน้าคุย|ไปโซน nova|ไปแผนกพูดคุย|ไปแผนก AI พูดคุย|open nova|go to nova)/i.test(speech) || /ไปคุยกับ\s*nova/i.test(clean)) {
    return { type: "zone", zone: "nova" };
  }
  if (/(ไปแผนกค้นหาข้อมูล|เปิดแผนกค้นหา|ไปโซนค้นหา|deep search|go to research|open research)/i.test(clean)) {
    return { type: "zone", zone: "research" };
  }
  if (/(เปิดหน้าแอป|ไปแอปในเครื่อง|เปิดโซนแอป|ไปแผนกแอป|ไปแผนกคอมพิวเตอร์|open apps|go to apps)/i.test(clean)) {
    return { type: "zone", zone: "apps" };
  }
  if (/(ไปชีตสรุป|เปิดชีตสรุป|ชีตสรุปเรียลไทม์|summary sheet|open summary|go to sheet)/i.test(clean)) {
    return { type: "zone", zone: "sheet" };
  }

  if (/(คอมเปิดอะไรอยู่|เช็กแอปที่เปิดอยู่|เช็คแอปที่เปิดอยู่|แอปที่เปิดอยู่|what(?:'s| is) open|running apps)/i.test(clean)) {
    return { type: "pc-list" };
  }
  if (/(ปิดเสียงคอม|mute (?:the )?(?:pc|computer)|ปิดเสียงเครื่อง)/i.test(clean)) return { type: "pc-volume", mute: true };
  if (/(เปิดเสียงคอม|unmute (?:the )?(?:pc|computer)|เปิดเสียงเครื่อง)/i.test(clean)) return { type: "pc-volume", mute: false };
  if (/(ล็อกหน้าจอคอม|ล็อคหน้าจอคอม|lock (?:the )?(?:pc|screen|computer))/i.test(clean)) return { type: "pc-lock" };
  const volume = /(?:ตั้งเสียงคอม|set volume(?: to)?)\s*(\d{1,3})/i.exec(clean);
  if (volume?.[1]) return { type: "pc-volume", level: Math.max(0, Math.min(100, Number(volume[1]))) };

  const close = /^(?:ปิด|close|quit)\s+(.+)$/i.exec(clean);
  if (close?.[1] && !/^(เสียง|หน้าแอป)/.test(close[1])) return { type: "pc-close", appName: close[1].trim() };

  const openUrl = /^(?:เปิด|open)\s+(https?:\/\/\S+)$/i.exec(clean);
  if (openUrl?.[1]) return { type: "pc-url", url: openUrl[1] };

  if (/^(เปิด|open|launch)\b/i.test(clean) || /^(เปิด)/.test(clean)) {
    const app = matchApp(clean);
    const appName = clean.replace(/^(?:เปิด|open|launch)\s*/i, "").trim();
    if (appName) return { type: "pc-open", appName, fallback: app || undefined };
    if (app) return { type: "app", app };
  }

  const search = /^(?:ค้นหา|ค้น|search(?: for)?|google)\s+(.+)$/i.exec(clean);
  if (search?.[1]) return { type: "search", query: search[1].trim() };
  if (/(อากาศวันนี้|สภาพอากาศ|weather today)/i.test(clean)) return { type: "search", query: clean };
  return null;
}

export function bangkokTimeReply(lang: "th" | "en", now = new Date()) {
  const time = new Intl.DateTimeFormat(lang === "th" ? "th-TH" : "en-GB", {
    timeZone: "Asia/Bangkok",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(now);
  return lang === "th" ? `ตอนนี้ ${time} น. ตามเวลาไทย` : `It's ${time} in Bangkok.`;
}

export function bangkokDateReply(lang: "th" | "en", now = new Date()) {
  const date = new Intl.DateTimeFormat(lang === "th" ? "th-TH" : "en-GB", {
    timeZone: "Asia/Bangkok",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(now);
  return lang === "th" ? `วันนี้${date}` : `Today is ${date}.`;
}

export function appOpenedReply(app: LocalApp, lang: "th" | "en") {
  return lang === "th" ? `เปิด ${app.name} ให้แล้วนะ` : `Opening ${app.name}.`;
}

export function pcOfflineReply(lang: "th" | "en", action: "close" | "open" | "control") {
  if (lang === "en") {
    if (action === "close") return "The PC is offline. Run NOVA-PC-Link.bat on the computer first.";
    return "The PC is offline. Run NOVA-PC-Link.bat on the computer first.";
  }
  return "ยังไม่เชื่อมคอม เปิด NOVA-PC-Link.bat บนคอมก่อนนะ";
}

export function pcOpenedReply(appName: string, lang: "th" | "en") {
  return lang === "th" ? `เปิด ${appName} บนคอมให้แล้วนะ` : `Opened ${appName} on the PC.`;
}

export function pcClosedReply(appName: string, lang: "th" | "en") {
  return lang === "th" ? `ปิด ${appName} บนคอมให้แล้วนะ` : `Closed ${appName} on the PC.`;
}

export function zoneSwitchedReply(zone: NovaZone, lang: "th" | "en") {
  if (lang === "en") {
    if (zone === "map") return "Switched to Map Studio.";
    if (zone === "apps") return "Opened the Apps page.";
    if (zone === "research") return "Opened Deep Search.";
    if (zone === "sheet") return "Opened the real-time summary sheet.";
    return "I'm right here.";
  }
  if (zone === "map") return "ไปโซนสร้างแมพให้แล้วนะ";
  if (zone === "apps") return "เปิดหน้าแอปให้แล้วนะ";
  if (zone === "research") return "ไปแผนกค้นหาข้อมูลให้แล้วนะ";
  if (zone === "sheet") return "เปิดชีตสรุปเรียลไทม์ให้แล้วนะ";
  return "อยู่หน้าคุยแล้วนะ";
}

function matchApp(text: string) {
  for (const alias of APP_ALIASES) {
    if (!alias.pattern.test(text)) continue;
    const app = LOCAL_APPS.find((item) => item.id === alias.id);
    if (app) return app;
  }
  return null;
}
