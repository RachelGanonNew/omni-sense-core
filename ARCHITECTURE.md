# OmniSense Core — Architecture

Deep technical documentation for the Gemini 3 Hackathon submission.

---

## 1. System Design Decisions

### Why Next.js 16 (App Router)

OmniSense requires both a rich client-side UI (real-time mic/cam, WebRTC, TTS) and server-side API routes that call Gemini securely. Next.js App Router gives us:

- **Server-side API routes** — API keys never leave the server; all Gemini calls happen in serverless functions
- **React Server Components** — fast initial load, then hydrate for interactive features
- **Turbopack** — sub-second HMR during development
- **Edge-compatible** — deploys to Vercel with zero config

A pure React SPA would require a separate backend or expose API keys. A Python backend would add deployment complexity and latency for the real-time coaching loop.

### Why Server-Side Gemini Calls

```
Browser → POST /api/omnisense/analyze → Gemini 3 Pro → JSON insight → Browser
```

All Gemini API calls happen server-side for three reasons:

1. **Security** — `GEMINI_API_KEY` is never sent to the client
2. **Rate limiting** — shared endpoint-specific limits use Upstash Redis when configured, with a weaker process-local fallback; this is abuse throttling, not authentication.
3. **Privacy enforcement** — model-backed workflows check privacy mode before external calls; off mode rejects analysis and disables interaction-memory persistence. Exact response behavior is endpoint-specific.

### Privacy Architecture Trade-offs

Three privacy modes create distinct data paths:

```
Cloud Mode:  Browser → Server → Gemini API → Response → Browser
             (model-backed analysis; submitted observations and selected frames may transit Google servers)

Local Mode:  Browser → Server → Heuristic fallback → Browser
             (no external calls, reduced quality)

Off Mode:    Browser → Server → 403 Forbidden
             (zero analysis, maximum privacy)
```

The trade-off is explicit: users choose their comfort level. Audio/video capture is browser-initiated; raw audio/video is not intentionally stored in interaction memory. Depending on the endpoint, structured observations, short transcript snippets, and selected image frames can be sent to the configured Gemini provider. See `PRIVACY.md` for current limits and data-flow details.

---

## 2. Gemini Provider Integration

### Model Configuration

```typescript
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const model = genAI.getGenerativeModel({
  model: process.env.GEMINI_MODEL || "gemini-3.8-flash"
});
```

The provider defaults to `gemini-3.8-flash`; set `GEMINI_MODEL` to override it. The default should be revalidated against the current Google model catalog before each production release.

### Key Gemini 3 Features Leveraged

| Feature | How We Use It |
|---|---|
| **Multimodal reasoning** | `analyze-frames` sends base64 video frames as `inlineData` parts alongside text prompts — true vision+language fusion |
| **Bounded context** | `buildLongMemorySnippet()` injects a bounded interaction-history snippet; the application does not depend on a 1M-token context window |
| **Structured JSON output** | All prompts end with "Return ONLY JSON with keys: ..." — Gemini 3 reliably produces parseable JSON |
| **Function calling patterns** | Agent tools (`tools.ts`) are structured as name+args pairs that Gemini proposes and we execute server-side |
| **Streaming** | `/api/omnisense/analyze/stream` uses SSE to deliver insights as they generate |

### Prompt Engineering

Every analysis prompt follows this structure:

```
[System Instruction]          ← from omnisenseStore (customizable via Trainer)
[User Context]                ← preferences JSON
[History Snippet]             ← short safe-to-share summary
[Live Observations]           ← audio dynamics, vision hints, transcript
[Long-Term Memory]            ← recent interactions from Upstash Redis
[Output Instructions]         ← strict JSON schema + 4-line Social Script format
[Tuning Directive]            ← adaptive based on user feedback (conservative/proactive)
```

The tuning directive is dynamic:

```typescript
// From /api/omnisense/analyze
const fp = sess?.stats?.falsePositives || 0;
const imp = sess?.stats?.improvements || 0;
if (fp - imp >= 3) {
  tuning = "Be more conservative; only output recommendations when highly supported.";
} else if (imp - fp >= 3) {
  tuning = "Be more proactive; suggest specific next actions where appropriate.";
}
```

