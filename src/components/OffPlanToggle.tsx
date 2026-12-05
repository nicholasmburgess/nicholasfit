"use client";

import { useEffect, useState } from "react";
import { planStore } from "@/lib/plan-store";

/**
 * Mark a day as off-plan (a holiday, party or trip): the weekly check-in leaves out its food and the next few
 * days' weigh-ins, so a big day you only half-logged can't look like a slow metabolism and cut your target.
 */
export function OffPlanToggle({ day, onChange }: { day: string; onChange?: () => void }) {
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    planStore.get().then((p) => setOn((p.offPlanDays ?? []).includes(day)));
  }, [day]);

  async function toggle() {
    setBusy(true);
    try {
      const p = await planStore.get();
      const days = new Set(p.offPlanDays ?? []);
      if (days.has(day)) days.delete(day);
      else days.add(day);
      // Only the last few months matter to the check-in.
      const cutoff = new Date(Date.now() - 120 * 86400e3).toLocaleDateString("en-CA");
      await planStore.save({ ...p, offPlanDays: [...days].filter((d) => d >= cutoff).sort() });
      setOn(days.has(day));
      onChange?.();
    } finally {
      setBusy(false);
    }
  }

  if (on === null) return null;
  return (
    <label className="flex items-start gap-3 rounded-2xl border border-line bg-card px-4 py-3">
      <input type="checkbox" className="mt-1 h-5 w-5 accent-[var(--color-accent)]" checked={on} disabled={busy} onChange={toggle} />
      <span>
        <span className="block text-sm font-medium">Off-plan day</span>
        <span className="block text-xs text-muted">
          Holiday, party or a day you didn&apos;t log properly. The weekly check-in leaves it out, and the weigh-ins for 3 days after, so it can&apos;t cut your target.
        </span>
      </span>
    </label>
  );
}
