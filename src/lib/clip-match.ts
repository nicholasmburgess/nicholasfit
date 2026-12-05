import type { Exercise, LoadType } from "./exercises";
import type { Stretch } from "./stretches";

/**
 * Decides which ExerciseDB clip, if any, may be shown for one of our exercises or stretches.
 *
 * ExerciseDB's search is fuzzy, so its first result is often a different move or the wrong
 * equipment (a band or machine version, standing instead of seated, incline instead of flat).
 * Every exercise therefore has a rule: what to search for, words the clip's name must contain and
 * words it must not. A clip is only shown if its name passes; otherwise the app shows our own
 * photos, which always match. A missing clip is better than a wrong one.
 */
export type ClipRule = {
  /** Search terms to try, in order. */
  search: string[];
  /** Every pattern must match the clip's name. */
  must: RegExp[];
  /** No pattern may match the clip's name. */
  never: RegExp[];
};

const EQUIPMENT: Record<string, RegExp> = {
  barbell: /\bbarbell\b|\bolympic bar\b/,
  dumbbell: /\bdumbbells?\b/,
  cable: /\bcable\b|\bpulley\b/,
  kettlebell: /\bkettlebells?\b/,
};
/** Gear we don't have (or a different bar), so a clip using it is never right for us. */
const OTHER_GEAR = /\bsmith\b|\bez[- ]?(bar|curl)?\b|\blever\b|\bmachine\b|\bsled\b|\bbands?\b|\bresistance\b|\btrx\b|\bsuspension\b|\bstability ball\b|\bexercise ball\b|\bswiss ball\b|\bbosu\b|\bmedicine ball\b|\bsandbag\b|\btrap bar\b|\blandmine\b|\bweighted\b|\bassisted\b|\bplate\b|\brope climb\b|\broller\b|\bfoam\b/;

/** Words that change the move enough that a clip must agree with us on them. */
const VARIANTS: [RegExp, RegExp][] = [
  [/\bseated\b|\bsitting\b/, /\bseated\b|\bsitting\b/],
  [/\bincline\b/, /\bincline\b/],
  [/\bdecline\b/, /\bdecline\b/],
  [/\blying\b|\bprone\b|\bsupine\b/, /\blying\b|\bprone\b|\bsupine\b/],
  [/\bkneeling\b/, /\bkneeling\b/],
  [/\bone[- ]arm\b|\bsingle[- ]arm\b|\bone arm\b/, /\bone[- ]arm\b|\bsingle[- ]arm\b/],
  [/\bone[- ]leg(ged)?\b|\bsingle[- ]leg\b/, /\bone[- ]leg(ged)?\b|\bsingle[- ]leg\b/],
  [/\bclose[- ]grip\b|\bnarrow\b/, /\bclose[- ]grip\b|\bnarrow\b/],
  [/\bwide[- ]grip\b/, /\bwide[- ]grip\b/],
  [/\breverse\b/, /\breverse\b/],
  [/\bjump(ing)?\b/, /\bjump(ing)?\b/],
];

const FILLER = new Set(["with", "the", "on", "a", "an", "of", "to", "and", "or", "in", "medium", "attachment", "standing", "seated", "sitting", "lying", "kneeling", "incline", "decline", "one", "single", "arm", "two", "both", "grip", "close", "wide", "narrow", "barbell", "dumbbell", "dumbbells", "cable", "kettlebell", "kettlebells", "db", "bb", "biceps", "bicep", "bodyweight", "body", "exercise", "position", "positions", "hand"]);

/** Lower case, punctuation turned into spaces, so "Push-Up" reads "push up". */
export function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Matches a word anywhere, ignoring spaces and a plural "s": "pushup" finds "push-ups", "curls" finds "curl". */
function word(w: string): RegExp {
  const stem = w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w;
  return new RegExp(stem.split("").join("\\s?"));
}

/** Words of a name that must also appear in the clip's name. */
function coreWords(name: string): RegExp[] {
  return norm(name)
    .split(" ")
    .filter((w) => w && !FILLER.has(w) && !/^\d+$/.test(w))
    .map(word);
}

function equipmentRules(load: LoadType): { must: RegExp[]; never: RegExp[] } {
  const others = Object.entries(EQUIPMENT).filter(([k]) => k !== load).map(([, r]) => r);
  if (load in EQUIPMENT) return { must: [EQUIPMENT[load]], never: [...others, OTHER_GEAR] };
  // The rower is a machine: its own rule says which clips fit.
  if (load === "machine") return { must: [], never: others };
  // Body weight: no added load of any kind.
  return { must: [], never: [...others, OTHER_GEAR] };
}

