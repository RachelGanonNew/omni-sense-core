export type Insight = {
  insight_type: "Social" | "Logistical" | "Safety" | "Strategic" | string;
  observation: string;
  analysis: string;
  action_recommendation: string;
  confidence?: number;
};

export function coerceInsight(raw: any): Insight {
  const def: Insight = {
    insight_type: String(raw?.insight_type || "Social"),
    observation: String(raw?.observation || ""),
    analysis: String(raw?.analysis || ""),
    action_recommendation: String(raw?.action_recommendation || ""),
  };
  return def;
}

// Simple IP rate limiting helper (memory-only, dev-friendly)
const lastHit = new Map<string, number>();
export function allowRequest(ip: string, key: string, msGap = 400): boolean {
  const k = `${ip}:${key}`;
  const now = Date.now();
  const prev = lastHit.get(k) || 0;
  if (now - prev < msGap) return false;
  lastHit.set(k, now);
  return true;
}
