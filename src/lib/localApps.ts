export type LocalAppCategoryId = "create" | "ai" | "comms" | "play";

export type LocalApp = {
  id: string;
  name: string;
  protocol: string;
  category: LocalAppCategoryId;
  descriptionTh: string;
  descriptionEn: string;
};

export const LOCAL_APP_CATEGORIES: { id: LocalAppCategoryId; titleTh: string; titleEn: string }[] = [
  { id: "create", titleTh: "สร้างแมพ & โค้ด", titleEn: "Maps & code" },
  { id: "ai", titleTh: "ผู้ช่วย AI", titleEn: "AI assistants" },
  { id: "comms", titleTh: "สื่อสาร & สตรีม", titleEn: "Chat & stream" },
  { id: "play", titleTh: "เกม & ทดสอบ", titleEn: "Play & test" },
];

export const LOCAL_APPS: LocalApp[] = [
  {
    id: "roblox-studio",
    name: "Roblox Studio",
    protocol: "roblox-studio:",
    category: "create",
    descriptionTh: "เปิดโปรแกรมสร้างและแก้ไขแมพ Roblox",
    descriptionEn: "Open Roblox Studio to create and edit maps",
  },
  {
    id: "vscode",
    name: "VS Code",
    protocol: "vscode://",
    category: "create",
    descriptionTh: "เปิดตัวแก้ไขโค้ด Visual Studio Code",
    descriptionEn: "Open the Visual Studio Code editor",
  },
  {
    id: "antigravity-ide",
    name: "Antigravity IDE",
    protocol: "antigravity-ide://",
    category: "create",
    descriptionTh: "เปิด Antigravity IDE บนเครื่อง",
    descriptionEn: "Open Antigravity IDE on this computer",
  },
  {
    id: "grok-bot",
    name: "Grok Bot",
    protocol: "grokbot://",
    category: "ai",
    descriptionTh: "เปิดแอป Grok Bot บนเดสก์ท็อป",
    descriptionEn: "Open the Grok Bot desktop app",
  },
  {
    id: "discord",
    name: "Discord",
    protocol: "discord://",
    category: "comms",
    descriptionTh: "เปิด Discord คุยงานและแชร์หน้าจอ",
    descriptionEn: "Open Discord for chat and screen share",
  },
  {
    id: "line",
    name: "LINE",
    protocol: "line://",
    category: "comms",
    descriptionTh: "เปิดแอป LINE บนเครื่อง",
    descriptionEn: "Open the LINE desktop app",
  },
  {
    id: "tiktok-live-studio",
    name: "TikTok LIVE Studio",
    protocol: "live-studio-app://",
    category: "comms",
    descriptionTh: "เปิด TikTok LIVE Studio",
    descriptionEn: "Open TikTok LIVE Studio",
  },
  {
    id: "roblox-player",
    name: "Roblox Player",
    protocol: "roblox-player:",
    category: "play",
    descriptionTh: "เปิด Roblox Player ทดสอบเกม",
    descriptionEn: "Open Roblox Player to test a game",
  },
  {
    id: "steam",
    name: "Steam",
    protocol: "steam://open/main",
    category: "play",
    descriptionTh: "เปิดคลังเกม Steam",
    descriptionEn: "Open the Steam library",
  },
];

export const HIDDEN_APPS_KEY = "roblox-ai-studio-flow:hidden-apps";

export function loadHiddenApps(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(HIDDEN_APPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const allowed = new Set(LOCAL_APPS.map((app) => app.id));
    return parsed.filter((id): id is string => typeof id === "string" && allowed.has(id));
  } catch {
    return [];
  }
}

export function saveHiddenApps(ids: string[]) {
  localStorage.setItem(HIDDEN_APPS_KEY, JSON.stringify(ids));
}

export function filterLocalApps(query: string, hidden: string[], showHidden: boolean) {
  const needle = query.trim().toLowerCase();
  return LOCAL_APPS.filter((app) => {
    if (!showHidden && hidden.includes(app.id)) return false;
    if (!needle) return true;
    return [app.name, app.protocol, app.descriptionTh, app.descriptionEn].some((value) =>
      value.toLowerCase().includes(needle),
    );
  });
}

export function launchLocalApp(protocol: string) {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  const allowed = LOCAL_APPS.some((app) => app.protocol === protocol);
  if (!allowed) return false;

  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.tabIndex = -1;
  iframe.style.cssText = "position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none";
  iframe.src = protocol;
  document.body.appendChild(iframe);

  const anchor = document.createElement("a");
  anchor.href = protocol;
  anchor.rel = "noopener noreferrer";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();

  window.setTimeout(() => {
    iframe.remove();
    anchor.remove();
  }, 1800);
  return true;
}
