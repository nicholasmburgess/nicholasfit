/** A recipe read from a link (or pasted), with Claude's nutrition for the whole batch. Shared by server and client. */
export type RecipeIngredient = { name: string; amount: string; kcal: number; protein: number; carbs: number; fat: number };

export type Macros = { kcal: number; protein: number; carbs: number; fat: number };

export type Recipe = {
  id: string;
  url: string | null;
  title: string;
  servings: number;
  /** Whether the number of servings came from the recipe itself or was guessed. */
  servingsFromRecipe: boolean;
  ingredients: RecipeIngredient[];
  /** Whole recipe. */
  total: Macros;
  /** What one serving looks like, e.g. "about 380 g, a full pasta bowl". */
  servingSize: string;
  /** Cooked weight of the whole batch in grams (estimate). */
  totalWeightG: number;
  confidence: "low" | "medium" | "high";
  note: string;
};

export type PortionEstimate = { servings: number; portion: string; confidence: "low" | "medium" | "high"; note: string };

export function perServing(r: Recipe): Macros {
  return scale(r.total, 1 / r.servings);
}

export function scale(m: Macros, f: number): Macros {
  return { kcal: Math.round(m.kcal * f), protein: Math.round(m.protein * f * 10) / 10, carbs: Math.round(m.carbs * f * 10) / 10, fat: Math.round(m.fat * f * 10) / 10 };
}

/** True when the text is just a web link (what you get when pasting from Safari's share sheet). */
export function looksLikeUrl(text: string): boolean {
  return /^https?:\/\/\S+$/i.test(text.trim()) || /^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+\/\S*$/i.test(text.trim());
}

export function normaliseUrl(text: string): string {
  const t = text.trim();
  return /^https?:\/\//i.test(t) ? t : `https://${t}`;
}
