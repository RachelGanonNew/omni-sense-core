export type PairDescriptionType = "offer" | "answer";

export type PairDescription = {
  type: PairDescriptionType;
  sdp: string;
};

const SESSION_ID_PATTERN = /^s_[A-Za-z0-9_-]{8,64}$/;
const MAX_SDP_CHARS = 24 * 1024;

export function isValidPairSessionId(value: unknown): value is string {
  return typeof value === "string" && SESSION_ID_PATTERN.test(value);
}

export function parsePairDescription(
  value: unknown,
  expectedType: PairDescriptionType,
): PairDescription | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;
  if (candidate.type !== expectedType || typeof candidate.sdp !== "string") return null;
  const sdp = candidate.sdp;
  if (!sdp.trim() || sdp.length > MAX_SDP_CHARS) return null;
  return { type: expectedType, sdp };
}
