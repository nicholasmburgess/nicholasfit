import { hasSupabase } from "./supabase/config";
import { supabase } from "./supabase/client";
import type { Recipe } from "./recipe";

/**
 * Saved recipes, so leftovers are one tap on any device. Kept on this device (works offline and before the
 * table exists) and in your account (table `recipes`, 0009_recipes.sql): one JSON document per user.
 * Deleted ids are remembered so a delete on one device isn't undone by another.
 */
type Doc = { recipes: Recipe[]; deleted: string[] };
const KEY = "nf-recipes";
const DELETED = "nf-recipes-deleted";
const MAX = 30;

const valid = (r: Recipe | null | undefined): r is Recipe => !!r && !!r.id && r.servings > 0 && !!r.total;

function readLocal(): Doc {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    const deleted = JSON.parse(localStorage.getItem(DELETED) ?? "[]");
    return { recipes: Array.isArray(list) ? list.filter(valid) : [], deleted: Array.isArray(deleted) ? deleted : [] };
  } catch {
    return { recipes: [], deleted: [] };
  }
}

function writeLocal(d: Doc) {
  try {
    localStorage.setItem(KEY, JSON.stringify(d.recipes));
    localStorage.setItem(DELETED, JSON.stringify(d.deleted.slice(-200)));
  } catch {
    // Storage full or blocked: the recipe still works this time.
  }
}

/** Newest first; one copy per id (the newer edit) and per link. */
function merge(a: Doc, b: Doc): Doc {
  const deleted = [...new Set([...a.deleted, ...b.deleted])];
  const byId = new Map<string, Recipe>();
  for (const r of [...a.recipes, ...b.recipes]) {
    if (deleted.includes(r.id)) continue;
    const have = byId.get(r.id);
    if (!have || (r.updatedAt ?? "") > (have.updatedAt ?? "")) byId.set(r.id, r);
  }
  const sorted = [...byId.values()].sort((x, y) => (y.updatedAt ?? "").localeCompare(x.updatedAt ?? ""));
  const seen = new Set<string>();
  const recipes = sorted.filter((r) => !r.url || (!seen.has(r.url) && seen.add(r.url))).slice(0, MAX);
  return { recipes, deleted };
}

let tableMissing = false;

async function readRemote(): Promise<Doc | null> {
  if (!hasSupabase || tableMissing) return null;
  const { data, error } = await supabase().from("recipes").select("data").maybeSingle();
  if (error) {
    if (/recipes/.test(error.message)) tableMissing = true;
    return null;
  }
  const d = (data?.data ?? {}) as Partial<Doc>;
  return { recipes: Array.isArray(d.recipes) ? d.recipes.filter(valid) : [], deleted: Array.isArray(d.deleted) ? d.deleted : [] };
}

async function writeRemote(d: Doc) {
  if (!hasSupabase || tableMissing) return;
  const { data: u } = await supabase().auth.getUser();
  if (!u.user) return;
  const { error } = await supabase().from("recipes").upsert({ user_id: u.user.id, data: d, updated_at: new Date().toISOString() });
  if (error && /recipes/.test(error.message)) tableMissing = true;
}

/** This device's saved recipes, straight away. */
export function savedRecipes(): Recipe[] {
  return readLocal().recipes;
}

/** Merge this device's recipes with your account's, save both, and return the result. */
export async function syncRecipes(): Promise<Recipe[]> {
  const local = readLocal();
  const remote = await readRemote().catch(() => null);
  const merged = remote ? merge(local, remote) : local;
  writeLocal(merged);
  if (remote) await writeRemote(merged).catch(() => {});
  return merged.recipes;
}

export function rememberRecipe(r: Recipe) {
  const next = merge({ recipes: [{ ...r, updatedAt: new Date().toISOString() }], deleted: [] }, readLocal());
  writeLocal(next);
  void syncRecipes();
}

export function forgetRecipe(id: string) {
  const d = readLocal();
  writeLocal({ recipes: d.recipes.filter((r) => r.id !== id), deleted: [...d.deleted, id] });
  void syncRecipes();
}
