import { appendInteraction, buildLongMemorySnippet } from "../../longMemory";
import type { InteractionMemory } from "../contracts";

export const interactionMemory: InteractionMemory = {
  buildSnippet(preferences, limit, maxChars) {
    return buildLongMemorySnippet({ preferences, limit, maxChars });
  },
  async append(kind, input, output, preferences, meta = {}) {
    await appendInteraction(kind, { input, output, meta, preferences }, { maxItems: 800 });
  },
};
