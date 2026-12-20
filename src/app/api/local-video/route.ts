import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Development-only helper for an explicitly configured local test video. */
export async function GET(req: NextRequest) {
  if (process.env.NODE_ENV !== "development") {
    return new Response("Not found", { status: 404 });
  }

  const configuredPath = process.env.OMNISENSE_DEV_VIDEO_PATH?.trim();
  if (!configuredPath) {
    return new Response("Set OMNISENSE_DEV_VIDEO_PATH to use the local video helper", { status: 404 });
  }

  try {
    const filePath = path.resolve(configuredPath);
    const stat = await fs.promises.stat(filePath);
    if (!stat.isFile()) return new Response("File not found", { status: 404 });

    const fileSize = stat.size;
    const range = req.headers.get("range");
    const headers = new Headers({
      "Accept-Ranges": "bytes",
      "Content-Type": "video/mp4",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });

    if (range) {
      const match = /^bytes=(\\d+)-(\\d*)$/.exec(range);
      if (!match) {
        return new Response("Invalid range", { status: 416, headers: { "Content-Range": "bytes */" + fileSize } });
      }
      const start = Number(match[1]);
      const end = match[2] ? Number(match[2]) : fileSize - 1;
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || end >= fileSize) {
        return new Response("Invalid range", { status: 416, headers: { "Content-Range": "bytes */" + fileSize } });
      }
      headers.set("Content-Range", "bytes " + start + "-" + end + "/" + fileSize);
      headers.set("Content-Length", String(end - start + 1));
      return new Response(fs.createReadStream(filePath, { start, end }) as unknown as ReadableStream, { status: 206, headers });
    }

    headers.set("Content-Length", String(fileSize));
    return new Response(fs.createReadStream(filePath) as unknown as ReadableStream, { headers });
  } catch {
    return new Response("Failed to read configured local video", { status: 404 });
  }
}
