import fs from "fs";
import path from "path";
import { dataPath } from "./dataDir";

export type Policy = {
  id: string;
  intent: string;
  triggers: any; // JSON predicate spec
  actions: any[]; // array of { name, args }
  safeguards?: { cooldownMs?: number; maxFirings?: number; privacy?: "off"|"local"|"cloud" };
  verify?: { claim: string };
  ttlMs: number;
  priority?: number;
  createdAt: number;
  expiresAt: number;
  lastFiredAt?: number;
  fireCount?: number;
};

function dataFile() {
  const p = dataPath("policies.json");
  const dir = path.dirname(p);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(p)) fs.writeFileSync(p, "[]", { encoding: "utf8" });
  return p;
}

export function listPolicies(): Policy[] {
  try {
    const p = dataFile();
    const raw = fs.readFileSync(p, "utf8") || "[]";
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function savePolicies(items: Policy[]): void {
  const p = dataFile();
  fs.writeFileSync(p, JSON.stringify(items, null, 2));
}

export function addPolicy(pol: Policy): Policy {
  const items = listPolicies();
  const existingIdx = items.findIndex((x) => x.id === pol.id);
  if (existingIdx >= 0) items[existingIdx] = pol; else items.push(pol);
  savePolicies(items);
  return pol;
}

export function removeExpiredPolicies(now = Date.now()): void {
  const items = listPolicies();
  const kept = items.filter((p) => p.expiresAt > now && (p.safeguards?.maxFirings ? (p.fireCount || 0) < (p.safeguards!.maxFirings as number) : true));
  if (kept.length !== items.length) savePolicies(kept);
}

export function markPolicyFired(id: string): void {
  const items = listPolicies();
  const idx = items.findIndex((p) => p.id === id);
  if (idx >= 0) {
    const it = items[idx];
    it.lastFiredAt = Date.now();
    it.fireCount = (it.fireCount || 0) + 1;
    items[idx] = it;
    savePolicies(items);
  }
}

export function validatePolicySafety(pol: Policy): { ok: boolean; error?: string } {
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(pol.id)) return { ok: false, error: "invalid_id" };
  if (typeof pol.intent !== "string" || !pol.intent.trim() || pol.intent.length > 500) {
    return { ok: false, error: "invalid_intent" };
  }
  if (!pol.triggers || typeof pol.triggers !== "object" || Array.isArray(pol.triggers)) {
    return { ok: false, error: "invalid_triggers" };
  }
  if (!Array.isArray(pol.actions) || pol.actions.length < 1 || pol.actions.length > 10) {
    return { ok: false, error: "invalid_actions" };
  }
  const allowedTools = new Set([
    "web.search", "calendar.create_event", "memory.write", "agent.event",
    "tasks.create", "tasks.update_status", "notes.write", "agent.verify_step",
  ]);
  for (const action of pol.actions) {
    if (!action || typeof action !== "object" || !allowedTools.has(String(action.name))) {
      return { ok: false, error: "unsupported_action" };
    }
    if (action.args !== undefined && (!action.args || typeof action.args !== "object" || Array.isArray(action.args))) {
      return { ok: false, error: "invalid_action_args" };
    }
  }
  if (!Number.isFinite(pol.ttlMs) || pol.ttlMs < 1000 || pol.ttlMs > 7 * 24 * 60 * 60 * 1000) {
    return { ok: false, error: "invalid_ttl" };
  }
  if (pol.priority !== undefined && (!Number.isFinite(pol.priority) || pol.priority < 0 || pol.priority > 10)) {
    return { ok: false, error: "invalid_priority" };
  }
  if (pol.safeguards?.privacy && !["off", "local", "cloud"].includes(pol.safeguards.privacy)) {
    return { ok: false, error: "invalid_privacy_scope" };
  }
  if (pol.safeguards?.cooldownMs !== undefined &&
      (!Number.isFinite(pol.safeguards.cooldownMs) || pol.safeguards.cooldownMs < 0 || pol.safeguards.cooldownMs > 24 * 60 * 60 * 1000)) {
    return { ok: false, error: "invalid_cooldown" };
  }
  if (pol.safeguards?.maxFirings !== undefined &&
      (!Number.isInteger(pol.safeguards.maxFirings) || pol.safeguards.maxFirings < 1 || pol.safeguards.maxFirings > 100)) {
    return { ok: false, error: "invalid_max_firings" };
  }

  const txt = (pol.intent + " " + JSON.stringify(pol.actions)).toLowerCase();
  if (/(diagnos|prescrib|medical advice|therapy)/.test(txt)) return { ok: false, error: "forbidden_scope" };
  if (/(demograph|ethnic|religion|political)/.test(txt)) return { ok: false, error: "sensitive_inference" };
  return { ok: true };
}
