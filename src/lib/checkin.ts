import { startOfWeek } from "./format";
import { dailyTargets, deficit, type Targets } from "./nutrition";
import type { Meal, Measurement, Profile, WeightEntry } from "./types";

/**
 * Energy in 1 kg of body-mass change during a diet. The old 7,700 kcal/kg rule assumes pure fat; measured
 * values are lower because part of the loss is water, glycogen and lean tissue: about 4,900 kcal/kg at
 * week 4, levelling off near 6,000 from week 6 (Heymsfield 2012, CALERIE). With the first weeks skipped
 * (SETTLE_DAYS), 6,000 is the better fit.
 */
const KCAL_PER_KG = 6000;
/** Early weight loss is mostly water and glycogen, so the first two weeks of logging are left out. */
const SETTLE_DAYS = 14;
const WINDOW_DAYS = 21;
/**
 * A day counts as logged only when it looks complete, so a forgotten dinner doesn't drag the average down:
 * at least 1,000 kcal and at least 70% of your typical (median) logged day. Counting part-logged days would
 * set the target from a too-low intake, and then a fully logged day at that target is a bigger real deficit
 * than intended (about 500 kcal/day in testing, the level that stops lean-mass gains).
 */
const MIN_DAY_KCAL = 1000;
const MIN_DAY_SHARE = 0.7;
const MIN_LOGGED_DAYS = 10;
/**
 * The most the target moves in one week. Energy-balance estimates are noisy week to week (water, sodium, logging
 * gaps), so adaptive apps smooth them; capping the step keeps one odd week (a holiday, a party) from cutting
 * the target hard. Increases are allowed to move a bit faster than cuts, because eating too little is the
 * riskier mistake for keeping muscle.
 */
const MAX_DOWN = 150;
const MAX_UP = 250;
/** Weeks of earlier check-ins replayed to apply the weekly cap (no stored state needed). */
const CHAIN_WEEKS = 6;
/** Three or more days in a row with nothing logged looks like time away: treated as off-plan. */
const GAP_DAYS = 3;
/** Weigh-ins on off-plan days and this many days after are left out of the trend (water and food bulk). */
const OFF_PLAN_SETTLE_DAYS = 3;
const MIN_WEIGH_INS = 6;

export type Checkin =
  | {
      ready: false;
      loggedDays: number;
      weighIns: number;
      needDays: number;
      needWeighIns: number;
      settlingUntil: Date | null;
      /** Earliest Monday the check-in can be ready, if logging and weighing continue daily. */
      firstCheckin: Date;
      /** Days left out because they looked part-logged. */
      partialDays: number;
      offPlanDays: number;
    }
  | {
      ready: true;
      weekOf: Date;
      avgIntake: number;
      loggedDays: number;
      weighIns: number;
      /** Trend from a least-squares line through the window's weigh-ins. */
      kgPerWeek: number;
      pctPerWeek: number;
      maintenance: number;
      formulaMaintenance: number;
      targets: Targets;
      verdict: "fast" | "on-track" | "recomp" | "slow" | "gaining";
      /** Waist trend over the window, when there are enough measurements. */
      waistCmPerWeek: number | null;
      advice: string;
      partialDays: number;
      /** Off-plan days (marked, or 3+ days with nothing logged) left out of intake and the weight trend. */
      offPlanDays: number;
      /** What this week's numbers alone would set, before the weekly cap. */
      rawKcal: number;
      /** Last week's target, when there was a check-in. */
      previousKcal: number | null;
      /** Why the target moved less than the raw number: capped, or held because of off-plan days. */
      limited: "capped" | "held" | null;
    };

function slopePerDay(points: { t: number; kg: number }[]): number {
  const n = points.length;
  const mt = points.reduce((s, p) => s + p.t, 0) / n;
  const mk = points.reduce((s, p) => s + p.kg, 0) / n;
  const num = points.reduce((s, p) => s + (p.t - mt) * (p.kg - mk), 0);
  const den = points.reduce((s, p) => s + (p.t - mt) ** 2, 0);
  return den === 0 ? 0 : num / den;
}

const dayKey = (iso: string) => new Date(iso).toLocaleDateString("en-CA");
const round = (n: number, to: number) => Math.round(n / to) * to;

/**
 * Weekly check-in, fixed for the week (uses the 3 weeks before this Monday).
 * Estimates real maintenance from logged intake and the weight trend (energy balance),
 * the same idea as adaptive-expenditure apps. Because it's calibrated against what you
 * log, consistent under-logging (photos tend to run low) is corrected automatically.
 */
type Opts = { dietStart?: string | null; waist?: Measurement[]; /** Days marked off-plan (YYYY-MM-DD). */ offPlan?: string[] };

