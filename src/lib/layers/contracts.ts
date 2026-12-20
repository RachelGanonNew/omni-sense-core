export type PrivacyMode = "cloud" | "local" | "off";

export type AudioFeatures = {
  intensityPct?: number;
  speaking?: boolean;
  interruption?: boolean;
};

export type VisualContext = {
  scene?: string;
  objects?: string[];
  [key: string]: unknown;
};

export type ObservationInput = {
  audioDynamics?: AudioFeatures;
  visionHints?: VisualContext;
  transcript?: string;
  /** Transient base64 image input; never persist this to interaction memory. */
  images?: Array<{ mimeType: string; data: string }>;
};

export type UserContext = {
  systemInstruction: string;
  preferences: Record<string, unknown>;
  historySnippet: string;
};

export type Insight = {
  insight_type: string;
  observation: string;
  analysis: string;
  action_recommendation: string;
  confidence?: number;
};

export type ReasoningRequest = {
  systemInstruction: string;
  context: UserContext;
  observation: ObservationInput;
  longMemory: string;
  images?: Array<{ mimeType: string; data: string }>;
  tuning?: string;
};

export interface ReasoningProvider {
  analyze(request: ReasoningRequest): Promise<Insight>;
  generateText(prompt: string): Promise<string>;
  scoreConfidence(insight: Insight): Promise<number>;
}

export interface InteractionMemory {
  buildSnippet(preferences: Record<string, unknown>, limit: number, maxChars: number): Promise<string>;
  append(kind: string, input: unknown, output: unknown, preferences: Record<string, unknown>, meta?: Record<string, unknown>): Promise<void>;
}
