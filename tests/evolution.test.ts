import assert from "node:assert/strict";
import test from "node:test";
import { AGENT_ORDER } from "../src/lib/catalog.ts";
import {
  createEvolutionState,
  evolveAfterBuild,
  evolutionPromptLine,
  learnedRuleFromOutput,
  normalizeEvolutionState,
  STAGNANT_REPLACE_NOTE_TH,
  versionLabel,
} from "../src/lib/evolution.ts";
import { demoOutput } from "../src/lib/pipeline.ts";

const ids = (() => {
  let n = 0;
  return (agent: string) => `${agent}-fixed-${++n}`;
})();

test("starts every Grok and Codex role at v1 with a baseline rule", () => {
  const state = createEvolutionState(1, ids);
  assert.equal(AGENT_ORDER.length, 11);
  for (const agent of AGENT_ORDER) {
    assert.equal(versionLabel(state[agent]), "v1");
    assert.ok(state[agent].agentInstanceId.startsWith(agent));
    assert.ok(state[agent].learnedRules.length >= 1);
    assert.equal(state[agent].stagnantRuns, 0);
    assert.equal(state[agent].replacedCount, 0);
  }
});

test("a finished map build records a learned rule and bumps each role version", () => {
  const state = createEvolutionState(1, ids);
  const results = Object.fromEntries(
    AGENT_ORDER.map((agent) => [agent, { output: demoOutput(agent, "เมืองอนาคต", "th", { mapName: "เมืองอนาคต" }), valid: true }]),
  );
  const evolved = evolveAfterBuild(state, results, 2, ids);
  for (const agent of AGENT_ORDER) {
    assert.equal(versionLabel(evolved.state[agent]), "v2");
    assert.ok(evolved.state[agent].learnedRules.length > state[agent].learnedRules.length);
    assert.equal(evolved.state[agent].stagnantRuns, 0);
  }
  const prompt = evolutionPromptLine(evolved.state, "builder");
  assert.match(prompt, /builder v2/);
  assert.ok(prompt.length <= 80);
  assert.ok(evolved.state.builder.learnedRules.some((rule) => prompt.includes(rule)));
});

test("the next build prompt carries learned rules from the previous version", () => {
  const first = createEvolutionState(1, ids);
  const output = demoOutput("scripter", "Obby", "th", { mapName: "Obby" });
  const evolved = evolveAfterBuild(first, { scripter: { output, valid: true } }, 2, ids);
  const line = evolutionPromptLine(evolved.state);
  assert.match(line, /scripter v2/);
  assert.ok(evolved.state.scripter.learnedRules.some((rule) => line.includes(rule)));
  assert.match(learnedRuleFromOutput("animator", demoOutput("animator", "Obby", "th", {}), 1), /Motor6D|Animation|ตัดสินใจ|ใช้/);
});

test("a quality drop or two stagnant runs deletes the agent and spawns a fresh instance", () => {
  const start = createEvolutionState(1, ids);
  const previousId = start.hunter.agentInstanceId;
  const dropped = evolveAfterBuild(
    { ...start, hunter: { ...start.hunter, qualityScore: 90 } },
    { hunter: { output: { summary: "สั้น", json: { ok: true, issues: [], checks: ["syntax"] } }, valid: true } },
    2,
    ids,
  );
  assert.notEqual(dropped.state.hunter.agentInstanceId, previousId);
  assert.equal(dropped.state.hunter.replacedCount, 1);
  assert.equal(dropped.state.hunter.stagnantRuns, 0);
  assert.ok(dropped.events.some((event) => event.agent === "hunter" && event.text === STAGNANT_REPLACE_NOTE_TH));
  assert.equal(versionLabel(dropped.state.hunter), "v2");

  const failed = evolveAfterBuild(start, { vfx: { output: null, valid: false } }, 3, ids);
  assert.notEqual(failed.state.vfx.agentInstanceId, start.vfx.agentInstanceId);
  assert.equal(failed.state.vfx.replacedCount, 1);
  assert.ok(failed.events.some((event) => event.agent === "vfx" && event.text === STAGNANT_REPLACE_NOTE_TH));
});

test("two valid runs with no new lesson replace the stagnant role", () => {
  const start = createEvolutionState(1, ids);
  const same = { summary: "สั้นมากแต่ผ่านการตรวจแล้ว", json: { zones: [{ id: "spawn" }], spawn: [0, 0, 0], routes: ["a"] } };
  const known = learnedRuleFromOutput("planner", same, 1, []);
  const stuck = {
    ...start,
    planner: {
      ...start.planner,
      qualityScore: 40,
      learnedRules: [
        known,
        "เว้นระยะจุดเกิดกับจุดหมายให้อ่านเส้นทางได้ทันที",
        "แยกโซนพักกับโซนท้าทายไม่ให้ผู้เล่นหลง",
        "กำหนดขนาดโซนให้พอสำหรับทางเดินและจุดสังเกต",
        "เว้นระยะจุดเกิดกับจุดหมายให้อ่านเส้นทางได้ทันที · รอบที่ 2",
      ],
    },
  };
  assert.equal(learnedRuleFromOutput("planner", same, 1, stuck.planner.learnedRules), stuck.planner.learnedRules.at(-1));
  const first = evolveAfterBuild(stuck, { planner: { output: same, valid: true } }, 4, ids);
  assert.equal(first.state.planner.agentInstanceId, stuck.planner.agentInstanceId);
  assert.equal(first.state.planner.stagnantRuns, 1);
  const second = evolveAfterBuild(first.state, { planner: { output: same, valid: true } }, 5, ids);
  assert.notEqual(second.state.planner.agentInstanceId, stuck.planner.agentInstanceId);
  assert.equal(second.state.planner.replacedCount, 1);
  assert.ok(second.events.some((event) => event.agent === "planner" && event.text === STAGNANT_REPLACE_NOTE_TH));
});

test("stored evolution state is restored and missing roles are refilled", () => {
  const state = createEvolutionState(1, ids);
  state.artist.version = 4;
  state.artist.learnedRules = ["เก็บ silhouette ของอาคารหลักให้เห็นจากจุดเกิด"];
  const restored = normalizeEvolutionState({ artist: state.artist }, 5, ids);
  assert.equal(versionLabel(restored.artist), "v4");
  assert.equal(restored.artist.learnedRules[0], "เก็บ silhouette ของอาคารหลักให้เห็นจากจุดเกิด");
  assert.equal(versionLabel(restored.packager), "v1");
});
