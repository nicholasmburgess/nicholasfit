"use client";

import { useEffect, useState } from "react";
import { Button, Card } from "@/components/Card";
import { healthError, listHealthDays, listHealthWorkouts, recoverySummary } from "@/lib/health-store";
import { onNative, postNative, useIsNativeApp, type HealthDay, type HealthWorkout } from "@/lib/native";


/** Sleep, resting heart rate, HRV and rows from Apple Health (synced by the iPhone app). */
export function HealthCard() {
  const native = useIsNativeApp();
  const [days, setDays] = useState<HealthDay[] | null>(null);
  const [rows, setRows] = useState<HealthWorkout[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () =>
    Promise.all([listHealthDays(28), listHealthWorkouts(28)])
      .then(([d, w]) => {
        setDays(d);
        setRows(w);
        setError(null);
      })
      .catch((e) => {
        setDays([]);
        setError(healthError(e));
      });

  useEffect(() => {
    load();
    const saved = (e: Event) => {
      const err = (e as CustomEvent<string | undefined>).detail;
      setBusy(false);
      if (err) setError(err);
      else load();
    };
    window.addEventListener("nicholasfit-health-saved", saved);
    const off = onNative((m) => {
      if (m.type === "healthData" && m.error) {
        setError(m.error);
        setBusy(false);
      }
    });
    return () => {
      window.removeEventListener("nicholasfit-health-saved", saved);
      off();
    };
  }, []);

  const sync = () => {
    setBusy(true);
    setError(null);
    postNative({ type: "healthSync", days: 28 });
  };

  if (!days) return null;
  if (!days.length && !native) return null;
  const s = recoverySummary(days);

  return (
    <Card className="space-y-3">
      <div className="flex items-baseline justify-between">
        <h2 className="font-semibold">Apple Health</h2>
        {native && (
          <button
            className="text-sm text-accent disabled:opacity-50"
            disabled={busy}
            onClick={sync}
          >
            {busy ? "Syncing…" : "Sync"}
          </button>
        )}
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
      {days.length === 0 ? (
        <div className="space-y-2">
          <p className="text-sm text-muted">Bring in your steps and Concept2 rows from Apple Health.</p>
          {native && (
            <Button
              disabled={busy}
              onClick={sync}
            >
              Connect Apple Health
            </Button>
          )}
        </div>
      ) : (
        <>
          <div>
            <p className="text-lg font-semibold tabular-nums">{s.steps != null ? s.steps.toLocaleString("en-AU") : "–"}</p>
            <p className="text-xs text-muted">Steps a day, last 7 days</p>
          </div>
        </>
      )}
      {rows.length > 0 && (
        <div>
          <h3 className="mb-1 text-sm font-semibold">Rows from Apple Health</h3>
          <ul className="space-y-1 text-sm">
            {rows.slice(0, 5).map((r) => (
              <li key={r.id} className="flex justify-between gap-3">
                <span>
                  {r.distanceM ? `${r.distanceM.toLocaleString("en-AU")} m` : "Row"} · {Math.round(r.minutes)} min
                </span>
                <span className="shrink-0 text-muted">{new Date(r.startedAt).toLocaleDateString("en-AU", { day: "numeric", month: "short" })}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