/** Our name says seated and theirs says standing, or theirs says incline and ours doesn't, and so on. */
function variantRules(name: string): { must: RegExp[]; never: RegExp[] } {
  const n = norm(name);
  const must: RegExp[] = [];
  const never: RegExp[] = [];
  for (const [ours, theirs] of VARIANTS) (ours.test(n) ? must : never).push(theirs);
  // Seated for us means a standing clip is wrong. ("Standing" for us needs no word: it's the default.)
  if (/\bseated\b|\bsitting\b/.test(n)) never.push(/\bstanding\b/);
  return { must, never };
}

/**
 * Hand-checked rules for the exercises in our routines, written against ExerciseDB's own naming
 * ("dumbbell seated shoulder press", "cable seated row" and so on).
 */
const RULES: Record<string, Partial<ClipRule>> = {
  Goblet_Squat: { search: ["kettlebell goblet squat", "goblet squat"], must: [/goblet/, /squat/] },
  Barbell_Squat: { search: ["barbell full squat", "barbell squat"], must: [/squat/], never: [/front|overhead|split|box|jump|zercher|hack|sumo|bench|pause|narrow|wide|lunge|one leg|pistol|bulgarian/] },
  "Barbell_Bench_Press_-_Medium_Grip": { search: ["barbell bench press"], must: [/bench press/], never: [/close|wide|reverse|incline|decline|guillotine|floor|board|pin|paused|one arm|lying triceps/] },
  Dumbbell_Bench_Press: { search: ["dumbbell bench press"], must: [/bench press|\bpress\b/], never: [/incline|decline|close|neutral|hammer|one arm|single|alternat|reverse|fly|floor/] },
  Incline_Dumbbell_Press: { search: ["dumbbell incline bench press", "dumbbell incline press"], must: [/incline/, /press/], never: [/close|neutral|hammer|one arm|single|alternat|reverse|fly|twist|shoulder/] },
  Seated_Cable_Rows: { search: ["cable seated row", "seated cable row"], must: [/seated|sitting/, /\brow\b/], never: [/one arm|single|wide|rope|high|upright|rear delt|shrug/] },
  "One-Arm_Dumbbell_Row": { search: ["dumbbell one arm bent over row", "dumbbell one arm row"], must: [/one arm|single arm/, /\brow\b/], never: [/upright|incline|kneeling|rear delt|seated|lying/] },
  Romanian_Deadlift: { search: ["barbell romanian deadlift"], must: [/romanian/, /deadlift/], never: [/single|one leg|sumo|deficit/] },
  Barbell_Deadlift: { search: ["barbell deadlift"], must: [/deadlift/], never: [/romanian|stiff|straight leg|sumo|deficit|rack|single|one leg|snatch|jefferson|suitcase|clean|trap/] },
  Barbell_Hip_Thrust: { search: ["barbell hip thrust", "barbell glute bridge"], must: [/hip thrust|glute bridge/], never: [/single|one leg|march|frog/] },
  Dumbbell_Shoulder_Press: { search: ["dumbbell seated shoulder press", "dumbbell seated press"], must: [/seated|sitting/, /press/], never: [/arnold|neutral|one arm|single|alternat|behind|front raise|calf|triceps|curl|bench press/] },
  "Wide-Grip_Lat_Pulldown": { search: ["cable lat pulldown", "cable wide grip lat pulldown", "lat pulldown"], must: [/pull\s?down/], never: [/close|narrow|reverse|underhand|v bar|kneeling|one arm|single|straight arm|behind|rope|half|band/] },
  "Close-Grip_Front_Lat_Pulldown": { search: ["cable close grip front lat pulldown", "cable close grip pulldown", "v bar pulldown"], must: [/pull\s?down/, /close|narrow|v bar/], never: [/kneeling|one arm|single|straight arm|behind|rope|reverse|underhand/] },
  Split_Squat_with_Dumbbells: { search: ["dumbbell split squat"], must: [/split squat/], never: [/bulgarian|rear foot|elevated|single leg|jump|front foot|side|lateral/] },
  Face_Pull: { search: ["cable face pull", "face pull"], must: [/face pull|rear delt row.*rope|rope.*rear delt row/], never: [/kneeling|seated|lying/] },
  "One-Arm_Kettlebell_Swings": { search: ["kettlebell swing", "kettlebell two arm swing"], must: [/swing/], never: [/one arm|single|alternat|american|overhead|figure|split|hand to hand/] },
  "Triceps_Pushdown_-_Rope_Attachment": { search: ["cable pushdown with rope attachment", "cable rope pushdown", "triceps rope pushdown"], must: [/push\s?down/, /rope/], never: [/one arm|single|kneeling|reverse|overhead|incline/] },
  Hammer_Curls: { search: ["dumbbell hammer curl"], must: [/hammer/, /curl/], never: [/incline|preacher|cross|seated|one arm|single|alternat|concentration|rope|spider/] },
  Dumbbell_Bicep_Curl: { search: ["dumbbell biceps curl", "dumbbell curl"], must: [/curl/], never: [/hammer|incline|preacher|concentration|seated|zottman|spider|drag|reverse|wrist|cross|one arm|single|lying|prone|leg|tricep|21/] },
  Plank: { search: ["front plank", "plank"], must: [/plank/], never: [/side|twist|reach|jack|walk|up down|shoulder tap|knee|rotation|leg raise|arm raise|kick|crawl|push|ball/] },
  Dead_Bug: { search: ["dead bug"], must: [/dead\s?bug/], never: [] },
  Pallof_Press: { search: ["cable pallof press", "pallof press"], must: [/pallof/], never: [/rotation|twist|kneeling|half|overhead/] },
  Seated_Barbell_Military_Press: { search: ["barbell seated overhead press", "barbell seated military press", "barbell seated shoulder press"], must: [/seated|sitting/, /press/], never: [/behind|neck|calf|close|wide|bradford|bench press|triceps|good morning|twist/] },
  "Barbell_Incline_Bench_Press_-_Medium_Grip": { search: ["barbell incline bench press"], must: [/incline/, /press/], never: [/close|wide|reverse|shoulder raise|triceps|row|curl/] },
  Side_Lateral_Raise: { search: ["dumbbell lateral raise", "dumbbell side lateral raise"], must: [/lateral raise|side raise|lateral/], never: [/rear|front|incline|lying|bent|seated|one arm|single|leaning|cable|w press|to front|y raise|power/] },
  Cable_Seated_Lateral_Raise: { search: ["cable lateral raise", "cable one arm lateral raise"], must: [/lateral|side raise|deltoid raise/], never: [/rear|front|bent|lying|incline|cross/] },
  Cable_Rear_Delt_Fly: { search: ["cable rear delt fly", "cable reverse fly", "cable standing rear delt fly"], must: [/rear delt|reverse fl(y|ie)/, /fl(y|ie)|raise/], never: [/seated|lying|incline|kneeling|row|bent/] },
  Pushups: { search: ["push up", "push-up"], must: [/^push\s?ups?$/], never: [] },
  Rowing_Stationary: { search: ["rowing machine", "rower", "ergometer row"], must: [/rowing machine|rower|ergometer|row erg|indoor row/], never: [/band|cable|dumbbell|barbell|kettlebell|upright|bent|seated cable/] },
};

