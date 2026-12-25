import assert from "node:assert/strict";
import test from "node:test";
import { filterLocalApps, LOCAL_APPS } from "../src/lib/localApps.ts";

test("local apps catalog contains only the nine verified protocol launchers", () => {
  assert.equal(LOCAL_APPS.length, 9);
  assert.deepEqual(
    LOCAL_APPS.map((app) => [app.name, app.protocol]),
    [
      ["Roblox Studio", "roblox-studio:"],
      ["VS Code", "vscode://"],
      ["Antigravity IDE", "antigravity-ide://"],
      ["Grok Bot", "grokbot://"],
      ["Discord", "discord://"],
      ["LINE", "line://"],
      ["TikTok LIVE Studio", "live-studio-app://"],
      ["Roblox Player", "roblox-player:"],
      ["Steam", "steam://open/main"],
    ],
  );
});

test("local app search and hide filters keep the catalog intact", () => {
  const steam = filterLocalApps("steam", [], false);
  assert.equal(steam.length, 1);
  assert.equal(steam[0]?.id, "steam");
  const visible = filterLocalApps("", ["discord"], false);
  assert.equal(visible.some((app) => app.id === "discord"), false);
  const customize = filterLocalApps("", ["discord"], true);
  assert.equal(customize.some((app) => app.id === "discord"), true);
});
