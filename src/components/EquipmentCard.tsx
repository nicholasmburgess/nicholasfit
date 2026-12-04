"use client";

import { useEffect, useState } from "react";
import { Button, Card } from "@/components/Card";
import { DEFAULT_EQUIPMENT, type Equipment, type Gear } from "@/lib/equipment";
import { planStore } from "@/lib/plan-store";

const ROWS: { key: "dumbbell" | "kettlebell" | "cable"; name: string; note: string }[] = [
  { key: "dumbbell", name: "Adjustable dumbbells", note: "Per dumbbell. Ironmaster: 5–75 lb in 5 lb steps." },
  { key: "kettlebell", name: "Adjustable kettlebell", note: "Ironmaster handle: 22.5 lb empty, 57.5 lb with the standard screws." },
  { key: "cable", name: "Cable stack", note: "Check the smallest step on your stack." },
];

/** Your equipment's real weight steps, so every suggestion is a weight you can load. Saved with your plan. */
export function EquipmentCard() {
  const [eq, setEq] = useState<Equipment | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    planStore.get().then((p) => setEq({ ...DEFAULT_EQUIPMENT, ...(p.equipment ?? {}) }));
  }, []);
  if (!eq) return null;

  const set = (k: (typeof ROWS)[number]["key"], patch: Partial<Gear>) => {
    setSaved(false);
    setEq({ ...eq, [k]: { ...eq[k], ...patch } });
  };
  const num = (v: string) => (v.trim() === "" ? NaN : Number(v));
  const valid = ROWS.every(({ key }) => eq[key].step > 0 && eq[key].min >= 0 && eq[key].max > eq[key].min) && eq.barbellStepKg > 0;

  async function save() {
    setError(null);
    try {
      const p = await planStore.get();
      await planStore.save({ ...p, equipment: eq! });
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save");
    }
  }

  const field = "w-16 rounded-lg border border-line bg-card-2 px-2 py-1 text-center text-sm tabular-nums";
  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-semibold">Your equipment</h2>
        <p className="text-xs text-muted">Weight suggestions snap to these steps, and lb gear shows what to load.</p>
      </div>
      {ROWS.map(({ key, name, note }) => (
        <div key={key} className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium">{name}</span>
            <select value={eq[key].unit} onChange={(e) => set(key, { unit: e.target.value as Gear["unit"] })} className="rounded-lg border border-line bg-card-2 px-2 py-1 text-sm">
              <option value="lb">lb</option>
              <option value="kg">kg</option>
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            From <input inputMode="decimal" className={field} defaultValue={eq[key].min} onChange={(e) => set(key, { min: num(e.target.value) })} />
            to <input inputMode="decimal" className={field} defaultValue={eq[key].max} onChange={(e) => set(key, { max: num(e.target.value) })} />
            in steps of <input inputMode="decimal" className={field} defaultValue={eq[key].step} onChange={(e) => set(key, { step: num(e.target.value) })} />
          </div>
          <p className="text-xs text-muted">{note}</p>
        </div>
      ))}
      <div className="flex items-center gap-2 text-sm">
        <span className="font-medium">Barbell: smallest jump</span>
        <input inputMode="decimal" className={field} defaultValue={eq.barbellStepKg} onChange={(e) => { setSaved(false); setEq({ ...eq, barbellStepKg: num(e.target.value) }); }} />
        <span className="text-xs text-muted">kg (two of your smallest plates)</span>
      </div>
      <Button className="w-full" disabled={!valid} onClick={save}>
        {saved ? "Saved" : "Save equipment"}
      </Button>
      {!valid && <p className="text-xs text-danger">Check the numbers: steps above 0 and the top above the bottom.</p>}
      {error && <p className="text-sm text-danger">{error}</p>}
    </Card>
  );
}
