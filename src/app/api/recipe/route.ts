import { NextResponse } from "next/server";
import { isSignedIn } from "@/lib/server/auth";
import { analyseRecipe } from "@/lib/server/recipe";

export const maxDuration = 60;

/** POST { url } or { text } -> recipe with nutrition for the whole batch. */
export async function POST(req: Request) {
  if (!(await isSignedIn())) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const r = await analyseRecipe(await req.json().catch(() => null));
  return r.ok ? NextResponse.json(r.data) : NextResponse.json({ error: r.error }, { status: r.status });
}
