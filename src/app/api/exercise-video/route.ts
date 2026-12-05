import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { EXERCISES, getExercise } from "@/lib/exercises";
import { isSignedIn } from "@/lib/server/auth";
import { exerciseRule, stretchRule } from "@/lib/clip-match";
import { getStretch } from "@/lib/stretches";
import { SUPABASE_ANON_KEY, SUPABASE_URL, hasSupabase } from "@/lib/supabase/config";

/**
 * Looks up a short ExerciseDB (AscendAPI) demo clip for one of our exercises and returns its video
 * link, so the iPhone app can stream it. The RapidAPI key stays here on the server.
 *
 * ExerciseDB's terms forbid caching their content, so nothing is stored: every request asks the API
 * again, responses are marked no-store, and the app streams the clip without saving it.
 */
const HOST = "edb-with-videos-and-images-by-ascendapi.p.rapidapi.com";

const noStore = { "Cache-Control": "no-store" };

/** The iPhone app sends its session as a bearer token; the website uses its sign-in cookie. */
async function signedIn(req: Request): Promise<boolean> {
  if (!hasSupabase) return true;
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return isSignedIn();
  const { data } = await createClient(SUPABASE_URL, SUPABASE_ANON_KEY).auth.getUser(token);
  return Boolean(data.user);
}

async function edb<T>(path: string, key: string): Promise<T | null> {
  const res = await fetch(`https://${HOST}${path}`, {
    headers: { "X-RapidAPI-Key": key, "X-RapidAPI-Host": HOST },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  return res.ok ? ((await res.json()) as T) : null;
}

type Hit = { exerciseId: string; name: string; equipments?: string[] };
type Search = { data?: Hit[]; meta?: { total?: number } };
type Detail = { data?: { name: string; videoUrl?: string } };

export async function GET(req: Request) {
  const key = process.env.EXERCISEDB_RAPIDAPI_KEY;
  if (!key) return NextResponse.json({ error: "Videos aren't set up yet" }, { status: 503, headers: noStore });
  if (!(await signedIn(req))) return NextResponse.json({ error: "Sign in first" }, { status: 401, headers: noStore });

  const params = new URL(req.url).searchParams;

  // For the check page: how big the library this key can see is, and its equipment names.
  if (params.has("library")) {
    const [all, gear] = await Promise.all([
      edb<Search>("/api/v1/exercises?limit=1", key),
      edb<{ data?: { name: string }[] }>("/api/v1/equipments", key),
    ]).catch(() => [null, null] as const);
    return NextResponse.json({ total: all?.meta?.total ?? null, equipments: gear?.data?.map((g) => g.name) ?? null }, { headers: noStore });
  }

  const id = params.get("id") ?? "";
  const ex = getExercise(id);
  const stretch = ex ? undefined : getStretch(id);
  if (!ex && !stretch) return NextResponse.json({ error: "Unknown exercise" }, { status: 404, headers: noStore });

  const rule = ex ? exerciseRule(ex, EXERCISES.some((e) => e.id === id)) : stretchRule(id);
  const audit = params.has("audit");
  // No clip chosen for this one: show the photos, and spend no ExerciseDB request on it.
  if (!rule && !audit) return NextResponse.json({ video: null }, { headers: noStore });

  try {
    const term = rule?.search ?? ex?.name ?? stretch!.name;
    // Ask both lookups: the filter endpoint returns up to 25 matches with their equipment, the fuzzy
    // search endpoint only names but finds different ones.
    const lists = await Promise.all([
      edb<Search>(`/api/v1/exercises?name=${encodeURIComponent(term)}&limit=25`, key).catch(() => null),
      edb<Search>(`/api/v1/exercises/search?search=${encodeURIComponent(term)}`, key).catch(() => null),
    ]);
    const results: Hit[] = [...(lists[0]?.data ?? []), ...(lists[1]?.data ?? [])];
    // Never fall back to "the first result": a wrong clip is worse than our own photos.
    const hit = rule ? results.find((h) => rule.fits(h.name, h.equipments)) : undefined;
    const detail = hit ? await edb<Detail>(`/api/v1/exercises/${encodeURIComponent(hit.exerciseId)}`, key) : null;
    const video = detail?.data?.videoUrl;
    if (audit) {
      const seen = [...new Set(results.map((h) => (h.equipments?.length ? `${h.name} [${h.equipments.join(", ")}]` : h.name)))];
      return NextResponse.json({ id, searched: term, picked: hit?.name ?? null, url: video ?? null, results: seen }, { headers: noStore });
    }
    return NextResponse.json({ video: video ? { url: video, name: detail?.data?.name ?? hit!.name } : null }, { headers: noStore });
  } catch {
    return NextResponse.json({ video: null }, { status: 502, headers: noStore });
  }
}
