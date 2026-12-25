import assert from "node:assert/strict";
import test from "node:test";
import { isQuotaError, isQuotaText, parseRetryAfter, QuotaError } from "../src/lib/quota.ts";

test("detects Astra quota and rate-limit responses", () => {
  assert.equal(isQuotaText(429, "slow down"), true);
  assert.equal(isQuotaText(502, '{"error":{"code":"insufficient_quota"}}'), true);
  assert.equal(isQuotaText(502, '{"error":{"code":"rate_limit_exceeded"}}'), true);
  assert.equal(isQuotaText(500, "upstream failed"), false);
});

test("reads retry-after seconds and leaves missing values empty", () => {
  assert.equal(parseRetryAfter("12"), 12);
  assert.equal(parseRetryAfter(null, "retry-after: 8"), 8);
  assert.equal(parseRetryAfter(null, "no wait"), null);
});

test("recognizes quota errors without treating ordinary failures as quota", () => {
  assert.equal(isQuotaError(new QuotaError("quota_exhausted", 9)), true);
  assert.equal(isQuotaError(new Error("quota_exhausted")), true);
  assert.equal(isQuotaError(new Error("live_failed")), false);
  assert.equal(isQuotaError(new Error("rate_limited")), true);
  assert.equal(isQuotaError(new Error("local_429")), true);
});
