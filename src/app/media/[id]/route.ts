import { NextResponse } from "next/server";

import { readMedia } from "@/server/services/marketing/media";

export const runtime = "nodejs";

/** Public website images from the media library. Ids are unguessable UUIDs; content is immutable per id. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const media = await readMedia((await params).id);
  if (!media) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(Buffer.from(media.body), {
    headers: {
      "Content-Type": media.contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `inline; filename="${media.filename}"`,
    },
  });
}
