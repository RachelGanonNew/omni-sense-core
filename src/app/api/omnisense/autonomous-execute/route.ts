import { NextRequest, NextResponse } from "next/server";
import { rateLimitRequest } from "@/lib/http/rate-limit";
import { getReasoningProvider } from "@/lib/layers/reasoning/provider-factory";
import { executeAutonomousWorkflow, type AutonomousExecutionInput } from "@/lib/layers/orchestration/autonomous-execution";
import { readJsonBody } from "@/lib/http/request-body";

export async function POST(req: NextRequest) {
  const rate = await rateLimitRequest(req, "autonomous-execute", 5, 60_000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(rate.retryAfter) } });
  }
  const body = await readJsonBody(req, 64 * 1024);
  if (!body.ok) {
    return NextResponse.json({ error: body.error }, { status: body.status });
  }

  if (!body.value || typeof body.value !== "object" || Array.isArray(body.value)) {
    return NextResponse.json({ error: "invalid_request_body" }, { status: 400 });
  }

  try {
    const result = await executeAutonomousWorkflow(
      body.value as AutonomousExecutionInput,
      getReasoningProvider(),
    );
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "autonomous_execution_failed";
    const status =
      message === "privacy_off" ? 403 :
      message === "meeting_context_required" || message === "execute_mode_must_be_boolean" ? 400 :
      message === "reasoning_provider_unavailable" ? 503 : 500;
    return NextResponse.json(
      { error: status === 500 ? "autonomous_execution_failed" : message },
      { status },
    );
  }
}
