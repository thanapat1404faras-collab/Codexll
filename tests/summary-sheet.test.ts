import assert from "node:assert/strict";
import test from "node:test";
import { AGENT_ORDER, defaultSettings } from "../src/lib/catalog.ts";
import { createEvolutionState } from "../src/lib/evolution.ts";
import { deriveBuildTracker, startBuildClock } from "../src/lib/buildTracker.ts";
import { parseNovaCommand, zoneSwitchedReply } from "../src/lib/novaCommands.ts";
import {
  bangkokStamp,
  buildActivityRows,
  buildDeviceRows,
  buildRosterRows,
  filterRows,
  toCsv,
} from "../src/lib/summarySheet.ts";
import type { AgentId, NodeStatus } from "../src/lib/types.ts";

const idle = Object.fromEntries(AGENT_ORDER.map((id) => [id, "idle"])) as Record<AgentId, NodeStatus>;

test("summary sheet builds roster, activity, device rows, and CSV", () => {
  const roster = buildRosterRows({
    lang: "th",
    statuses: { ...idle, director: "running" },
    outputs: {},
    evolution: createEvolutionState(),
    audit: [],
  });
  assert.ok(roster.length >= AGENT_ORDER.length + 4);
  assert.equal(roster[0]?.status, "Working");
  assert.equal(roster[0]?.errorCount, 0);
  assert.equal(roster[0]?.copilot, "Grok + GPT 6.3 Astra");

  const activity = buildActivityRows({
    timeline: [{ id: "1", at: Date.now(), agent: "director", kind: "info", text: "เริ่มทำงาน" }],
    audit: [
      {
        id: "a1",
        at: Date.now(),
        division: "forge",
        role: "vfx",
        terminated: "vfx-Agent-01 [TERMINATED]",
        replacement: "vfx-Agent-02 [ACTIVE]",
        reason: "refusal",
      },
    ],
    ops: [{ id: "o1", at: Date.now(), division: "พูดคุย", action: "คุยกับ NOVA", result: "ok" }],
  });
  assert.equal(activity.length, 3);
  assert.ok(activity.some((row) => row.division === "ควบคุมคุณภาพ"));

  const device = buildDeviceRows({
    online: false,
    cpuThreads: 8,
    ramGb: 8,
    downlinkMbps: 12.5,
    rttMs: 40,
    connectionType: "wifi",
    pingMs: null,
  }, "th");
  assert.equal(device[0]?.status, "Offline");
  assert.equal(device[1]?.value, "8 threads");
  assert.equal(device.some((row) => row.value === "discord://"), true);
  assert.equal(device.length, 15);

  const csv = toCsv(["Division", "Role"], [["สร้างเกม", "Planner, Lead"]]);
  assert.match(csv, /"Planner, Lead"/);
  assert.match(bangkokStamp(Date.now()), /\d{2}\/\d{2}\/\d{4}/);
  assert.equal(filterRows(roster, "director", "all", "division").some((row) => row.agentId === "director"), true);
  assert.equal(defaultSettings().uiTheme, "obsidian");
});

test("summary sheet can read the same live forge stage and worker", () => {
  const view = deriveBuildTracker({
    lang: "th",
    statuses: { ...idle, director: "running" },
    enabled: defaultSettings().enabled,
    running: true,
    paused: false,
    clock: startBuildClock(Date.now() - 4_000),
    hasArtifacts: false,
  });
  assert.equal(view.stepLabel, "ขั้นที่ 1 / 6");
  assert.equal(view.activeAgentName, "ผู้กำกับและออกแบบเกม");
  assert.match(view.action, /คอนเซปต์/);
});

test("NOVA can open the real-time summary sheet", () => {
  assert.deepEqual(parseNovaCommand("ไปชีตสรุป"), { type: "zone", zone: "sheet" });
  assert.equal(zoneSwitchedReply("sheet", "th"), "เปิดชีตสรุปเรียลไทม์ให้แล้วนะ");
});