This is prompt-level calibration from recorded feedback, not model training. Live-suggestion feedback is only used after a minimum sample threshold; it does not guarantee fewer false positives.

### Context Window Optimization

We don't dump raw data into the 1M context window. Instead:

1. **Truncation** — transcripts capped at 220-1000 chars depending on endpoint
2. **Sanitization** — `longMemory.ts` truncates strings to 1200 chars, limits arrays to 24 items, caps object depth at 4
3. **Rolling window** — only last 24-60 interactions included (configurable)
4. **Structured summaries** — `assembleLongContext()` produces a compact string from session + logs + tasks

This keeps prompts under ~4K tokens while preserving the most relevant context.

---

## 3. Autonomous Execution Pipeline

### Overview

OmniSense goes beyond analysis to **execute actions**. The pipeline:

```
Meeting Context (notes + transcript + summary)
    ↓
POST /api/omnisense/autonomous-execute
    ↓
Configured Gemini provider extracts structured action proposals
    ↓
Actions returned to UI as "proposed"
    ↓
User reviews in Action Queue panel
    ↓
Execute individually or "Approve All" (confidence ≥ 70%)
    ↓
POST /api/omnisense/verify-action (thumbs up/down)
    ↓
Feedback stored in feedback.jsonl
    ↓
Future prompts adapt based on accuracy stats
```

### Action Types

| Type | Data Shape | Execution |
|---|---|---|
| `calendar` | `{ date, time, duration, attendees }` | Google Calendar link generated client-side |
| `email` | `{ to, subject, body }` | Draft preview shown; user copies or sends |
| `task` | `{ owner, due, priority, notes }` | Created in local task store via `createTask()` |
| `document` | `{ sections: [{ heading, items }] }` | Rendered as structured meeting minutes |
| `followup` | `{ date, time, duration, agenda }` | Proposed follow-up meeting with calendar link |

### Self-Verification Loop

```
Action Executed
    ↓
UI shows 👍/👎 buttons
    ↓
POST /api/omnisense/verify-action
    ↓
feedbackStore.ts appends to feedback.jsonl
    ↓
feedbackStats() calculates accuracy
    ↓
autonomous-execute reads stats:
  accuracy < 70% → "Be more conservative with confidence scores"
  accuracy ≥ 70% → "Maintain current quality"
```

This is a feedback-informed prompt adjustment, not model training or a guarantee of improved action quality.

### Confidence Scoring

Two layers of confidence:

1. **Gemini self-assessment** — the autonomous-execute prompt asks Gemini to rate each action 0.0-1.0
2. **Historical accuracy** — `feedbackStats()` tracks the ratio of 👍 to total ratings

The UI displays confidence as a progress bar per action. Actions below 70% confidence require manual approval even in "Execute" mode.

---

## 4. Long-Term Memory System

### Architecture

```
Interaction occurs (analyze, suggest, agent step, autonomous action)
    ↓
appendInteraction() called with kind, input, output, meta
    ↓
Upstash Redis available?
  YES → LPUSH to omni:long_memory:v1, LTRIM to 600 items
  NO  → Append to .data/long_memory.jsonl (local fallback)
    ↓
On next prompt, buildLongMemorySnippet() retrieves recent items
    ↓
Formatted as timestamped lines injected into prompt
```

### Why Upstash Redis

- **Serverless-safe** — HTTP REST API, no persistent connections
- **Cross-deployment** — memory persists across Vercel function cold starts
- **Automatic TTL** — LTRIM keeps only the last N items (default 600)
- **Fallback** — if Upstash is unavailable, gracefully falls back to local JSONL

### Data Shape

```typescript
type InteractionEvent = {
  t: number;        // timestamp
  kind: string;     // "omni.analyze", "suggest", "autonomous.execute", etc.
  input?: any;      // sanitized input (truncated, depth-limited)
  output?: any;     // sanitized output
  meta?: any;       // privacy mode, IP, etc.
};
```

