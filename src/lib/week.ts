import { getExercise } from "./exercises";
import { startOfWeek } from "./format";
import { isHarderRow } from "./row-sessions";
import { WEEKLY_GOAL } from "./stats";
import type { Workout } from "./types";

export type DayPick = "lift" | "harder-row" | "easy-row" | "stretch" | "rest";

export type WeekView = {
  lifts: number;
  goal: number;
  rows: number;
  hardRow: boolean;
  stretches: number;
  liftedToday: boolean;
  /** What today is best for, and why. */
  pick: DayPick;
  why: string;
  /** One mark per day Mon–Sun: what was done. */
  days: { label: string; lift: boolean; row: boolean; stretch: boolean; today: boolean }[];
};

const isLift = (w: Workout) => w.entries.some((e) => getExercise(e.exerciseId)?.pattern !== "Cardio" && e.sets.some((s) => s.done));
const isRow = (w: Workout) => !isLift(w) && w.entries.some((e) => getExercise(e.exerciseId)?.pattern === "Cardio" && e.sets.some((s) => s.done));
const dayKey = (d: Date) => d.toLocaleDateString("en-CA");

/**
 * This week at a glance, and a pick for today. Full-body sessions work every muscle, so a day between them
 * helps recovery (muscle protein synthesis stays raised for about 24–48 h after training); the harder row
 * goes on a day without lifting, as the Row tab says. When the days left are needed to reach three lifts,
 * back-to-back days are fine.
 */
export function weekView(workouts: Workout[], stretchDays: string[] = [], now = new Date()): WeekView {
  const start = startOfWeek(now);
  const done = workouts.filter((w) => w.finishedAt && Date.parse(w.startedAt) >= start.getTime());
  const today = dayKey(now);
  const yest = new Date(now);
  yest.setDate(yest.getDate() - 1);
  const lifts = done.filter(isLift);
  const rows = done.filter(isRow);
  const liftedToday = lifts.some((w) => dayKey(new Date(w.startedAt)) === today);
  const rowedToday = rows.some((w) => dayKey(new Date(w.startedAt)) === today);
  // Yesterday may be last week (Monday), so look at all workouts for it.
  const liftedYesterday = workouts.some((w) => w.finishedAt && isLift(w) && dayKey(new Date(w.startedAt)) === dayKey(yest));
  const hardRow = rows.some(isHarderRow);
  const stretchedToday = stretchDays.includes(today);
  const weekStretch = stretchDays.filter((d) => d >= dayKey(start));
  const daysLeft = 7 - ((now.getDay() + 6) % 7); // including today
  const need = Math.max(0, WEEKLY_GOAL - lifts.length);

  let pick: DayPick;
  let why: string;
  if (liftedToday) {
    pick = stretchedToday ? "rest" : "stretch";
    why = stretchedToday ? "Lifting and stretching done. Rest up." : "Lifting done. A short stretch while you're warm is the best next step.";
  } else if (rowedToday) {
    pick = need > 0 && daysLeft <= need ? "lift" : stretchedToday ? "rest" : "stretch";
    why = pick === "lift" ? `You still need ${need} ${need === 1 ? "lift" : "lifts"} with ${daysLeft} ${daysLeft === 1 ? "day" : "days"} left.` : "Row done today.";
  } else if (need > 0 && (!liftedYesterday || daysLeft <= need)) {
    pick = "lift";
    why = liftedYesterday ? `Back-to-back is fine this week: ${need} ${need === 1 ? "lift" : "lifts"} to go and ${daysLeft} ${daysLeft === 1 ? "day" : "days"} left.` : `${lifts.length} of ${WEEKLY_GOAL} lifts done this week.`;
  } else if (need > 0) {
    pick = hardRow ? "easy-row" : "harder-row";
    why = `You lifted yesterday, so today's a day off lifting. ${hardRow ? "An easy row or a stretch keeps you moving." : "A good day for this week's harder row."}`;
  } else {
    pick = hardRow ? (stretchedToday ? "rest" : "easy-row") : "harder-row";
    why = hardRow ? `All ${WEEKLY_GOAL} lifts and the harder row done. Anything extra is a bonus.` : `All ${WEEKLY_GOAL} lifts done. The harder row is still to do this week.`;
  }

  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    const k = dayKey(d);
    const on = (w: Workout) => dayKey(new Date(w.startedAt)) === k;
    return { label: d.toLocaleDateString("en-AU", { weekday: "narrow" }), lift: lifts.some(on), row: rows.some(on), stretch: stretchDays.includes(k), today: k === today };
  });
  return { lifts: lifts.length, goal: WEEKLY_GOAL, rows: rows.length, hardRow, stretches: weekStretch.length, liftedToday, pick, why, days };
}