/** The rule for a lifting exercise: the hand-checked one, else one built from its name and equipment. */
export function exerciseRule(ex: Exercise): ClipRule {
  const gear = equipmentRules(ex.load);
  const own = RULES[ex.id];
  if (own) return { search: own.search ?? [ex.name], must: [...gear.must, ...(own.must ?? [])], never: [...gear.never, ...(own.never ?? [])] };
  const v = variantRules(ex.name);
  return {
    search: [ex.name],
    must: [...gear.must, ...v.must, ...coreWords(ex.name)],
    never: [...gear.never, ...v.never],
  };
}

/**
 * The rule for a stretch or warm-up drill: every key word of the search term must be in the clip's
 * name, or the stretch's own pattern must match it.
 */
export function stretchRule(s: Stretch): ClipRule {
  const term = s.videoSearch ?? s.name;
  const must = s.videoMatch ? [new RegExp(s.videoMatch.source, s.videoMatch.flags.replace("g", ""))] : coreWords(term.replace(/\bstretch(es)?\b/gi, ""));
  // A held stretch's clip must itself be a stretch, unless the stretch names its clip exactly.
  if (s.kind === "hold" && !s.videoMatch) must.push(/stretch|pose/);
  return { search: [term], must, never: [OTHER_GEAR, EQUIPMENT.barbell, EQUIPMENT.dumbbell, EQUIPMENT.cable, EQUIPMENT.kettlebell] };
}

/** Whether a clip's name passes a rule. */
export function clipFits(rule: ClipRule, clipName: string): boolean {
  const n = norm(clipName);
  return rule.must.every((r) => r.test(n)) && !rule.never.some((r) => r.test(n));
}

/** Of the search results, the passing clip with the plainest (shortest) name, or none. */
export function pickClip<T extends { name: string }>(rule: ClipRule, results: T[]): T | undefined {
  return results.filter((h) => clipFits(rule, h.name)).sort((a, b) => a.name.length - b.name.length)[0];
}
