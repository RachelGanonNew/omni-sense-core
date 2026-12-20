# OmniSense Core Privacy

## Data flow

- Microphone and camera capture is initiated by the browser after the user grants device permission. The app should make capture state visible and provide an immediate stop/pause control.
- Raw audio/video is not intentionally written to the application's interaction-memory store. Audio dynamics, short transcript snippets, and selected image frames may be sent to the server for analysis.
- In cloud privacy mode, submitted observations and selected image frames are sent to the configured Gemini provider. Interaction-memory records may be stored in Upstash Redis when its REST credentials are configured; otherwise the development fallback is a local JSONL file.
- In local privacy mode, model-backed cloud analysis is disabled. Interaction memory uses the local file path and does not write those records to Upstash Redis. In serverless deployments, local files may be ephemeral.
- In off privacy mode, analysis is rejected and interaction-memory persistence is disabled.
- Image frame requests are capped at 12 frames, 1.5 MB of base64 text per frame, and 7 MB total frame data. The HTTP request body is capped at 8 MB.

## Sensitive inference

- Prompts instruct the model not to infer identity or protected/sensitive traits and to express uncertainty where evidence is insufficient.
- Audio intensity, interruption, head-motion and similar signals are heuristics. They are not reliable evidence of a person's intent, emotions, agreement, or engagement.
- AI-generated suggestions and action proposals must be reviewed by the user. Only task creation is currently an actual autonomous execution; email, calendar, document and follow-up items remain proposals.

## Deployment and security limitations

- Configure and rotate `GEMINI_API_KEY`, `UPSTASH_REDIS_REST_URL`, and `UPSTASH_REDIS_REST_TOKEN` as deployment secrets. Never commit secrets.
- AI endpoints use request-size limits and rate limiting. When Upstash Redis is configured, rate-limit counters are shared; otherwise the in-memory fallback is process-local and weaker across instances.
- The current application does not yet provide user authentication or tenant isolation. Do not expose a deployment containing private user data to the public internet until an authentication and authorization model is implemented and tested.
- Several stores still use local filesystem persistence. On serverless platforms, `/tmp` is ephemeral and not a durable multi-instance database. Production deployment requires a durable store, backup/retention policy, deletion workflow, and tenant-scoped access controls.
- The application has not yet completed a security review, privacy/legal review, accessibility review, or end-to-end browser testing. Passing lint, type-check, and build alone would not establish production readiness.
