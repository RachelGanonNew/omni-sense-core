import { NextRequest, NextResponse } from "next/server";
import { getReasoningProvider } from "@/lib/layers/reasoning/provider-factory";
import { extractActionItems } from "@/lib/layers/orchestration/action-extraction";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const notesText = body?.notesText;
    if (typeof notesText !== "string" || !notesText.trim()) {
      return NextResponse.json({ error: "notesText required" }, { status: 400 });
    }
    const provider = getReasoningProvider();
    if (!provider) return NextResponse.json({ error: "Missing GEMINI_API_KEY" }, { status: 500 });
    const result = await extractActionItems(notesText, provider);
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