All data is sanitized before storage: strings truncated to 1200 chars, arrays to 24 items, object depth to 4 levels.

---

## 5. Session Continuity

### Cross-Session Tracking

`GET /api/omnisense/continuity` provides three modes:

- **summary** — interaction counts, task stats, feedback accuracy, date range
- **timeline** — interactions grouped by day with kind distribution
- **review** — Gemini-generated analysis of patterns, reminders, goal progress, and recommendations

The review mode uses the full long-term memory (up to 60 interactions, 4000 chars) to identify:
- Recurring themes across meetings
- Unresolved action items
- Behavioral patterns
- Proactive follow-up suggestions

---

## 6. Agent Tool System

### Tool Execution Flow

```typescript
// From agent.ts — runAgentStep()
const toolDefs = getToolDefinitions();  // 8 tools
const prompt = buildAgentPrompt(observation, longContext, longMemory);
const response = await callGemini(prompt, toolDefs);

// Parse tool calls from response
for (const call of response.toolCalls) {
  const result = await executeTool(call.name, call.args);
  // Result fed back into next step
}
```

### Available Tools

```typescript
// From tools.ts
const TOOLS = {
  "web.search":          // Google CSE or Wikipedia lookup
  "calendar.create_event": // Create calendar event stub in .data/
  "memory.write":        // Write tagged memory item to .data/
  "agent.event":         // Emit timeline event to agentStore
  "tasks.create":        // Create task in taskStore
  "tasks.update_status": // Update task status
  "notes.write":         // Append timestamped note
  "agent.verify_step":   // Record verification claim (pass/fail + evidence)
};
```

### Retry & Fallback

The agent call path uses retry with exponential backoff:

```typescript
// From agent.ts — callWithRetry()
for (let i = 0; i < 3; i++) {
  try {
    return await model.generateContent(prompt);
  } catch (e) {
    await sleep(250 * Math.pow(2, i) + random(100));
  }
}
return { final: "degraded" };  // graceful fallback
```

The UI handles "degraded" responses with a user-friendly message instead of showing raw errors.

---

## 7. Real-Time Coaching Pipeline

### Audio Processing

```
Browser mic → AudioContext → AnalyserNode → getByteTimeDomainData()
    ↓
RMS calculation (30fps) → speaking boolean + intensity percentage
    ↓
Temporal detectors (windowed over 10-20s):
  - Dominance: speaking 8+/10s with avgRMS > 0.08
  - Overlap: RMS spike > 2.2x previous (interruption heuristic)
  - Scene-change signals: coarse browser-side frame-change metadata; this is not head-pose or engagement detection
    ↓
Detection emitted → /api/events + /api/agent/act
    ↓
Voice coaching (if enabled): TTS via Web Speech API
```

### Streaming Insights

```
POST /api/omnisense/analyze/stream
    ↓
Gemini generateContent() → extract JSON from response
    ↓
SSE: event: insight\ndata: {json}\n\n
    ↓
Browser reads stream → updates suggestion panel
    ↓
event: done\ndata: end\n\n
```

---

## 8. Serverless Storage Strategy

### The Problem

Vercel serverless functions have a **read-only filesystem** except `/tmp`. Multiple stores (`agentStore`, `taskStore`, `memoryStore`, etc.) need to write JSON/JSONL files.

### The Solution

```typescript
// dataDir.ts
const cwd = process.cwd();
const baseDir = process.env.VERCEL || cwd.startsWith("/var/task") ? "/tmp" : cwd;
export function dataPath(filename: string): string {
  return path.join(baseDir, ".data", filename);
}
```

- **Vercel**: all writes go to `/tmp/.data/` (ephemeral but functional per invocation)
- **Local dev**: writes go to `<project>/.data/` (persistent)
- **Long-term memory**: Upstash Redis when configured; other filesystem-backed stores remain ephemeral on serverless platforms.

### Store Summary

