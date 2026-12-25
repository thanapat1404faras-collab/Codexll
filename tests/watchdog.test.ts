import assert from "node:assert/strict";
import test from "node:test";
import { AGENT_ORDER } from "../src/lib/catalog.ts";
import { demoOutput } from "../src/lib/pipeline.ts";
import { isQuotaError, QuotaError } from "../src/lib/quota.ts";
import {
  expandBrief,
  MAX_REPLACEMENTS,
  replacementNote,
  runWithWatchdog,
  shouldReplaceRole,
  validateAgentOutput,
} from "../src/lib/watchdog.ts";

test("expands a short map name and topic into a complete brief", () => {
  const brief = expandBrief("เมืองอนาคต", "Obby หนีลาวา", "th");
  assert.match(brief, /เมืองอนาคต/);
  assert.match(brief, /Obby หนีลาวา/);
  assert.match(brief, /โซน/);
  assert.match(brief, /ห้ามถามคำถามเพิ่ม/);
  assert.equal(/\bTODO\b/.test(brief), false);
});

test("accepts a complete role output and rejects empty, refusal, and stub results", () => {
  const good = validateAgentOutput("director", {
    summary: "วางคอนเซปต์เมืองอนาคตแล้ว",
    json: {
      title: "เมืองอนาคต",
      theme: "cyber",
      goal: "หนีลาวา",
      rules: ["มีจุดเกิด"],
      loop: "jump",
      winCondition: "ถึงเส้นชัย",
    },
  });
  assert.equal(good.ok, true);

  const empty = validateAgentOutput("builder", { summary: "", json: {} });
  assert.equal(empty.ok, false);

  const refusal = validateAgentOutput("scripter", {
    summary: "ขอโทษ ไม่สามารถเขียนสคริปต์ได้",
    json: { scripts: [{ name: "Main" }] },
  });
  assert.equal(refusal.ok, false);

  const stub = validateAgentOutput("animator", {
    summary: "TODO later",
    json: { rigs: ["Motor6D"], clips: [] },
  });
  assert.equal(stub.ok, false);
});

test("quota errors stay quota errors and are not treated as replaceable stalls", () => {
  assert.equal(MAX_REPLACEMENTS, 2);
  assert.equal(isQuotaError(new QuotaError("quota_exhausted", 5)), true);
  assert.equal(isQuotaError(new Error("role_timeout")), false);
  assert.equal(shouldReplaceRole(new QuotaError("quota_exhausted", 5)), false);
  assert.equal(shouldReplaceRole(new Error("429")), false);
  assert.equal(shouldReplaceRole(new Error("role_timeout")), true);
  assert.equal(shouldReplaceRole(null, { ok: false, reasons: ["สรุปว่าง"] }), true);
  assert.equal(replacementNote(1, "th"), "ถอนตัว · เปลี่ยนตัวใหม่แทน · ผ่านการตรวจสอบ");
  assert.equal(replacementNote(2, "th"), "ถอนตัว · เปลี่ยนตัวใหม่แทน · ผ่านการตรวจสอบ");
});

test("replaces a failed role up to two times and keeps quota errors paused", async () => {
  const good = {
    summary: "ผู้กำกับตัดสินใจธีมเมืองอนาคตแล้ว",
    json: {
      title: "เมืองอนาคต",
      theme: "cyber",
      goal: "หนีลาวา",
      rules: ["มีจุดเกิด"],
      loop: "jump",
      winCondition: "ถึงเส้นชัย",
    },
  };
  let calls = 0;
  const recovered: string[] = [];
  const result = await runWithWatchdog({
    agent: "director",
    lang: "th",
    onRecover: (mode) => recovered.push(mode),
    execute: async () => {
      calls += 1;
      if (calls < 3) return { summary: "ขอโทษ ไม่สามารถทำได้", json: {} };
      return good;
    },
  });
  assert.equal(calls, 3);
  assert.deepEqual(recovered, ["replace", "replace"]);
  assert.equal(result.replacements, 2);
  assert.equal(result.recovery, "replace");
  assert.match(result.summary, /ถอนตัว · เปลี่ยนตัวใหม่แทน/);

  await assert.rejects(
    () =>
      runWithWatchdog({
        agent: "director",
        lang: "th",
        execute: async () => {
          throw new QuotaError("quota_exhausted", 4);
        },
      }),
    (err: unknown) => err instanceof QuotaError,
  );
});

test("demo role outputs pass the watchdog for every pipeline role", () => {
  const handoff: Record<string, unknown> = {};
  for (const agent of AGENT_ORDER) {
    const output = demoOutput(agent, expandBrief("เมืองอนาคต", "Obby หนีลาวา", "th"), "th", { ...handoff, mapName: "เมืองอนาคต" });
    const check = validateAgentOutput(agent, output);
    assert.equal(check.ok, true, `${agent}: ${check.reasons.join(", ")}`);
    assert.match(output.summary, /ตัดสินใจ/);
    assert.match(output.summary, /สร้าง/);
    assert.match(output.summary, /ผ่านการตรวจสอบ/);
    Object.assign(handoff, output.json);
  }
  const director = demoOutput("director", expandBrief("เมืองอนาคต", "", "th"), "th", { mapName: "เมืองอนาคต" });
  assert.equal(director.json.title, "เมืองอนาคต");
});