export function weeklyCheckin(profile: Profile, weights: WeightEntry[], meals: Meal[], opts: Opts = {}, now = new Date()): Checkin {
  // Replay the last few weeks so each week's target moves at most MAX_DOWN / MAX_UP from the one before.
  let prev: number | null = null;
  let out: Checkin | null = null;
  for (let k = CHAIN_WEEKS; k >= 0; k--) {
    const at = new Date(now);
    at.setDate(at.getDate() - 7 * k);
    const c = rawCheckin(profile, weights, meals, opts, at);
    if (!c.ready) {
      if (k === 0) out = c;
      continue;
    }
    const { hold, formulaKcal, ...rest } = c;
    const base = prev ?? formulaKcal;
    let kcal = Math.min(base + MAX_UP, Math.max(base - MAX_DOWN, rest.targets.kcal));
    let limited: "capped" | "held" | null = kcal !== rest.targets.kcal ? "capped" : null;
    if (hold && kcal < base) {
      kcal = base;
      limited = "held";
    }
    if (k === 0) {
      const extra =
        limited === "held"
          ? " There were off-plan days lately, so your target hasn't come down this week: the scale needs a few days to settle."
          : limited === "capped"
            ? ` The target moves at most ${kcal < rest.targets.kcal ? MAX_UP : MAX_DOWN} kcal a week, so one unusual week can't swing it far.`
            : "";
      out = { ...rest, rawKcal: rest.targets.kcal, previousKcal: prev, limited, targets: { ...rest.targets, kcal }, advice: rest.advice + extra };
    }
    prev = kcal;
  }
  return out!;
}

/** Local YYYY-MM-DD. */
const keyOf = (d: Date) => d.toLocaleDateString("en-CA");

/** Off-plan days in [start, end): the ones marked, plus runs of GAP_DAYS or more with nothing logged. */
function offPlanSet(meals: Meal[], marked: string[], start: Date, end: Date, firstMeal: number | null): Set<string> {
  const set = new Set(marked);
  const logged = new Set(meals.map((m) => dayKey(m.eatenAt)));
  let run: string[] = [];
  const flush = () => {
    if (run.length >= GAP_DAYS) run.forEach((d) => set.add(d));
    run = [];
  };
  for (const d = new Date(start); d < end; d.setDate(d.getDate() + 1)) {
    const k = keyOf(d);
    if (firstMeal != null && d.getTime() < firstMeal) continue;
    if (logged.has(k)) flush();
    else run.push(k);
  }
  // A run still open at the end of the window counts only once it's long enough.
  flush();
  return set;
}

type Raw =
  | Extract<Checkin, { ready: false }>
  | (Omit<Extract<Checkin, { ready: true }>, "rawKcal" | "previousKcal" | "limited"> & { formulaKcal: number; hold: boolean });

