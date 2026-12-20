import test from "node:test";
import assert from "node:assert/strict";
import { rateLimitRequest } from "../src/lib/http/rate-limit.ts";

function request(ip: string, forwardedFor?: string): Request {
  const headers = new Headers({ "x-real-ip": ip });
  if (forwardedFor) headers.set("x-forwarded-for", forwardedFor);
  return new Request("https://example.test/api/suggest", { headers });
}

test("local fallback allows exactly the configured number of requests", async () => {
  const scope = "unit-threshold-" + crypto.randomUUID();
  const req = request("192.0.2.10");
  const results = await Promise.all(
    Array.from({ length: 4 }, () => rateLimitRequest(req, scope, 3, 60_000)),
  );

  assert.deepEqual(results.map((result) => result.allowed), [true, true, true, false]);
  assert.ok(results.every((result) => result.retryAfter === 60));
});

test("rate limits are isolated by scope and client address", async () => {
  const scope = "unit-isolation-" + crypto.randomUUID();
  const first = request("192.0.2.11", "198.51.100.7, 203.0.113.2");
  const second = request("192.0.2.12");
  const firstResult = await rateLimitRequest(first, scope, 1, 30_000);
  const sameClientAgain = await rateLimitRequest(first, scope, 1, 30_000);
  const differentClient = await rateLimitRequest(second, scope, 1, 30_000);
  const differentScope = await rateLimitRequest(first, scope + "-other", 1, 30_000);

  assert.equal(firstResult.allowed, true);
  assert.equal(sameClientAgain.allowed, false);
  assert.equal(differentClient.allowed, true);
  assert.equal(differentScope.allowed, true);
});

test("uses the first forwarded address when real-ip is absent", async () => {
  const scope = "unit-forwarded-" + crypto.randomUUID();
  const forwarded = new Request("https://example.test", {
    headers: { "x-forwarded-for": "198.51.100.10, 198.51.100.11" },
  });
  const direct = request("198.51.100.10");
  assert.equal((await rateLimitRequest(forwarded, scope, 1)).allowed, true);
  assert.equal((await rateLimitRequest(direct, scope, 1)).allowed, false);
});