| Store | File | Purpose |
|---|---|---|
| `agentStore` | `agent.json` | Session state, events, stats |
| `taskStore` | `tasks.json` | Local task CRUD |
| `memoryStore` | `memory.json` | People-seen tracking |
| `policyStore` | `policies.json` | Active policies |
| `pairStore` | `pair-sessions.json` | WebRTC session state |
| `log` | `agent.log` | JSONL event log |
| `longMemory` | `long_memory.jsonl` | Interaction history (fallback) |
| `feedbackStore` | `feedback.jsonl` | Action verification ratings |
| `omnisenseStore` | `omni.json` | System instruction + preferences |

---

## 9. Security & Privacy

### Rate Limiting

The current HTTP boundary uses `src/lib/http/rate-limit.ts` and applies endpoint-specific limits to expensive model calls and state-changing APIs. The limiter:

- Derives a client-address key from `x-real-ip` or the first `x-forwarded-for` value and hashes it before storage.
- Uses one atomic Upstash Redis Lua operation (`INCR`, with expiry set only on the first hit) when the Redis URL and token are configured.
- Falls back to an in-process memory bucket if Redis is not configured or unavailable. This fallback is process-scoped and is not a reliable cross-instance production limit.
- Returns HTTP 429 with `Retry-After` when a route's configured limit is exceeded.

Rate limits are abuse controls, not authentication. They do not provide user identity, tenant isolation, or a substitute for an authenticated edge/API gateway.

### Policy Safety Validation

```typescript
// policyStore.ts — validatePolicySafety()
const txt = `${pol.intent} ${JSON.stringify(pol.actions)}`.toLowerCase();
if (/(diagnos|prescrib|medical advice|therapy)/.test(txt))
  return { ok: false, error: "forbidden_scope" };
if (/(demograph|ethnic|religion|political)/.test(txt))
  return { ok: false, error: "sensitive_inference" };
```

### Prompt Safety

Every analysis prompt includes:
- "Avoid sensitive attribute inferences; do not mention biometrics or identity"
- "Do not infer protected traits or identity"
- "Be direct about social risk but do not insult"

---

## 10. Performance

### Video Frame Processing

Upload page extracts frames client-side using `<canvas>`:
- Video loaded into `<video>` element
- Frames captured at intervals via `canvas.toDataURL()`
- Base64 frames sent to `/api/omnisense/analyze-frames`
- Server caps at 12 frames per request to limit payload size

### Response Times

The following are historical estimates, not production measurements. Add tracing and measure p50/p95 latency under representative load before using them as SLOs.

| Endpoint | Typical Latency | Notes |
|---|---|---|
| `/api/health` | <10ms | Static response |
| `/api/suggest` | 1-3s | Single Gemini call |
| `/api/omnisense/analyze` | 2-5s | Gemini + confidence scoring (2 calls) |
| `/api/omnisense/analyze-frames` | 3-8s | Multimodal with images |
| `/api/agent/run` | 5-30s | Multi-step (1-10 Gemini calls) |
| `/api/omnisense/autonomous-execute` | 3-8s | Single Gemini call for action extraction |
| `/api/evaluate` | 15-60s | N scenarios × 3 Gemini calls each |

### Bundle Size

- Next.js 16 with Turbopack produces optimized chunks
- React Compiler (`babel-plugin-react-compiler`) auto-memoizes components
- No heavy client-side dependencies beyond React 19 + Tailwind CSS 4

---

## 11. Gemini model selection

| Criterion | Gemini 3 Pro | GPT-4o | Claude 3.5 |
|---|---|---|---|
| **Multimodal** | Vision and text inputs used by this application | Vision+text | Vision+text |
| **Context window** | See current provider model documentation | 128K tokens | 200K tokens |
| **Structured output** | Reliable JSON | Reliable JSON | Reliable JSON |
| **Streaming** | Yes | Yes | Yes |
| **Cost** | Competitive | Higher | Higher |
| **Hackathon fit** | Gemini 3 Hackathon requirement | N/A | N/A |

The current default is Gemini 3.8 Flash for a balance of latency and agentic reasoning. Context-window limits, pricing, model lifecycle, and structured-output support must be checked against the live provider documentation; the application should not assume a fixed context size.

---

*Last updated: December 2026*

## Layered application architecture (refactor branch)

