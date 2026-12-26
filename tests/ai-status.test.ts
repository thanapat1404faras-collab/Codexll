import assert from "node:assert/strict";
import test from "node:test";
import {
  checkEngine,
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
    probe: async () => {
      throw new Error("probe should not run without a key");
    },
  });
  assert.deepEqual(payload.grok.configured, false);
  assert.equal(payload.grok.live, false);
  assert.equal(payload.grok.mode, "fallback");
  assert.equal(payload.codex.configured, false);
  assert.equal(payload.codex.live, false);
  assert.equal(payload.codex.mode, "fallback");
});

test("configured keys run a real probe and never leak the secret", async () => {
  const secret = "sk-test-secret-value-do-not-leak";
  const seen: string[] = [];
  const status = await checkEngine({
    apiKey: secret,
    url: "https://api.openai.com/v1/models",
    probe: async (url, key) => {
      seen.push(url);
      assert.equal(key, secret);
      return { ok: true, status: 200 };
    },
  });
  assert.equal(status.configured, true);
  assert.equal(status.live, true);
  assert.equal(typeof status.latencyMs, "number");
  assert.equal(statusContainsSecret(status, [secret]), false);
  assert.deepEqual(seen, ["https://api.openai.com/v1/models"]);
});

test("failed live checks stay configured but not live", async () => {
  const status = await checkEngine({
    apiKey: "xai-secret",
    url: "https://api.x.ai/v1/models",
    probe: async () => ({ ok: false, status: 401 }),
  });
  assert.equal(status.configured, true);
  assert.equal(status.live, false);
  assert.equal(status.error, "unauthorized");
  assert.equal(statusContainsSecret(status, ["xai-secret"]), false);
});

test("status cache reuses the same payload inside 30 seconds", async () => {
  resetAiStatusCache();
  let probes = 0;
  const env = { XAI_API_KEY: "xai-one", OPENAI_API_KEY: "oa-one" };
  const probe = async () => {
    probes += 1;
    return { ok: true, status: 200 };
  };
  const first = await getAiStatus({ env, probe, now: () => 1_000 });
  const second = await getAiStatus({ env, probe, now: () => 20_000 });
  assert.equal(first.checkedAt, second.checkedAt);
  assert.equal(probes, 2);
  resetAiStatusCache();
});

test("env reader only looks at the named server keys", () => {
  assert.deepEqual(readServerAiKeys({ XAI_API_KEY: " a ", OPENAI_API_KEY: "b" }), { grok: "a", codex: "b" });
  assert.equal(fallbackStatus("2026-01-01T00:00:00.000Z").mode, "fallback");
});
