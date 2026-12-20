import { NextRequest, NextResponse } from "next/server";
import { agentGet } from "@/lib/agentStore";
import { getReasoningProvider } from "@/lib/layers/reasoning/provider-factory";
import { createMeetingReport } from "@/lib/layers/orchestration/meeting-report";

export async function GET(_req: NextRequest) {
  try {
    const session = agentGet();
    if (!session) return NextResponse.json({ error: "no_active_session" }, { status: 400 });
    const report = await createMeetingReport(session, getReasoningProvider());
    return NextResponse.json(report);
  } catch {
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