The implementation is being organized around explicit boundaries. The intended request path is:

Client / UI
  -> API route (transport, request validation, response mapping)
    -> Orchestration (use-case workflow)
      -> Context (preferences, privacy mode, session signals)
      -> Memory (read/write interaction history)
      -> Reasoning provider (Gemini adapter; replaceable)
      -> Presentation (normalize the domain result)
    <- API response

### Layer responsibilities

- **Presentation / UI**: React components and browser capture. The browser owns microphone, camera, and device lifecycle; it sends only the observations needed by a use case.
- **API / transport**: Next.js route handlers parse and validate HTTP input, apply request limits, invoke an application use case, and map errors to HTTP status codes. They should not construct prompts or call model SDKs directly.
- **Orchestration**: coordinates a complete use case and defines the order of context loading, memory retrieval, reasoning, result normalization, and persistence.
- **Context**: resolves the current system instruction, user preferences, session feedback tuning, and privacy policy.
- **Reasoning**: provider interface plus provider-specific adapters. Gemini is an implementation detail, not a dependency of route handlers or orchestration.
- **Memory / persistence**: owns interaction history and data-store access. Raw audio/video should not be persisted as interaction memory; frame payloads are transient inputs.
- **Presentation mapping**: converts provider output into the stable API/domain response shape.

### Current migration status

The refactor/layered-pipeline branch introduces src/lib/layers/ with shared contracts, a context builder, interaction-memory adapter, Gemini reasoning provider, provider factory, insight presenter, and analysis orchestration pipeline. Live analysis, frame analysis, and streaming analysis delegate to the shared pipeline. Agent planning, policy proposal, action extraction, meeting reports, continuity reviews, autonomous action extraction, live suggestions, and evaluation generation now use the shared reasoning-provider abstraction rather than constructing Gemini clients in route handlers or agent orchestration. Meeting report creation, action extraction, live suggestions, policy proposals, and continuity reviews have also been moved into dedicated orchestration use-case modules. Their API routes now primarily handle HTTP parsing, dependency lookup, and response mapping.

This is still an incremental migration of the full application. The reasoning boundary is centralized, but some use cases still coordinate their own context and persistence directly rather than being represented as dedicated orchestration services. Existing filesystem-backed stores also remain in place; production persistence and cross-instance consistency are separate concerns. The UI and browser media-capture code have not yet been decomposed.

---

## 12. Real-time runtime architecture (target and current implementation)

The runtime architecture is separate from the source-code layer architecture above. The source-code layers (contracts, context, memory, reasoning, orchestration, presentation) remain the implementation foundation; this section maps the edge-first product flow to those modules.

| Runtime layer | Responsibility | Current code |
|---|---|---|
| L1 Capture | Browser camera/microphone capture and bounded signal submission | Existing browser capture and API ingestion; capture scheduling is still client-owned |
| L2 Perception | Cheap local audio/vision signals and optional richer perception | `audio-turn-detector.ts` provides browser-side RMS speech activity/turn-end heuristics; `frame-change-detector.ts` computes downsampled local luminance-change hints without uploading pixels; `event-pipeline.ts` normalizes untrusted signal batches into bounded discriminated events and folds them into World State samples; dedicated object/pose detectors and streaming STT are not implemented |
| L3 World State | Rolling, time-bounded representation of recent signals and observable transitions | `layers/world-state/world-state.ts` accepts up to 120 samples from a 60-second window and includes a bounded event timeline from `interaction-event-detector.ts` (speech start/end, high intensity, supplied interruption flags, local scene changes, transcript observations); no speaker identity or social-intent inference |
| L4 Memory | Longer-lived user-approved interaction context | `layers/memory/interaction-memory.ts` and `longMemory.ts`; user/tenant isolation and durable storage remain blockers |
| L5a Decision Gate | Choose off, silent, local reflex, or cloud reasoning | `layers/decision/decision-gate.ts` |
| L5b Reflex | Deterministic low-latency response for narrow observable signals | `layers/reflex/reflex-engine.ts`; currently covers interruption and high speaking intensity only |
| L5c Cloud LLM | Contextual reasoning for evidence requiring language/visual interpretation | `layers/reasoning/gemini-provider.ts` via provider factory |
| L6 Delivery | Return concise suggestions to the UI | `layers/orchestration/live-suggestion.ts` and `/api/suggest`; delivery is currently an API response, not a whisper/HUD transport |
| L7 Feedback | Record whether suggestions and actions were useful and calibrate future outputs | `suggestionStore.ts` registers live suggestion IDs for 24 hours and atomically records one terminal outcome (accepted, dismissed, ignored, or rated) in Upstash Redis when configured; local-file fallback is development-only. `feedbackStore.ts` is an analytics projection for helpful/not-helpful ratings; if that projection is unavailable after the authoritative registry transition, the API returns HTTP 202 with `analyticsStored: false` rather than falsely reporting that the already-finalized rating failed. Reconciliation/replay of missing analytics projections remains outstanding. Prompt calibration is not model training or causal evaluation |
| L8 Privacy | Enforce local/cloud/off data paths | Context builder, privacy-aware memory, decision gate and route guards; consent UX and enforcement still need end-to-end verification |

