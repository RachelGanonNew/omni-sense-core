import fs from "node:fs";
import pathModule from "node:path";
import { dataPath } from "./dataDir";
import { transitionSuggestionOutcome, transitionSuggestionRecord, type SuggestionOutcome, type SuggestionRecord, type SuggestionRatingResult } from "./suggestionLifecycle";
export { transitionSuggestionOutcome, transitionSuggestionRecord } from "./suggestionLifecycle";
export type { SuggestionOutcome, SuggestionRecord, SuggestionRatingResult } from "./suggestionLifecycle";

const TTL_SECONDS = 24 * 60 * 60;

function redisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL?.replace(/\/$/, "");
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url, token } : null;
}

function redisKey(id: string) {
  return "omni:suggestion:v1:" + id;
}

async function redisCommand(path: string, method = "POST", body?: unknown) {
  const cfg = redisConfig();
  if (!cfg) throw new Error("redis_not_configured");
  const response = await fetch(cfg.url + "/" + path, {
    method,
    headers: {
      Authorization: "Bearer " + cfg.token,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error("suggestion_store_unavailable");
  return response.json() as Promise<{ result?: unknown }>;
}

function recordPath(id: string) {
  return dataPath("suggestions", id + ".json");
}

function writeLocal(record: SuggestionRecord) {
  const file = recordPath(record.id);
  fs.mkdirSync(pathModule.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(record), "utf8");
}

export async function createSuggestionRecord(id: string, now = Date.now()): Promise<boolean> {
  const record: SuggestionRecord = {
    id,
    createdAt: now,
    expiresAt: now + TTL_SECONDS * 1000,
    status: "pending",
  };
  const cfg = redisConfig();
  if (cfg) {
    try {
      const result = await redisCommand(
        "set/" + encodeURIComponent(redisKey(id)) + "/" +
          encodeURIComponent(JSON.stringify(record)) + "/EX/" + TTL_SECONDS + "/NX",
      );
      return result.result === "OK";
    } catch {
      return false;
    }
  }
  try {
    writeLocal(record);
    return true;
  } catch {
    return false;
  }
}

const RATE_SCRIPT = [
  "local raw = redis.call('GET', KEYS[1])",
  "if not raw then return 'not_found' end",
  "local ok, record = pcall(cjson.decode, raw)",
  "if not ok or type(record) ~= 'table' then return 'not_found' end",
  "if tonumber(record.expiresAt or 0) <= tonumber(ARGV[2]) then return 'expired' end",
  "if record.status ~= 'pending' then return 'already_rated' end",
  "record.status = 'rated'",
  "record.rating = ARGV[1]",
  "record.ratedAt = tonumber(ARGV[2])",
  "local ttl = math.max(1, math.ceil((tonumber(record.expiresAt) - tonumber(ARGV[2])) / 1000))",
  "redis.call('SET', KEYS[1], cjson.encode(record), 'EX', ttl)",
  "return 'recorded'",
].join("\n");

export async function rateSuggestionRecord(
  id: string,
  rating: "up" | "down",
  now = Date.now(),
): Promise<SuggestionRatingResult> {
  const cfg = redisConfig();
  if (cfg) {
    try {
      const result = await redisCommand(
        "eval/" + encodeURIComponent(RATE_SCRIPT) + "/1/" +
          encodeURIComponent(redisKey(id)) + "/" + rating + "/" + now,
      );
      const value = result.result;
      if (value === "recorded" || value === "not_found" || value === "expired" || value === "already_rated") {
        return value;
      }
      throw new Error("invalid_suggestion_store_response");
    } catch {
      return "unavailable";
    }
  }

  try {
    const path = recordPath(id);
    if (!fs.existsSync(path)) return "not_found";
    const record = JSON.parse(fs.readFileSync(path, "utf8")) as SuggestionRecord;
    const transition = transitionSuggestionRecord(record, rating, now);
    if (transition.result === "recorded" && transition.record) {
      writeLocal(transition.record);
    }
    return transition.result;
  } catch {
    return "not_found";
  }
}

const OUTCOME_SCRIPT = [
  "local raw = redis.call('GET', KEYS[1])",
  "if not raw then return 'not_found' end",
  "local ok, record = pcall(cjson.decode, raw)",
  "if not ok or type(record) ~= 'table' then return 'not_found' end",
  "if tonumber(record.expiresAt or 0) <= tonumber(ARGV[2]) then return 'expired' end",
  "if record.status ~= 'pending' then return 'already_rated' end",
  "record.status = ARGV[1]",
  "record.finalizedAt = tonumber(ARGV[2])",
  "local ttl = math.max(1, math.ceil((tonumber(record.expiresAt) - tonumber(ARGV[2])) / 1000))",
  "redis.call('SET', KEYS[1], cjson.encode(record), 'EX', ttl)",
  "return 'recorded'",
].join("\n");

export async function recordSuggestionOutcome(
  id: string,
  outcome: SuggestionOutcome,
  now = Date.now(),
): Promise<SuggestionRatingResult> {
  const cfg = redisConfig();
  if (cfg) {
    try {
      const result = await redisCommand(
        "eval/" + encodeURIComponent(OUTCOME_SCRIPT) + "/1/" +
          encodeURIComponent(redisKey(id)) + "/" + outcome + "/" + now,
      );
      const value = result.result;
      if (value === "recorded" || value === "not_found" || value === "expired" || value === "already_rated") {
        return value;
      }
      throw new Error("invalid_suggestion_store_response");
    } catch {
      return "unavailable";
    }
  }

  try {
    const file = recordPath(id);
    if (!fs.existsSync(file)) return "not_found";
    const record = JSON.parse(fs.readFileSync(file, "utf8")) as SuggestionRecord;
    const transition = transitionSuggestionOutcome(record, outcome, now);
    if (transition.result === "recorded" && transition.record) {
      writeLocal(transition.record);
    }
    return transition.result;
  } catch {
    return "not_found";
  }
}
