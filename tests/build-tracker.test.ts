import assert from "node:assert/strict";
import test from "node:test";
import {
  BUILD_STAGES,
  deriveBuildTracker,
  emptyBuildClock,
  finishBuildClock,
  formatClock,
  markStageProgress,
  markStageStart,
  startBuildClock,
  stopBuildClock,
} from "../src/lib/buildTracker.ts";
import { AGENT_ORDER, defaultSettings } from "../src/lib/catalog.ts";
import type { AgentId, NodeStatus } from "../src/lib/types.ts";

const idle = Object.fromEntries(AGENT_ORDER.map((id) => [id, "idle"])) as Record<AgentId, NodeStatus>;

test("ready tracker shows six queued stages at 0%", () => {
  const view = deriveBuildTracker({
    lang: "th",
    statuses: idle,
    enabled: defaultSettings().enabled,
    running: false,
    paused: false,
    clock: emptyBuildClock(),
    hasArtifacts: false,
    now: 1_000,
  });
  assert.equal(view.phase, "ready");
  assert.equal(view.percent, 0);
  assert.equal(view.stepLabel, "ขั้นที่ 0 / 6");
  assert.equal(view.stages.length, 6);
  assert.equal(view.stages.every((stage) => stage.statusLabel === "รอคิว"), true);
  assert.match(view.action, /พร้อมเริ่มสร้างแมพ/);
  assert.equal(BUILD_STAGES[1]?.titleTh, "ปั้นโมเดล 3D ด้วย Blender 5.3");
});

test("live tracker reports the active specialist, action, and ticking elapsed time", () => {
  let clock = startBuildClock(10_000);
  clock = markStageStart(clock, "sculptor", 12_000);
  const view = deriveBuildTracker({
    lang: "th",
    statuses: { ...idle, director: "done", planner: "done", artist: "done", sculptor: "running" },
    enabled: defaultSettings().enabled,
    running: true,
    paused: false,
    clock,
    hasArtifacts: false,
    now: 25_000,
  });
  assert.equal(view.phase, "running");
  assert.equal(view.activeAgentName, "ปั้นโมเดล Blender 5.3");
  assert.equal(view.copilot, "Grok + GPT 6.3 Astra Co-Pilot");
  assert.match(view.action, /Blender 5.3/);
  assert.equal(view.elapsedLabel, "00:15");
  assert.equal(view.stages[1]?.statusLabel, "กำลังทำ");
  assert.equal(view.stages[0]?.statusLabel, "เสร็จแล้ว");
  assert.ok(view.percent > 0 && view.percent < 100);
});

test("finished tracker keeps total build time and completed stage durations", () => {
  let clock = startBuildClock(1_000);
  const enabled = defaultSettings().enabled;
  let statuses = { ...idle };
  let now = 1_000;
  for (const agent of AGENT_ORDER) {
    clock = markStageStart(clock, agent, now);
    now += 1_000;
    statuses = { ...statuses, [agent]: "done" };
    clock = markStageProgress(clock, statuses, enabled, now);
  }
  clock = finishBuildClock(clock, statuses, enabled, now);
  const view = deriveBuildTracker({
    lang: "th",
    statuses,
    enabled,
    running: false,
    paused: false,
    clock,
    hasArtifacts: true,
    now: now + 5_000,
  });
  assert.equal(view.phase, "done");
  assert.equal(view.percent, 100);
  assert.equal(view.stepLabel, "ขั้นที่ 6 / 6");
  assert.equal(view.stages.every((stage) => stage.statusLabel === "เสร็จแล้ว"), true);
  assert.equal(view.totalLabel, formatClock(now - 1_000));
  assert.ok(view.stages.every((stage) => stage.durationMs != null && stage.durationMs > 0));
});

test("stopped tracker freezes elapsed time and marks the active stage stopped", () => {
  let clock = startBuildClock(10_000);
  clock = markStageStart(clock, "sculptor", 12_000);
  clock = stopBuildClock(clock, 18_000);
  const view = deriveBuildTracker({
    lang: "th",
    statuses: { ...idle, director: "done", planner: "done", artist: "done", sculptor: "idle" },
    enabled: defaultSettings().enabled,
    running: false,
    paused: false,
    clock,
    hasArtifacts: false,
    now: 40_000,
  });
  assert.equal(view.phase, "stopped");
  assert.equal(view.elapsedLabel, "00:08");
  assert.equal(view.stages[1]?.status, "stopped");
  assert.equal(view.stages[1]?.statusLabel, "หยุดการสร้างแล้ว");
  assert.match(view.action, /หยุดการสร้างแล้ว/);
  assert.equal(view.totalLabel, "—");
  assert.equal(clock.stopped, true);
  assert.equal(clock.finishedAt, 18_000);
});
