"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/Card";
import { resizePhoto } from "@/lib/image";
import { amountNumber, perServing, scale, totalOf, type PortionEstimate, type Recipe, type RecipeIngredient } from "@/lib/recipe";
import { rememberRecipe } from "@/lib/recipe-store";
import { newId } from "@/lib/store";
import type { Meal } from "@/lib/types";

export { forgetRecipe, rememberRecipe, savedRecipes, syncRecipes } from "@/lib/recipe-store";

function fmt(n: number) {
  return String(Math.round(n * 100) / 100);
}

export function RecipePortion({ recipe: initial, eatenAt, onSave, onBack }: { recipe: Recipe; eatenAt: () => string; onSave: (m: Meal) => Promise<void>; onBack: () => void }) {
  const [recipe, setRecipe] = useState(initial);
  const [servingsText, setServingsText] = useState(String(initial.servings));
  const [eaten, setEaten] = useState(1);
  const [photo, setPhoto] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [est, setEst] = useState<PortionEstimate | null>(null);
  const [busy, setBusy] = useState<"photo" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  /** Sides on the plate (from the estimate) that are switched on. */
  const [sidesOn, setSidesOn] = useState<boolean[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  const one = perServing(recipe);
  const dish = scale(recipe.total, eaten / recipe.servings);
  const sides = (est?.sides ?? []).filter((_, i) => sidesOn[i]);
  const meal = sides.reduce((t, x) => ({ kcal: t.kcal + x.kcal, protein: t.protein + x.protein, carbs: t.carbs + x.carbs, fat: t.fat + x.fat }), dish);

  /** Change one ingredient's amount (scaling its nutrition) or remove it: cooked it differently this time. */
  function editIngredient(n: number, next: RecipeIngredient | null) {
    const ingredients = recipe.ingredients.flatMap((x, i) => (i !== n ? [x] : next ? [next] : []));
    if (!ingredients.length) return;
    const r = { ...recipe, ingredients, total: totalOf(ingredients) };
    setRecipe(r);
    rememberRecipe(r);
  }

  function setAmount(n: number, text: string) {
    const ing = recipe.ingredients[n];
    const was = amountNumber(ing.amount);
    const now = Number(text);
    if (was == null || !(was > 0) || !Number.isFinite(now) || now <= 0) return;
    const f = now / was;
    const r1 = (x: number) => Math.round(x * 10) / 10;
    editIngredient(n, { ...ing, amount: ing.amount.replace(/^\d+(?:\.\d+)?/, String(now)), kcal: Math.round(ing.kcal * f), protein: r1(ing.protein * f), carbs: r1(ing.carbs * f), fat: r1(ing.fat * f) });
  }

  function changeServings(v: string) {
    setServingsText(v);
    const n = Number(v);
    if (Number.isFinite(n) && n > 0 && n <= 100) {
      const next = { ...recipe, servings: n, servingsFromRecipe: true };
      setRecipe(next);
      rememberRecipe(next);
    }
  }

  async function judge(image: string | null, words = note) {
    setBusy("photo");
    setError(null);
    try {
      const res = await fetch("/api/recipe-portion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipe, image: image ?? undefined, note: words }),
      });
      const data = await res.json().catch(() => ({ error: "Unexpected response" }));
      if (!res.ok) throw new Error(data.error ?? "Estimate failed");
      setEst(data);
      setEaten(data.servings);
      setSidesOn((data.sides ?? []).map(() => true));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Estimate failed");
    } finally {
      setBusy(null);
    }
  }

  async function pickPhoto(f: File | undefined) {
    if (!f) return;
    try {
      const p = await resizePhoto(f);
      setPhoto(p);
      await judge(p);
    } catch {
      setError("Couldn't read that photo");
    }
  }

  async function save() {
    setBusy("save");
    setError(null);
    try {
      const portion = `${fmt(eaten)} of ${fmt(recipe.servings)} serves${est?.portion ? ` (${est.portion})` : ""}`;
      await onSave({
        id: newId(),
        eatenAt: eatenAt(),
        description: sides.length ? `${recipe.title} with ${sides.map((x) => x.name.toLowerCase()).join(", ")}` : recipe.title,
        items: [{ name: recipe.title, portion, ...dish }, ...sides.map((x) => ({ name: x.name, portion: x.portion, kcal: x.kcal, protein: x.protein, carbs: x.carbs, fat: x.fat }))],
        kcal: meal.kcal,
        protein: Math.round(meal.protein),
        carbs: Math.round(meal.carbs),
        fat: Math.round(meal.fat),
        // The recipe is fairly certain; the portion is the weak link.
        confidence: est ? est.confidence : recipe.confidence === "high" ? "medium" : recipe.confidence,
      });
      rememberRecipe(recipe);
      onBack();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      setBusy(null);
    }
  }

  const step = (d: number) => setEaten((v) => Math.max(0.25, Math.round((v + d) * 4) / 4));

  return (
    <div className="space-y-3">
      <div>
        <p className="font-medium leading-snug">
          {recipe.url ? (
            <a href={recipe.url} target="_blank" rel="noreferrer" className="underline decoration-line underline-offset-2">
              {recipe.title}
            </a>
          ) : (
            recipe.title
          )}
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-1 text-xs text-muted">
          Makes
          <input
            inputMode="decimal"
            aria-label="Servings the recipe makes"
            value={servingsText}
            onChange={(e) => changeServings(e.target.value)}
            className="w-10 rounded-md border border-line bg-card-2 px-1 py-0.5 text-center text-xs text-text tabular-nums"
          />
          serves{!recipe.servingsFromRecipe && " (guessed)"} · {one.kcal} kcal and {Math.round(one.protein)} g protein each
        </p>
        <p className="text-xs text-muted">One serve: {recipe.servingSize}</p>
      </div>

      <details className="rounded-xl bg-card-2 px-3 py-2 text-sm">
        <summary className="cursor-pointer text-muted">Ingredients ({recipe.ingredients.length})</summary>
        <ul className="mt-1 divide-y divide-line">
          {recipe.ingredients.map((i, n) => {
            const num = amountNumber(i.amount);
            return (
              <li key={`${n}-${i.name}`} className="flex items-center justify-between gap-3 py-1">
                <span className="min-w-0">
                  {i.name}{" "}
                  {editing && num != null ? (
                    <input
                      inputMode="decimal"
                      aria-label={`Amount of ${i.name}`}
                      defaultValue={num}
                      onBlur={(e) => setAmount(n, e.target.value)}
                      className="w-16 rounded-md border border-line bg-card px-1 py-0.5 text-center text-xs tabular-nums"
                    />
                  ) : null}
                  <span className="text-muted"> · {editing && num != null ? i.amount.replace(/^\d+(?:\.\d+)?\s*/, "") : i.amount}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2 tabular-nums text-muted">
                  {Math.round(i.kcal)} kcal
                  {editing && recipe.ingredients.length > 1 && (
                    <button onClick={() => editIngredient(n, null)} aria-label={`Remove ${i.name}`} className="px-1 text-danger">
                      ✕
                    </button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
        <button className="mt-1 text-xs text-accent" onClick={() => setEditing(!editing)}>
          {editing ? "Done editing" : "Cooked it differently? Edit amounts"}
        </button>
        {recipe.note && <p className="mt-1 text-xs text-muted">{recipe.note}</p>}
      </details>

      {photo && (
        <div className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`data:image/jpeg;base64,${photo}`} alt="Your portion" className="max-h-48 w-full rounded-xl object-cover" />
          {busy === "photo" && <div className="absolute inset-0 grid place-items-center rounded-xl bg-bg/60 text-sm font-medium">Working out your portion…</div>}
        </div>
      )}
      <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => pickPhoto(e.target.files?.[0])} />
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && note.trim() && !busy) judge(photo); }}
        enterKeyHint="done"
        placeholder="How much? e.g. one bowl, half the recipe"
        className="w-full rounded-xl border border-line bg-card-2 px-3 py-2 text-base outline-none placeholder:text-muted focus:border-accent"
      />
      <div className="flex gap-2">
        <Button variant="secondary" className="flex-1" onClick={() => fileRef.current?.click()} disabled={busy !== null}>
          {photo ? "Retake photo" : "📷 Photo"}
        </Button>
        <Button variant={est ? "secondary" : "primary"} className="flex-1" onClick={() => judge(photo)} disabled={busy !== null || (!note.trim() && !photo)}>
          {busy === "photo" ? "Working out…" : est ? "Redo" : "Work it out"}
        </Button>
      </div>

      <div className="rounded-xl border border-line p-3">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-muted">Serves eaten</span>
          <div className="flex items-center gap-2">
            <button onClick={() => step(-0.25)} aria-label="Less" className="h-9 w-9 rounded-full bg-card-2 text-lg active:opacity-70">
              −
            </button>
            <span className="w-12 text-center text-lg font-semibold tabular-nums">{fmt(eaten)}</span>
            <button onClick={() => step(0.25)} aria-label="More" className="h-9 w-9 rounded-full bg-card-2 text-lg active:opacity-70">
              +
            </button>
          </div>
        </div>
        <p className="mt-2 text-sm tabular-nums">
          <span className="font-semibold">{meal.kcal} kcal</span> · <span className="text-accent">{Math.round(meal.protein)} g protein</span>
          <span className="text-muted">
            {" "}
            · {Math.round(meal.carbs)} g carbs · {Math.round(meal.fat)} g fat
          </span>
        </p>
        {est && (
          <p className="mt-1 text-xs text-muted">
            {photo ? "From the photo" : "From your words"}: {est.portion}. Confidence {est.confidence}.{est.note ? ` ${est.note}` : ""}
          </p>
        )}
        {(est?.sides ?? []).length > 0 && (
          <div className="mt-2 space-y-1 border-t border-line pt-2">
            <p className="text-xs text-muted">Also on the plate (not part of the recipe):</p>
            {est!.sides!.map((x, i) => (
              <label key={i} className="flex items-center justify-between gap-3 text-sm">
                <span className="flex items-center gap-2">
                  <input type="checkbox" className="h-4 w-4" checked={!!sidesOn[i]} onChange={() => setSidesOn(sidesOn.map((v, j) => (j === i ? !v : v)))} />
                  {x.name} <span className="text-muted">· {x.portion}</span>
                </span>
                <span className="shrink-0 tabular-nums text-muted">{x.kcal} kcal</span>
              </label>
            ))}
          </div>
        )}
        {!est && <p className="mt-1 text-xs text-muted">Say how much or take a photo and Claude sets this, or use − and + yourself.</p>}
      </div>

      <div className="flex gap-2">
        <Button variant="secondary" className="flex-1" onClick={onBack} disabled={busy !== null}>
          Back
        </Button>
        <Button className="flex-1" onClick={save} disabled={busy !== null}>
          {busy === "save" ? "Saving…" : "Save meal"}
        </Button>
      </div>
      {error && <p className="rounded-lg bg-danger/10 p-2 text-sm text-danger">{error}</p>}
    </div>
  );
}
