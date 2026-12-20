import { NextRequest, NextResponse } from "next/server";
import { getReasoningProvider } from "@/lib/layers/reasoning/provider-factory";
import { proposePolicy } from "@/lib/layers/orchestration/policy-proposal";
import { readJsonBody } from "@/lib/http/request-body";

export async function POST(req: NextRequest) {
  const body = await readJsonBody(req, 16 * 1024);
  if (!body.ok) return NextResponse.json({ error: body.error }, { status: body.status });

  try {
    const result = await proposePolicy(
      (body.value as Record<string, unknown>).intent,
      getReasoningProvider(),
    );
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "failed";
    const status = message === "privacy_off" ? 403 : message === "bad_json" ? 400 : 500;
    return NextResponse.json({ error: status === 500 ? "failed" : message }, { status });
  }
}
