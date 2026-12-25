import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { defaultSettings } from "../src/lib/catalog.ts";
import { normalizeUiTheme, UI_THEME_META, UI_THEMES } from "../src/lib/uiTheme.ts";

test("AETHERFORGE defaults to Obsidian Aurora and accepts the three curated themes", () => {
  assert.equal(defaultSettings().uiTheme, "obsidian");
  assert.deepEqual([...UI_THEMES], ["obsidian", "platinum", "crimson"]);
  assert.equal(normalizeUiTheme("platinum"), "platinum");
  assert.equal(normalizeUiTheme("crimson"), "crimson");
  assert.equal(normalizeUiTheme("nope"), "obsidian");
  assert.equal(UI_THEME_META.obsidian.themeColor, "#05070C");
});

test("theme CSS defines Obsidian Aurora, Solar Platinum, and Nova Crimson", () => {
  const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
  assert.match(css, /--bg:\s*#05070c/i);
  assert.match(css, /html\[data-theme="platinum"\]/);
  assert.match(css, /html\[data-theme="crimson"\]/);
  assert.match(css, /backdrop-filter:\s*blur/);
  assert.match(css, /\.theme-switch/);
});
