import type { Exercise, LoadType } from "./exercises";

/**
 * Decides which ExerciseDB clip, if any, may be shown for one of our exercises or stretches.
 *
 * ExerciseDB's search is fuzzy, so its first result is often a different move. And the library we
 * can reach is small, with names that usually leave the equipment out ("Bench Press", "Goblet
 * Squat"). So the exercises in our routines and the stretches each point to one exact clip name,
 * picked by hand from what the library holds (see /exercises/clip-check). Anything without a clip
 * shows our own photos, which always match. A missing clip is better than a wrong one.
 */
export const CLIPS: Record<string, { name: string; gear: RegExp }> = {
  // Lifts. The free ExerciseDB plan holds about 200 exercises, so only these have a clip of the
  // right move with the right equipment. (Its Romanian Deadlift is a dumbbell one and its Hip
  // Thrusts are body weight, so those two show our photos.)
  Goblet_Squat: { name: "Goblet Squat", gear: /dumbbell|kettlebell/i },
  "Barbell_Bench_Press_-_Medium_Grip": { name: "Bench Press", gear: /barbell/i },
  "One-Arm_Dumbbell_Row": { name: "Dumbbell One Arm Bent-over Row", gear: /dumbbell/i },
  Dumbbell_Shoulder_Press: { name: "Seated Shoulder Press", gear: /dumbbell/i },
  Hammer_Curls: { name: "Hammer Curl", gear: /dumbbell/i },
  Side_Lateral_Raise: { name: "Lateral Raise", gear: /dumbbell/i },
  Plank: { name: "Front Plank", gear: /body ?weight/i },
  Pushups: { name: "Push-up", gear: /body ?weight/i },
  // Stretches and warm-up drills
  Seated_Floor_Hamstring_Stretch: { name: "Seated Single Leg Hamstring Stretch", gear: /body ?weight/i },
  Calf_Stretch_Hands_Against_Wall: { name: "Calf Stretch With Hands Against Wall", gear: /body ?weight/i },
  Arm_Circles: { name: "Circles Arm", gear: /body ?weight/i },
};

/** How to look a clip up: the term to search for, and whether a result is the right clip. */
export type ClipRule = { search: string; fits: (clipName: string, equipments?: string[]) => boolean };

/** ExerciseDB's equipment names for the gear we own. */
const GEAR_NAMES: Record<LoadType, RegExp> = {
  barbell: /barbell/i,
  dumbbell: /dumbbell/i,
  cable: /cable/i,
  kettlebell: /kettlebell/i,
  bodyweight: /body ?weight|none/i,
  machine: /row/i,
};

/** Lower case, punctuation turned into spaces, plural "s" dropped: "Push-ups" reads "push up". */
export function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w))
    .join(" ");
}

const GEAR_WORDS: Record<string, RegExp> = {
  barbell: /\bbarbell\b/,
  dumbbell: /\bdumbbell\b|\bdb\b/,
  cable: /\bcable\b/,
  kettlebell: /\bkettlebell\b/,
};
/** Gear we don't own, or "with towel" home versions: never right for us. */
const OTHER_GEAR = /\bsmith\b|\bez\b|\blever\b|\bmachine\b|\bsled\b|\bband\b|\btrx\b|\bsuspension\b|\bsuspended\b|\bball\b|\bbosu\b|\btowel\b|\bchair\b|\bweighted\b|\bassisted\b/;

/** A name without its equipment words, so "Dumbbell Hammer Curls" and "Hammer Curl" compare equal. */
function movement(name: string): string {
  let n = norm(name);
  for (const r of Object.values(GEAR_WORDS)) n = n.replace(new RegExp(r.source, "g"), " ");
  return n.replace(/\bbody only\b|\bbodyweight\b/g, " ").replace(/\s+/g, " ").trim();
}

/** The hand-picked clip: same name, and the right equipment. Equipment unknown is not accepted. */
function exact(clip: { name: string; gear: RegExp }): ClipRule {
  return { search: clip.name, fits: (n, equipments) => norm(n) === norm(clip.name) && Boolean(equipments?.some((e) => clip.gear.test(e))) };
}

/**
 * The rule for a lifting exercise. Routine exercises use their hand-picked clip, or none. The
 * coach's extra exercises accept only a clip with the same movement name, and none that names
 * different equipment.
 */
export function exerciseRule(ex: Exercise, core: boolean): ClipRule | null {
  if (CLIPS[ex.id]) return exact(CLIPS[ex.id]);
  if (core) return null;
  const others = Object.entries(GEAR_WORDS).filter(([k]) => k !== (ex.load as LoadType)).map(([, r]) => r);
  const want = movement(ex.name);
  return {
    search: ex.name,
    fits: (n, equipments) => {
      const m = norm(n);
      // When ExerciseDB says which equipment the clip uses, it must be ours.
      if (equipments?.length && !equipments.some((e) => GEAR_NAMES[ex.load].test(e))) return false;
      return movement(n) === want && !OTHER_GEAR.test(m) && !others.some((r) => r.test(m));
    },
  };
}

/** The rule for a stretch or drill: its hand-picked clip, or none. */
export function stretchRule(id: string): ClipRule | null {
  return CLIPS[id] ? exact(CLIPS[id]) : null;
}
