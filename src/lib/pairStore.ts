import fs from "fs";
import path from "path";
import { randomBytes } from "crypto";
import { dataPath } from "./dataDir";

export type PairState = {
  sid: string;
  offer?: any;
  answer?: any;
  offerCandidates?: any[];
  answerCandidates?: any[];
  createdAt: number;
  updatedAt: number;
};

function dataFile() {
  const p = dataPath("pair-sessions.json");
  const dir = path.dirname(p);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(p)) fs.writeFileSync(p, "{}", { encoding: "utf8" });
  return p;
}

function loadMap(): Record<string, PairState> {
  try {
    const raw = fs.readFileSync(dataFile(), "utf8") || "{}";
    const obj = JSON.parse(raw);
    return obj && typeof obj === "object" ? obj : {};
  } catch {
    return {};
  }
}

function saveMap(m: Record<string, PairState>) {
  fs.writeFileSync(dataFile(), JSON.stringify(m, null, 2));
}

export function createSession(): PairState {
  const sid = `s_${randomBytes(24).toString("base64url")}`;
  const now = Date.now();
  const state: PairState = { sid, createdAt: now, updatedAt: now } as any;
  const m = loadMap();
  m[sid] = state;
  saveMap(m);
  return state;
}

const SESSION_TTL_MS = 30 * 60_000;

export function getSession(sid: string): PairState | undefined {
  const m = loadMap();
  const session = m[sid];
  if (!session) return undefined;
  if (!Number.isFinite(session.createdAt) || Date.now() - session.createdAt > SESSION_TTL_MS) {
    delete m[sid];
    saveMap(m);
    return undefined;
  }
  return session;
}

export function upsertSession(s: PairState) {
  const m = loadMap();
  s.updatedAt = Date.now();
  m[s.sid] = s;
  saveMap(m);
}
