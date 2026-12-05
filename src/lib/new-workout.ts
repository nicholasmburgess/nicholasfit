import { fitAdjustable } from "./adjustable";
import { atMax, setEquipment, snap } from "./equipment";
import { getExercise } from "./exercises";
import { DEFAULT_PLAN, planRoutines, type Plan } from "./plan";
import { buildEntry, exerciseHistory } from "./progression";
import { withRowPlan } from "./row-sessions";
import type { Target, Workout } from "./types";

/** A new workout for a routine (or an empty one), with weights suggested from history. Pure: shared with the iPhone app. */
export function buildWorkout(id: string, history: Workout[], routineKey: string | null, plan: Plan = DEFAULT_PLAN, now = new Date()): Workout {
  setEquipment(plan.equipment);
  const routine = routineKey ? planRoutines(plan).find((r) => r.key === routineKey) : undefined;
  const used = new Set(routine?.items.map((i) => i.exerciseId) ?? []);
  return withRowPlan({
    id,
    name: routine?.name ?? "Workout",
    templateKey: routine?.key ?? null,
    startedAt: now.toISOString(),
    finishedAt: null,
    entries: routine
      ? fitAdjustable(
          routine.items.map((i) => {
            let exerciseId = resolveSwap(history, routine.key, i.exerciseId);
            // A slot that moved on to its harder core exercise keeps that exercise's own targets (not the plank's seconds).
            let target = CORE_NEXT[i.exerciseId]?.exerciseId === exerciseId ? CORE_NEXT[i.exerciseId].target : i.target;
            let hint: string | undefined;
            const harder = nextCoreStep(history, exerciseId, target);
            if (harder && !used.has(harder.exerciseId)) {
              ({ exerciseId, target, hint } = harder);
            }
            let e = buildEntry(history, exerciseId, target, i.exerciseId, now);
            // First back squat after outgrowing the goblet squat: start near 1.5 × the kettlebell, not the empty bar.
            if (exerciseId === "Barbell_Squat" && hint && !exerciseHistory(history, exerciseId).length) {
              const kb = Math.max(0, ...(exerciseHistory(history, "Goblet_Squat")[0]?.sets.map((s) => s.weight ?? 0) ?? [0]));
              const w = snap(exerciseId, Math.max(20, kb * 1.5));
              e = { ...e, sets: e.sets.map((s) => ({ ...s, weight: w })) };
            }
            return { ...e, ...(hint && !exerciseHistory(history, exerciseId).length ? { hint } : {}), ...(i.group ? { group: i.group } : {}) };
          }),
        )
      : [],
    notes: "",
  }, history, plan);
}

/**
 * Use the exercise swapped into this routine slot most recently, so a swap sticks for future sessions.
 * A swap made "just for today" is skipped, so the session after goes back to the earlier choice.
 */
export function resolveSwap(history: Workout[], routineKey: string, slot: string): string {
  const entries = history
    .filter((w) => w.finishedAt && w.templateKey === routineKey)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .flatMap((w) => w.entries.filter((e) => (e.slot ?? e.exerciseId) === slot));
  return entries.find((e) => !e.swapToday)?.exerciseId ?? slot;
}

/**
 * Exercises that move on to a harder one once outgrown:
 * - planks held for the full time on every set, two sessions running: Pallof press (loaded core)
 * - goblet squats at the heaviest kettlebell setting with every set at the top of the range: back squat in the rack
 */
export const CORE_NEXT: Record<string, { exerciseId: string; target: Target; ready: (history: Workout[], target: Target) => string | null }> = {
  Plank: {
    exerciseId: "Pallof_Press",
    target: { sets: 3, repMin: 10, repMax: 15, restSec: 60 },
    ready: (history, target) => {
      const last2 = exerciseHistory(history, "Plank").slice(0, 2);
      const ok = last2.length === 2 && last2.every((h) => h.sets.length >= target.sets && h.sets.every((s) => (s.reps ?? 0) >= target.repMax));
      return ok ? `Planks mastered (${target.sets} × ${target.repMax} s twice): moved on to Pallof Press` : null;
    },
  },
  Goblet_Squat: {
    exerciseId: "Barbell_Squat",
    target: { sets: 3, repMin: 6, repMax: 10, restSec: 150 },
    ready: (history, target) => {
      const last = exerciseHistory(history, "Goblet_Squat")[0];
      if (!last) return null;
      const w = Math.max(...last.sets.map((s) => s.weight ?? 0));
      const ok = atMax("Goblet_Squat", w) && last.sets.length >= target.sets && last.sets.every((s) => (s.reps ?? 0) >= target.repMax);
      return ok ? "Goblet squats outgrew the heaviest kettlebell: moved on to back squats in the rack. Set the safeties just below your bottom position" : null;
    },
  },
};

function nextCoreStep(history: Workout[], exerciseId: string, target: Target): { exerciseId: string; target: Target; hint: string } | null {
  const next = CORE_NEXT[exerciseId];
  if (!next || !getExercise(next.exerciseId)) return null;
  const hint = next.ready(history, target);
  return hint ? { exerciseId: next.exerciseId, target: next.target, hint } : null;
}

/**
 * The plan's routines as they are actually being trained: each slot shows the exercise in use now (a kept swap,
 * or plank moved on to Pallof press) with its targets, so the weekly coach and set counts see the real plan.
 */
export function liveRoutines(plan: Plan, history: Workout[]): Plan["routines"] {
  return plan.routines.map((r) => ({
    ...r,
    items: r.items.map((i) => {
      const id = resolveSwap(history, r.key, i.exerciseId);
      if (id === i.exerciseId) return i;
      return { ...i, exerciseId: id, target: CORE_NEXT[i.exerciseId]?.exerciseId === id ? CORE_NEXT[i.exerciseId].target : i.target };
    }),
  }));
}
