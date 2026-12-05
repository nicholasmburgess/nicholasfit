"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Card } from "@/components/Card";
import { flexStore } from "@/lib/flexibility";
import type { Workout } from "@/lib/types";
import { weekView, type WeekView } from "@/lib/week";

const CTA: Record<Exclude<WeekView["pick"], "lift">, { title: string; href: string | null; button: string }> = {
  "harder-row": { title: "Harder row", href: "/row", button: "Pick a row" },
  "easy-row": { title: "Easy row or rest", href: "/row", button: "Easy row" },
  stretch: { title: "Stretch", href: "/flexibility/cooldown", button: "Start the stretch" },
  rest: { title: "Rest", href: null, button: "" },
};

/** This week's lifts, rows and stretches, and what today is best for. */
export function WeekCard({ workouts, lift }: { workouts: Workout[]; /** The Start-a-workout card; quiet on days that suit something else. */ lift: (quiet: boolean) => React.ReactNode }) {
  const [stretchDays, setStretchDays] = useState<string[]>(() =>
    flexStore.local().sessions.map((s) => new Date(s.at).toLocaleDateString("en-CA")),
  );
  useEffect(() => {
    flexStore
      .load()
      .then((d) => setStretchDays(d.sessions.map((s) => new Date(s.at).toLocaleDateString("en-CA"))))
      .catch(() => {});
  }, []);
  const v = weekView(workouts, stretchDays);
  const cta = v.pick === "lift" ? null : CTA[v.pick];

  const strip = (
    <div className="flex justify-between">
      {v.days.map((d, i) => (
        <div key={i} className="flex w-9 flex-col items-center gap-1">
          <span className={`text-xs ${d.today ? "font-bold text-text" : "text-muted"}`}>{d.label}</span>
          <span className="flex h-3 gap-0.5" aria-label={[d.lift && "lifted", d.row && "rowed", d.stretch && "stretched"].filter(Boolean).join(", ") || "nothing"}>
            {d.lift && <span className="h-2.5 w-2.5 rounded-full bg-accent" />}
            {d.row && <span className="h-2.5 w-2.5 rounded-full bg-accent/50" />}
            {d.stretch && <span className="h-2.5 w-2.5 rounded-full border border-accent" />}
            {!d.lift && !d.row && !d.stretch && <span className="h-2.5 w-2.5 rounded-full bg-line" />}
          </span>
        </div>
      ))}
    </div>
  );
  const summary = (
    <p className="text-xs text-muted">
      {v.lifts} of {v.goal} lifts · {v.rows} {v.rows === 1 ? "row" : "rows"}
      {v.hardRow ? " (harder done)" : ""} · {v.stretches} {v.stretches === 1 ? "stretch" : "stretches"}
      <span className="ml-2 inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-accent" />lift <span className="h-2 w-2 rounded-full bg-accent/50" />row <span className="h-2 w-2 rounded-full border border-accent" />stretch</span>
    </p>
  );

  if (!cta)
    return (
      <>
        {lift(false)}
        <Card className="space-y-2">
          <h2 className="text-sm font-semibold">This week</h2>
          {strip}
          {summary}
        </Card>
      </>
    );

  return (
    <>
      <div className="space-y-3 rounded-3xl bg-hero p-5 text-hero-ink shadow-card">
        <p className="text-xs font-semibold uppercase tracking-wider opacity-75">Today</p>
        <h2 className="text-2xl font-bold">{cta.title}</h2>
        <p className="text-sm opacity-80">{v.why}</p>
        {cta.href && (
          <Link href={cta.href} className="block w-full rounded-xl bg-white py-3.5 text-center text-base font-semibold text-[#0b4d34] active:opacity-80">
            {cta.button}
          </Link>
        )}
      </div>
      <Card className="space-y-2">
        <h2 className="text-sm font-semibold">This week</h2>
        {strip}
        {summary}
      </Card>
      {lift(true)}
    </>
  );
}
