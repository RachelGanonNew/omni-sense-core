import type { ReasoningProvider } from "../contracts";
import { GeminiReasoningProvider } from "./gemini-provider";

let cachedProvider: ReasoningProvider | null = null;

export function getReasoningProvider(): ReasoningProvider | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  if (!cachedProvider) cachedProvider = new GeminiReasoningProvider(apiKey);
  return cachedProvider;
}
