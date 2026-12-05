import { getExercise, type LoadType } from "./exercises";

/**
 * Your equipment's real weights, so suggestions are always weights you can load.
 * Defaults (Nicholas's own gear, 2026-12-05): Ironmaster dumbbells, 4.5 kg (10 lb) empty handle, 1.1 and 2.2 kg plates;
 * a matching plate goes on each end, so the smallest change is 2.3 kg (to 34 kg, the 75 lb set). The
 * kettlebell is 10.2 kg (22.5 lb) empty with the same plates, so 1.1 kg steps, up to 26.1 kg (57.5 lb, the standard
 * screws, per Ironmaster's product page). Cable stack: 10 lb top plate then 5 lb plates (from a photo of Nicholas's stack); the
 * top of the stack is a setting to check.
 * Weights are stored and shown in kg everywhere (as the stack and plates are labelled); lb-made gear only
 * decides which kg values exist, e.g. 6.8, 9.1, 11.3 kg for 5 lb steps.
 */
export type Gear = { unit: "kg" | "lb"; min: number; max: number; step: number };
export type Equipment = { dumbbell: Gear; kettlebell: Gear; cable: Gear; /** Smallest jump the barbell plates allow (kg, a pair of the smallest plates). */ barbellStepKg: number };

export const DEFAULT_EQUIPMENT: Equipment = {
  dumbbell: { unit: "lb", min: 10, max: 75, step: 5 },
  kettlebell: { unit: "lb", min: 22.5, max: 57.5, step: 2.5 },
  cable: { unit: "lb", min: 10, max: 200, step: 5 },
  barbellStepKg: 2.5,
};

const LB = 0.45359237;
let current: Equipment = DEFAULT_EQUIPMENT;

/** Set the equipment in use (from the saved plan). Missing parts keep the defaults. */
export function setEquipment(e: Partial<Equipment> | null | undefined) {
  current = { ...DEFAULT_EQUIPMENT, ...(e ?? {}) };
}
export const getEquipment = () => current;

const gearFor = (load: LoadType | undefined): Gear | null =>
  load === "dumbbell" ? current.dumbbell : load === "kettlebell" ? current.kettlebell : load === "cable" ? current.cable : null;

const toKg = (g: Gear, n: number) => (g.unit === "lb" ? Math.round(n * LB * 10) / 10 : n);
const fromKg = (g: Gear, kg: number) => (g.unit === "lb" ? kg / LB : kg);

/** Every weight this gear can be set to, lightest first (kg). */
function settings(g: Gear): number[] {
  const out: number[] = [];
  for (let n = g.min; n <= g.max + 1e-9 && out.length < 400; n += g.step) out.push(toKg(g, Math.round(n * 100) / 100));
  return out;
}

/** Nearest weight you can actually load for this exercise. Barbell rounds to the plate step; bodyweight is unchanged. */
export function snap(exerciseId: string, kg: number): number {
  const ex = getExercise(exerciseId);
  if (!ex) return kg;
  if (ex.load === "barbell") return Math.max(20, Math.round(kg / current.barbellStepKg) * current.barbellStepKg);
  const g = gearFor(ex.load);
  if (!g) return kg;
  const all = settings(g);
  return all.reduce((best, w) => (Math.abs(w - kg) < Math.abs(best - kg) ? w : best), all[0]);
}

/**
 * The weight `steps` settings above (or below, when negative) `kg`. For the adjustable set and the cable stack,
 * the exercise's usual increment is turned into whole steps of your gear (at least one).
 */
export function stepFrom(exerciseId: string, kg: number, steps: number): number {
  const ex = getExercise(exerciseId);
  if (!ex) return kg;
  if (ex.load === "barbell") {
    const inc = Math.max(ex.increment, current.barbellStepKg);
    return Math.max(20, Math.round((kg + steps * inc) / current.barbellStepKg) * current.barbellStepKg);
  }
  const g = gearFor(ex.load);
  if (!g) return kg + steps * ex.increment;
  const all = settings(g);
  const per = Math.max(1, Math.round(ex.increment / toKg(g, g.step)));
  const at = all.indexOf(snap(exerciseId, kg));
  return all[Math.min(all.length - 1, Math.max(0, at + steps * per))];
}

/** True when this exercise is already at the heaviest setting of your gear. */
export function atMax(exerciseId: string, kg: number): boolean {
  const g = gearFor(getExercise(exerciseId)?.load);
  if (!g) return false;
  const all = settings(g);
  return snap(exerciseId, kg) >= all[all.length - 1];
}

/** A gear value shown in kg (lb gear converted), rounded to 0.1 kg like the stack's own labels. */
export function shownKg(g: Gear, n: number): number {
  return Math.round(toKg(g, n) * 10) / 10;
}

/** Back from a kg value typed in settings to the gear's own unit (lb gear snaps to 0.5 lb). */
export function fromShownKg(g: Gear, kg: number): number {
  return g.unit === "lb" ? Math.round(fromKg(g, kg) * 2) / 2 : kg;
}

/**
 * What to put on the adjustable set for this weight, so there's nothing to work out mid-workout, e.g.
 * "Each end: 2 × 2.2 + 1 × 1.1 kg". Ironmaster plates are 5 lb and 2.5 lb, labelled 2.2 and 1.1 kg (Nicholas's set).
 * Dumbbells take the same plates on both ends; the kettlebell's plates all go on its one post. Null for anything
 * else, or for gear set up in kg (plates unknown).
 */
export function loadingText(exerciseId: string, kg: number | null): string | null {
  const load = getExercise(exerciseId)?.load;
  if (kg == null || (load !== "dumbbell" && load !== "kettlebell")) return null;
  const g = gearFor(load)!;
  if (g.unit !== "lb") return null;
  const ends = load === "dumbbell" ? 2 : 1;
  const lb = Math.round(fromKg(g, snap(exerciseId, kg)) / 2.5) * 2.5;
  let left = (lb - g.min) / ends;
  if (left < 0) return null;
  if (left === 0) return load === "dumbbell" ? "Empty handles" : "Empty kettlebell";
  const big = Math.floor(left / 5 + 1e-9);
  left -= big * 5;
  const small = Math.round(left / 2.5);
  const parts = [big && `${big} × 2.2`, small && `${small} × 1.1`].filter(Boolean).join(" + ");
  return `${load === "dumbbell" ? "Each end" : "Add"}: ${parts} kg`;
}

/** One line for the weekly coach, so it knows the real limits. */
export function equipmentRule(e: Equipment = current): string {
  const d = (g: Gear) => `${shownKg(g, g.min)}–${shownKg(g, g.max)} kg in ${shownKg(g, g.step)} kg steps`;
  return `Equipment: adjustable dumbbells ${d(e.dumbbell)} each; adjustable kettlebell ${d(e.kettlebell)}; cable stack ${d(e.cable)}. When the kettlebell is at its heaviest setting and goblet squats reach the top of the range, it's time for Barbell_Squat.`;
}