### Live suggestion decision flow

```
Browser signal samples (optional rolling history)
  -> /api/suggest (bounded request validation)
  -> buildWorldState (last 60 seconds, max 120 samples)
  -> decideNextStep
       off      -> reject
       silent   -> return no suggestion
       reflex   -> deterministic local suggestion, no LLM call
       cloud    -> Gemini contextual suggestion
  -> concise response to browser
```

The world-state builder is an ephemeral reducer, not a persistent session store. `/api/suggest` now normalizes incoming recent samples through the typed perception event pipeline before reducing them: malformed, stale and excessively future-dated samples are discarded; values and transcript lengths are clamped; duplicate event identifiers are dropped; and the normalized batch is capped at 360 typed events (up to 120 audio/visual/transcript samples after folding). Event IDs are correlation labels only, not user identity or authorization. The browser may submit `recentSamples`; the server bounds and validates them. If the browser sends only the current sample, the state is correspondingly limited to that sample. `/api/events` separately accepts small structured detection events, validates their kind/timestamp/details, caps request size, and applies a dedicated rate limit before writing to the existing agent event store. Do not interpret either endpoint as continuous server-side capture.

The browser audio loop now uses a small hysteresis-based RMS detector (start/stop thresholds, hangover, and minimum speech duration) and emits a local `turn_end` UI detection. It is a low-cost voice-activity heuristic, not a neural VAD, diarization, or speech-to-text system; microphone audio is not sent to this detector's module or persisted by it. The browser video loop now samples the permitted camera preview at a low resolution (32×18, at most once per second), computes mean luminance change locally, and forwards only bounded numeric motion metadata. Frame pixels are not uploaded or persisted by this detector. This is a coarse motion/scene-change hint, not object recognition, person detection, pose estimation, or emotion inference.

### Current limitations and next implementation steps

1. Add real local VAD and visual detectors behind typed perception interfaces; current deterministic reflexes use only supplied signals.
2. Extend the current single-stream observable event timeline into multi-person tracking and richer temporal reasoning; speaker identity and cross-person turn attribution are not available yet.
3. A 24-hour suggestion registry and one-time terminal outcome lifecycle (accepted/dismissed/ignored/rated) are implemented. Remaining work: authenticated user scoping, durable analytics/evaluation, and reconciliation between outcome state and feedback records. Redis is required for cross-instance consistency; the local-file fallback is not durable or concurrency-safe on serverless hosts.
4. Add authenticated user identity before introducing user-scoped world-state or memory persistence. Never trust a client-provided user ID as an authorization boundary.
5. Replace process/local-file state with a durable tenant-aware database before multi-user production deployment.
6. Add unit tests for window expiry, ordering, payload bounds, privacy modes, gate decisions and reflex outputs, plus browser E2E tests for capture/stop/consent behavior.

This runtime flow is an incremental implementation, not a claim that the product already has production-grade edge perception, HUD delivery, or multi-tenant privacy isolation.
