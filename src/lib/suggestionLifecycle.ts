export type SuggestionRecord = {
  id: string;
  createdAt: number;
  expiresAt: number;
  status: "pending" | "rated";
  rating?: "up" | "down";
  ratedAt?: number;
};

export type SuggestionRatingResult = "recorded" | "not_found" | "expired" | "already_rated" | "unavailable";

export function transitionSuggestionRecord(
  record: SuggestionRecord,
  rating: "up" | "down",
  now = Date.now(),
): { result: SuggestionRatingResult; record?: SuggestionRecord } {
  if (record.expiresAt <= now) return { result: "expired" };
  if (record.status !== "pending") return { result: "already_rated" };
  return {
    result: "recorded",
    record: { ...record, status: "rated", rating, ratedAt: now },
  };
}
