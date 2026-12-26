import assert from "node:assert/strict";
import test from "node:test";
import {
  configuredStatus,
  engineStatusFromKey,
  fallbackStatus,
  getAiStatus,
  readServerAiKeys,
  resetAiStatusCache,
  statusContainsSecret,
} from "../src/lib/aiStatus.ts";

test("missing server keys stay honest fallback and never look live", async () => {
  resetAiStatusCache();
  const payload = await getAiStatus({
    env: {},
    bypassCache: true,
  });
  assert.equal(payload.grok.configured, false);
  assert.equal(payload.grok.live, false);
  assert.equal(payload.grok.mode, "fallback");
  assert.equal(payload.codex.configured, false);
  assert.equal(payload.codex.live, false);
  assert.equal(payload.codex.mode, "fallback");
});

test("configured keys report that the key is set and never claim a live API", async () => {
  resetAiStatusCache();
  const secret = "sk-test-secret-value-do-not-leak";
  const payload = await getAiStatus({
    env: { XAI_API_KEY: secret, OPENAI_API_KEY: secret },
    bypassCache: true,
  });
  assert.equal(payload.grok.configured, true);
  assert.equal(payload.grok.live, false);
  assert.equal(payload.grok.mode, "configured");
  assert.equal(payload.codex.configured, true);
  assert.equal(payload.codex.live, false);
  assert.equal(payload.codex.mode, "configured");
  assert.equal(statusContainsSecret(payload, [secret]), false);
});

test("status cache reuses the same payload inside 30 seconds", async () => {
  resetAiStatusCache();
  const env = { XAI_API_KEY: "xai-one", OPENAI_API_KEY: "oa-one" };
  const first = await getAiStatus({ env, now: () => 1_000 });
  const second = await getAiStatus({ env, now: () => 20_000 });
  assert.equal(first.checkedAt, second.checkedAt);
  resetAiStatusCache();
});

test("env reader only looks at the named server keys", () => {
  assert.deepEqual(readServerAiKeys({ XAI_API_KEY: " a ", OPENAI_API_KEY: "b" }), { grok: "a", codex: "b" });
  assert.equal(fallbackStatus("2026-01-01T00:00:00.000Z").mode, "fallback");
  assert.equal(configuredStatus("2026-01-01T00:00:00.000Z").live, false);
  assert.equal(engineStatusFromKey("", "2026-01-01T00:00:00.000Z").mode, "fallback");
});
