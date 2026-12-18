"use client";

import { useEffect, useState } from "react";
import { EXERCISES, getExercise } from "@/lib/exercises";
import { ROUTINES } from "@/lib/routines";
import { STRETCHES } from "@/lib/stretches";

type Audit = { id: string; searched?: string; picked: string | null; url?: string | null; results: string[] } | { error: string };
type Library = { total: number | null; equipments: string[] | null };

/**
 * A check page for the demo clips: for every exercise in the routines and every stretch, which
 * ExerciseDB clip the app would show (or "photos only"), playing it so you can check the move and
 * equipment, and what ExerciseDB's search returned. Uses up to two ExerciseDB requests per row, so it
 * only runs when you press Start.
 */
export default function ClipCheckPage() {
  const ids = [
    ...new Set([...ROUTINES.flatMap((r) => r.items.map((i) => i.exerciseId)), ...EXERCISES.map((e) => e.id)]),
  ].filter((id) => getExercise(id));
  const rows = [...ids.map((id) => ({ id, name: getExercise(id)!.name })), ...STRETCHES.map((s) => ({ id: s.id, name: s.name }))];

  const [started, setStarted] = useState(false);
  const [done, setDone] = useState<Record<string, Audit>>({});
  const [copied, setCopied] = useState(false);
  const [library, setLibrary] = useState<Library | null>(null);

  useEffect(() => {
    if (!started) return;
    let live = true;
    (async () => {
      const lib = await fetch("/api/exercise-video?library=1", { cache: "no-store" }).then((res) => res.json()).catch(() => null);
      if (live) setLibrary(lib);
      for (const r of rows) {
        if (!live) return;
        const a: Audit = await fetch(`/api/exercise-video?audit=1&id=${encodeURIComponent(r.id)}`, { cache: "no-store" })
          .then((res) => res.json())
          .catch(() => ({ error: "no signal" }));
        setDone((d) => ({ ...d, [r.id]: a }));
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started]);

  const header = library ? `Library: ${library.total ?? "?"} exercises. Equipment: ${library.equipments?.join(", ") ?? "?"}\n` : "";
  const report = header + rows
    .map((r) => {
      const a = done[r.id];
      if (!a) return `${r.name} (${r.id}): not checked`;
      if ("error" in a) return `${r.name} (${r.id}): error ${a.error}`;
      return `${r.name} (${r.id}): ${a.picked ?? "PHOTOS ONLY"} | searched: ${a.searched ?? ""} | results: ${a.results.join("; ")}`;
    })
    .join("\n");

  return (
    <main className="mx-auto max-w-2xl space-y-4 p-4">
      <h1 className="text-xl font-semibold">Demo clip check</h1>
      <p className="text-sm text-neutral-500">
        Shows which ExerciseDB clip each exercise and stretch would get. &quot;Photos only&quot; means no clip passed the checks, so the app shows our own photos instead.
      </p>
      <div className="flex gap-2">
        <button className="rounded-lg bg-[#0b4d34] px-4 py-2 text-white disabled:opacity-50" disabled={started} onClick={() => setStarted(true)}>
          {started ? `Checking ${Object.keys(done).length} of ${rows.length}` : `Start (${rows.length} exercises)`}
        </button>
        <button
          className="rounded-lg border px-4 py-2"
          onClick={() => navigator.clipboard.writeText(report).then(() => setCopied(true))}
        >
          {copied ? "Copied" : "Copy report"}
        </button>
      </div>
      {library && <p className="text-xs text-neutral-500">{header}</p>}
      <ul className="divide-y text-sm">
        {rows.map((r) => {
          const a = done[r.id];
          return (
            <li key={r.id} className="py-2">
              <div className="font-medium">{r.name}</div>
              {!a ? (
                <div className="text-neutral-400">…</div>
              ) : "error" in a ? (
                <div className="text-red-600">{a.error}</div>
              ) : (
                <>
                  <div className={a.picked ? "text-[#0b4d34]" : "text-amber-600"}>{a.picked ? `Clip: ${a.picked}` : "Photos only"}</div>
                  {a.url && <video src={a.url} className="my-1 w-full max-w-sm rounded-lg bg-white" autoPlay muted loop playsInline />}
                  {a.results.length > 0 && <div className="text-xs text-neutral-500">ExerciseDB found: {a.results.join("; ")}</div>}
                </>
              )}
            </li>
          );
        })}
      </ul>
    </main>
  );
}
