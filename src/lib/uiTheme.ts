export const UI_THEME_KEY = "aetherforge:theme";

export const UI_THEMES = ["obsidian", "platinum", "crimson"] as const;

export type UiTheme = (typeof UI_THEMES)[number];

export const UI_THEME_META: Record<
  UiTheme,
  { nameTh: string; nameEn: string; hintTh: string; hintEn: string; themeColor: string }
> = {
  obsidian: {
    nameTh: "Obsidian Aurora",
    nameEn: "Obsidian Aurora",
    hintTh: "กระจกดำลึก แสงไซแอนและม่วง",
    hintEn: "Deep glass with icy cyan and violet",
    themeColor: "#05070C",
  },
  platinum: {
    nameTh: "Solar Platinum",
    nameEn: "Solar Platinum",
    hintTh: "ขาวมุก สะอาด เน้นโคบอลต์",
    hintEn: "Pearl glass with cobalt accents",
    themeColor: "#F4F6FB",
  },
  crimson: {
    nameTh: "Nova Crimson",
    nameEn: "Nova Crimson",
    hintTh: "คาร์บอนดำ ปะการังและอำพัน",
    hintEn: "Carbon black with coral and amber",
    themeColor: "#090608",
  },
};

export function normalizeUiTheme(value: unknown): UiTheme {
  return UI_THEMES.includes(value as UiTheme) ? (value as UiTheme) : "obsidian";
}

export function loadUiTheme(): UiTheme {
  if (typeof window === "undefined") return "obsidian";
  try {
    return normalizeUiTheme(localStorage.getItem(UI_THEME_KEY));
  } catch {
    return "obsidian";
  }
}

export function applyUiTheme(theme: UiTheme) {
  if (typeof document === "undefined") return;
  const next = normalizeUiTheme(theme);
  document.documentElement.setAttribute("data-theme", next);
  const color = UI_THEME_META[next].themeColor;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", color);
  try {
    localStorage.setItem(UI_THEME_KEY, next);
  } catch {
    /* private mode can block storage */
  }
}

export const UI_THEME_BOOT_SCRIPT = `(function(){try{var t=localStorage.getItem("${UI_THEME_KEY}");if(t!=="platinum"&&t!=="crimson")t="obsidian";document.documentElement.setAttribute("data-theme",t);}catch(e){document.documentElement.setAttribute("data-theme","obsidian");}})();`;
