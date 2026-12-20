import { NextRequest, NextResponse } from "next/server";
import { getReasoningProvider } from "@/lib/layers/reasoning/provider-factory";
import { proposePolicy } from "@/lib/layers/orchestration/policy-proposal";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const result = await proposePolicy(body?.intent, getReasoningProvider());
    return NextResponse.json(result);
  } catch (error: any) {
    const status = error?.message === "bad_json" ? 400 : 500;
    return NextResponse.json({ error: error?.message || "failed" }, { status });
  }
}
