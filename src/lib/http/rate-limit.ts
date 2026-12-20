import { createHash } from "node:crypto";

type Bucket = { count: number; resetAt: number };
const localBuckets = new Map<string, Bucket>();

function clientAddress(request: Request): string {
  return request.headers.get("x-real-ip")?.trim()
    || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || "unknown";
}

function hashedKey(ip: string, scope: string): string {
  const digest = createHash("sha256").update(ip).digest("hex").slice(0, 32);
  return "omni:rate:" + scope + ":" + digest;
}

function localCheck(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const current = localBuckets.get(key);
  if (!current || current.resetAt <= now) {
    localBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  current.count++;
  if (localBuckets.size > 5000) {
    for (const [entryKey, bucket] of localBuckets) {
      if (bucket.resetAt <= now) localBuckets.delete(entryKey);
    }
  }
  return current.count <= limit;
}

export async function rateLimitRequest(
  request: Request,
  scope: string,
  limit = 30,
  windowMs = 60_000,
): Promise<{ allowed: boolean; retryAfter: number }> {
  const key = hashedKey(clientAddress(request), scope);
  const retryAfter = Math.max(1, Math.ceil(windowMs / 1000));
  const url = process.env.UPSTASH_REDIS_REST_URL?.replace(/\/$/, "");
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (url && token) {
    try {
      const response = await fetch(url + "/incr/" + encodeURIComponent(key), {
        method: "POST",
        headers: { Authorization: "Bearer " + token },
      });
      if (!response.ok) throw new Error("rate_limit_store_unavailable");
      const payload = await response.json() as { result?: unknown };
      const count = Number(payload.result);
      if (!Number.isFinite(count)) throw new Error("rate_limit_store_invalid_response");
      if (count === 1) {
        const seconds = Math.max(1, Math.ceil(windowMs / 1000));
        const expiry = await fetch(url + "/expire/" + encodeURIComponent(key) + "/" + seconds, {
          method: "POST",
          headers: { Authorization: "Bearer " + token },
        });
        if (!expiry.ok) throw new Error("rate_limit_expiry_failed");
      }
      return { allowed: count <= limit, retryAfter };
    } catch {
      // Keep the service available if Redis is temporarily unavailable.
      // The local fallback is process-scoped and therefore weaker across instances.
    }
  }

  return { allowed: localCheck(key, limit, windowMs), retryAfter };
}
