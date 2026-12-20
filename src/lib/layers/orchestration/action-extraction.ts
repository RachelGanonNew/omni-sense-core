import type { ReasoningProvider } from "../contracts";
import { buildAnalysisContext } from "../context/context-builder";

export type ExtractedAction = {
  type: "task" | "calendar";
  title: string;
  owner?: string;
  due?: string;
  attendees?: string[];
  date?: string;
  time?: string;
};

export type ActionExtractionResult = {
  summary: string;
  actions: ExtractedAction[];
};

export async function extractActionItems(notesText: string, provider: ReasoningProvider | null): Promise<ActionExtractionResult> {
  const context = buildAnalysisContext({});
  if (context.privacy === "off") throw new Error("privacy_off");
  if (context.privacy !== "cloud") {
    return { summary: "Local privacy mode is active. Cloud action extraction was not performed.", actions: [] };
  }
  if (!provider) throw new Error("reasoning_provider_unavailable");

  const prompt = `Extract clear action items from the meeting notes.
- Output JSON only with this shape:
{
  "summary": string,
  "actions": [
    {"type":"task","title":string,"owner"?:string,"due"?:string},
    {"type":"calendar","title":string,"attendees"?:string[],"date"?:string,"time"?:string}
  ]
}
Notes:
${notesText.slice(0, 12000)}`;

  const response = await provider.generateText(prompt);
  const start = response.indexOf("{");
  const end = response.lastIndexOf("}");
  if (start < 0 || end <= start) return { summary: response.slice(0, 300), actions: [] };

  try {
    const parsed = JSON.parse(response.slice(start, end + 1));
    if (!parsed || !Array.isArray(parsed.actions)) return { summary: response.slice(0, 300), actions: [] };
    return {
      summary: String(parsed.summary || "").slice(0, 1000),
      actions: parsed.actions.slice(0, 30).map((item: any) => ({
        type: item?.type === "calendar" ? "calendar" : "task",
        title: String(item?.title || "Untitled action").slice(0, 200),
        ...(item?.owner ? { owner: String(item.owner).slice(0, 120) } : {}),
        ...(item?.due ? { due: String(item.due).slice(0, 80) } : {}),
        ...(Array.isArray(item?.attendees) ? { attendees: item.attendees.slice(0, 20).map((v: unknown) => String(v).slice(0, 120)) } : {}),
        ...(item?.date ? { date: String(item.date).slice(0, 40) } : {}),
        ...(item?.time ? { time: String(item.time).slice(0, 40) } : {}),
      })),
    };
  } catch {
    return { summary: response.slice(0, 300), actions: [] };
  }
}
