import { appendInteraction, buildLongMemorySnippet } from "../../longMemory";
import type { InteractionMemory } from "../contracts";

export const interactionMemory: InteractionMemory = {
  buildSnippet(preferences, limit, maxChars) {
    return buildLongMemorySnippet({ preferences, limit, maxChars });
  },
  async append(kind, input, output, preferences, meta = {}) {
    try {
      await appendInteraction(kind, { input, output, meta, preferences }, { maxItems: 800 });
    } catch {
      // Memory persistence is best-effort and must not fail the user-facing analysis.
    }
  },
};
