import type { ReasoningProvider } from "../contracts";
import { buildAnalysisContext } from "../context/context-builder";

export type PolicyProposal = {
  id: string;
  intent: string;
  triggers: Record<string, unknown>;
  actions: Array<{ name: string; args: Record<string, unknown> }>;
  safeguards: Record<string, unknown>;
  verify: Record<string, unknown>;
  ttlMs: number;
  priority: number;
};

function offlineProposal(intent: string, ttlMs = 48 * 60 * 60 * 1000, privacy: "local" | "cloud" = "cloud"): PolicyProposal {
  const id = `pol_${Math.random().toString(36).slice(2, 8)}`;
  return {
    id,
    intent,
    triggers: { anyTrue: [{ path: "conflict_suspected" }] },
    actions: [{ name: "notes.write", args: { text: `Policy ${id}: ${intent}` } }],
    safeguards: { cooldownMs: 300000, privacy },
    verify: { claim: `Policy ${id} executed` },
    ttlMs,
    priority: 1,
  };
}

function parseJsonObject(text: string): Record<string, any> | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const value = JSON.parse(text.slice(start, end + 1));
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

export async function proposePolicy(
  intentInput: unknown,
  provider: ReasoningProvider | null,
): Promise<{ proposal: PolicyProposal; offline: boolean }> {
  const intent = String(intentInput ?? "adaptive facilitation").slice(0, 500);
  const context = buildAnalysisContext({});
  if (context.privacy === "off") throw new Error("privacy_off");
  if (context.privacy !== "cloud") {
    return { proposal: offlineProposal(intent, 48 * 60 * 60 * 1000, "local"), offline: true };
  }
  if (!provider) return { proposal: offlineProposal(intent), offline: true };

  const prompt = `You author short-lived, safe, verifiable policies for a daily-assistant. Output JSON with keys: id,intent,triggers,actions,safeguards,verify,ttlMs,priority. Avoid medical or sensitive-inference scopes.\nIntent: ${intent}\nReturn ONLY JSON.`;
  let response = "";
  let delay = 250;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      response = await provider.generateText(prompt);
      break;
    } catch (error) {
      if (attempt === 2) {
        return { proposal: offlineProposal(intent, 24 * 60 * 60 * 1000), offline: true };
      }
      await new Promise((resolve) => setTimeout(resolve, delay));
      delay = Math.min(2000, delay * 2);
    }
  }

  const parsed = parseJsonObject(response);
  if (!parsed) throw new Error("bad_json");

  const proposal: PolicyProposal = {
    id: typeof parsed.id === "string" && parsed.id ? parsed.id.slice(0, 100) : `pol_${Math.random().toString(36).slice(2, 8)}`,
    intent: typeof parsed.intent === "string" ? parsed.intent.slice(0, 500) : intent,
    triggers: parsed.triggers && typeof parsed.triggers === "object" ? parsed.triggers : {},
    actions: Array.isArray(parsed.actions) ? parsed.actions.slice(0, 10) : [],
    safeguards: parsed.safeguards && typeof parsed.safeguards === "object" ? parsed.safeguards : {},
    verify: parsed.verify && typeof parsed.verify === "object" ? parsed.verify : {},
    ttlMs: Number.isFinite(Number(parsed.ttlMs)) ? Math.max(0, Math.min(Number(parsed.ttlMs), 7 * 24 * 60 * 60 * 1000)) : 24 * 60 * 60 * 1000,
    priority: Number.isFinite(Number(parsed.priority)) ? Math.max(0, Math.min(Number(parsed.priority), 10)) : 0,
  };
  return { proposal, offline: false };
}
