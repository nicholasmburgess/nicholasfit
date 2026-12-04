import { NextResponse } from "next/server";
import { isSignedIn } from "@/lib/server/auth";
import { estimatePortion } from "@/lib/server/recipe";

export const maxDuration = 60;

/** POST { recipe, image: base64 JPEG, note? } -> how many servings the photo shows. */
export async function POST(req: Request) {
  if (!(await isSignedIn())) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const r = await estimatePortion(await req.json().catch(() => null));
  return r.ok ? NextResponse.json(r.data) : NextResponse.json({ error: r.error }, { status: r.status });
}