function rawCheckin(profile: Profile, weights: WeightEntry[], meals: Meal[], opts: Opts, now: Date): Raw {
  const end = startOfWeek(now);
  const start = new Date(end);
  start.setDate(start.getDate() - WINDOW_DAYS);
  // Skip the settling weeks at the start of the diet.
  const settled = opts.dietStart ? new Date(Date.parse(opts.dietStart) + SETTLE_DAYS * 86400000) : null;
  if (settled && settled > start) start.setTime(settled.getTime());
  const inWindow = (iso: string) => {
    const t = Date.parse(iso);
    return t >= start.getTime() && t < end.getTime();
  };

  const firstMeal = opts.dietStart ? Date.parse(opts.dietStart) : null;
  const off = offPlanSet(meals.filter((m) => inWindow(m.eatenAt)), opts.offPlan ?? [], start, end, firstMeal);
  // Weigh-ins on an off-plan day and the few days after carry extra water and food, so they'd fake a fat gain.
  const offWeigh = new Set<string>();
  for (const d of off) for (let i = 0; i <= OFF_PLAN_SETTLE_DAYS; i++) {
    const x = new Date(`${d}T12:00:00`);
    x.setDate(x.getDate() + i);
    offWeigh.add(keyOf(x));
  }
  const byDay = new Map<string, number>();
  for (const m of meals.filter((m) => inWindow(m.eatenAt) && !off.has(dayKey(m.eatenAt)))) byDay.set(dayKey(m.eatenAt), (byDay.get(dayKey(m.eatenAt)) ?? 0) + m.kcal);
  const days = [...byDay.values()].filter((k) => k >= MIN_DAY_KCAL);
  const sorted = [...days].sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
  const logged = days.filter((k) => k >= median * MIN_DAY_SHARE);
  const partialDays = byDay.size - logged.length;
  const ws = weights.filter((w) => inWindow(w.measuredAt) && !offWeigh.has(dayKey(w.measuredAt)));
  const offPlanDays = [...off].filter((d) => inWindow(`${d}T12:00:00`)).length;

  if (logged.length < MIN_LOGGED_DAYS || ws.length < MIN_WEIGH_INS) {
    const needDays = Math.max(0, MIN_LOGGED_DAYS - logged.length);
    const needWeighIns = Math.max(0, MIN_WEIGH_INS - ws.length);
    // Days still to log start today; the settling weeks must be over and 10 days logged after them.
    const doneBy = Math.max(now.getTime() + Math.max(needDays, needWeighIns) * 86400e3, settled ? settled.getTime() + MIN_LOGGED_DAYS * 86400e3 : 0);
    const firstCheckin = startOfWeek(new Date(doneBy));
    firstCheckin.setDate(firstCheckin.getDate() + 7);
    return {
      ready: false,
      loggedDays: logged.length,
      weighIns: ws.length,
      needDays,
      needWeighIns,
      settlingUntil: settled && settled > now ? settled : null,
      firstCheckin,
      partialDays,
      offPlanDays,
    };
  }

  const avgIntake = logged.reduce((s, k) => s + k, 0) / logged.length;
  const kgPerDay = slopePerDay(ws.map((w) => ({ t: Date.parse(w.measuredAt) / 86400000, kg: w.kg })));
  const currentKg = ws.slice(-7).reduce((s, w) => s + w.kg, 0) / Math.min(7, ws.length);
  const formula = dailyTargets(profile, currentKg, now);
  // Energy balance, kept within ±25% of the formula so one odd fortnight can't swing it wildly.
  const observed = avgIntake - kgPerDay * KCAL_PER_KG;
  const maintenance = round(Math.min(formula.tdee * 1.25, Math.max(formula.tdee * 0.75, observed)), 50);
  const floor = profile.sex === "male" ? 1500 : 1200;

  const kgPerWeek = kgPerDay * 7;
  const pctPerWeek = (kgPerWeek / currentKg) * 100;

  // Waist trend: a shrinking waist with flat weight means fat is going and muscle is coming (a recomp).
  const waistFrom = start.getTime() - 7 * 86400000;
  const wm = (opts.waist ?? []).filter((m) => m.kind === "waist" && Date.parse(m.measuredAt) >= waistFrom && Date.parse(m.measuredAt) < end.getTime());
  const waistSpanDays = wm.length >= 2 ? (Date.parse(wm[wm.length - 1].measuredAt) - Date.parse(wm[0].measuredAt)) / 86400000 : 0;
  const waistCmPerWeek = waistSpanDays >= 10 ? Math.round(slopePerDay(wm.map((m) => ({ t: Date.parse(m.measuredAt) / 86400000, kg: m.cm }))) * 7 * 10) / 10 : null;

  const flat = pctPerWeek > -0.15 && pctPerWeek <= 0.15;
  const verdict =
    pctPerWeek < -0.75 ? "fast" : pctPerWeek <= -0.15 ? "on-track" : flat && waistCmPerWeek != null && waistCmPerWeek <= -0.2 ? "recomp" : pctPerWeek <= 0.15 ? "slow" : "gaining";
  // A recomp that's working keeps the calories you've been eating, rather than cutting further.
  const kcal = round(Math.max(verdict === "recomp" ? Math.min(avgIntake, maintenance) : maintenance - deficit(maintenance), floor), 50);
  const advice = {
    fast: "You're losing faster than 0.75% a week, which risks muscle. Your target has gone up to slow it down.",
    "on-track": "You're losing at a muscle-friendly pace. Keep going.",
    recomp: "Weight is flat but your waist is shrinking: you're losing fat and building muscle. Your target stays at what you've been eating.",
    slow: "Weight is about flat. Your target is now set from your real maintenance, so expect it to start moving. Measure your waist weekly so the check-in can tell if you're recomping.",
    gaining: "Weight is trending up. Your target is now set from your real maintenance. Check that every meal is being logged.",
  }[verdict];

  return {
    ready: true,
    weekOf: end,
    avgIntake: Math.round(avgIntake),
    loggedDays: logged.length,
    weighIns: ws.length,
    kgPerWeek: Math.round(kgPerWeek * 100) / 100,
    pctPerWeek: Math.round(pctPerWeek * 100) / 100,
    maintenance,
    formulaMaintenance: formula.tdee,
    targets: { kcal, protein: formula.protein, tdee: maintenance },
    verdict,
    waistCmPerWeek,
    advice,
    partialDays,
    offPlanDays,
    formulaKcal: formula.kcal,
    // Off-plan days in the last 10 days of the window: don't cut the target until the scale settles.
    hold: [...off].some((d) => Date.parse(`${d}T12:00:00`) >= end.getTime() - 10 * 86400e3 && Date.parse(`${d}T12:00:00`) < end.getTime()),
  };
}

/** Meals needed for the check-in window, plus the earlier weeks replayed for the weekly cap. */
export function checkinRange(now = new Date()) {
  const end = startOfWeek(now);
  const start = new Date(end);
  start.setDate(start.getDate() - WINDOW_DAYS - 7 * CHAIN_WEEKS);
  return { start, end };
}
