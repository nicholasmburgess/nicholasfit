import type Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { MODEL, claude, claudeError } from "@/lib/server/estimate";
import { PageError, fetchPage } from "@/lib/server/fetch-page";
import { pageText, parseRecipe } from "@/lib/server/recipe-parse";
import { MAX_SCREENSHOTS, type PortionEstimate, type Recipe } from "@/lib/recipe";

type Result<T> = { ok: true; data: T } | { ok: false; status: number; error: string };

const NUTRITION_SOURCES = `Use food composition values from the Australian Food Composition Database (FSANZ, formerly NUTTAB) or AUSNUT, and USDA FoodData Central where an Australian value is missing. Use raw weights for raw ingredients and cooked values only when the recipe lists the ingredient cooked. Count all of the cooking oil, butter and sauces listed, because these are the most commonly missed calories. Ingredients marked "to serve", "optional" or "for garnish" count only if they are normally eaten with the dish; leave out salt, water, and marinades or frying oil that are mostly discarded (count about a fifth of deep-frying oil).`;

const RecipeOut = z.object({
  isRecipe: z.boolean().describe("False if the page holds no recipe or food product with ingredients."),
  title: z.string(),
  servings: z.number().describe("Servings the recipe makes. Use the recipe's number; if it gives none, a sensible guess."),
  servingsFromRecipe: z.boolean(),
  ingredients: z.array(
    z.object({
      name: z.string().describe("Short name, e.g. 'Chicken thigh'"),
      amount: z.string().describe("Amount used in the whole recipe, in metric, e.g. '500 g' or '2 tbsp (40 ml)'"),
      kcal: z.number(),
      protein: z.number().describe("grams"),
      carbs: z.number().describe("grams"),
      fat: z.number().describe("grams"),
    }),
  ),
  servingSize: z.string().describe("What one serving looks like in grams and in everyday terms, e.g. 'about 380 g, a full pasta bowl'"),
  totalWeightG: z.number().describe("Estimated cooked weight of the whole batch, grams"),
  confidence: z.enum(["low", "medium", "high"]),
  note: z.string().describe("One short sentence: the main assumption or anything left out. Empty if nothing useful."),
});

const RECIPE_SYSTEM = `You work out the nutrition of recipes for a personal fitness app used in Australia. You get a recipe's ingredient list (as text, the text of a web page, or screenshots) and work out the energy, protein, carbohydrate and fat of every ingredient for the WHOLE recipe, so the app can later scale it to the portion eaten.

${NUTRITION_SOURCES}

Convert cups and spoons with Australian measures (1 cup 250 ml, 1 tbsp 20 ml, 1 tsp 5 ml). Where a quantity is vague ("1 onion", "a handful of spinach"), use a typical Australian supermarket size. If the site's own nutrition panel is given, compare it with your total; if they differ a lot, trust your ingredient sum and mention it in the note. Give whole numbers for kcal and grams to one decimal at most. If the text holds a packaged food product instead of a recipe, treat the whole pack as the recipe and its servings as the number of serves per pack.`;

/** Fetches a recipe link (or takes pasted ingredients, or screenshots of them) and works out nutrition for the whole batch. */
export async function analyseRecipe(input: { url?: string; text?: string; images?: string[] } | null): Promise<Result<Recipe>> {
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, status: 503, error: "AI estimates aren't set up yet (no ANTHROPIC_API_KEY in Vercel)." };
  const url = input?.url?.trim().slice(0, 2000) || null;
  const pasted = input?.text?.trim().slice(0, 12_000) || "";
  const images = (Array.isArray(input?.images) ? input.images : [])
    .filter((x): x is string => typeof x === "string")
    .map((x) => x.replace(/^data:image\/\w+;base64,/, ""))
    .filter(Boolean);
  if (!url && !pasted && !images.length) return { ok: false, status: 400, error: "Paste a recipe link or its ingredients" };
  if (images.length > MAX_SCREENSHOTS) return { ok: false, status: 400, error: `Up to ${MAX_SCREENSHOTS} screenshots at a time` };
  if (images.reduce((n, x) => n + x.length, 0) > 4_000_000) return { ok: false, status: 413, error: "Screenshots are too large" };

  let prompt: string;
  let finalUrl: string | null = null;
  if (url) {
    let html: string;
    try {
      const page = await fetchPage(url);
      finalUrl = page.url;
      html = page.html;
    } catch (e) {
      if (e instanceof PageError) return { ok: false, status: e.status, error: e.message };
      return { ok: false, status: 500, error: "Couldn't read that page." };
    }
    const r = parseRecipe(html);
    if (r) {
      prompt = [
        `Recipe: ${r.title}`,
        `Servings stated: ${r.servings ?? "not given"}`,
        r.siteNutrition ? `Site's nutrition per serving: ${r.siteNutrition}` : "",
        "Ingredients:",
        ...r.ingredients.map((i) => `- ${i}`),
      ]
        .filter(Boolean)
        .join("\n");
    } else {
      const { title, text } = pageText(html);
      if (text.length < 80) return { ok: false, status: 422, error: "That page has no readable recipe. It may need a login. Paste the ingredients instead." };
      prompt = `This web page had no structured recipe. Find the recipe or product in it.\nPage title: ${title}\n\n${text}`;
    }
  } else if (images.length) {
    prompt = [
      images.length > 1 ? `These ${images.length} screenshots show one recipe or ingredient list, in order.` : "This screenshot shows a recipe or ingredient list.",
      "Read every ingredient and its amount, and how many it serves if shown. Ignore anything on screen that is not the recipe (ads, comments, other recipes). If an amount is cut off or unreadable, use a typical amount and say so in the note.",
      pasted ? `The user adds: ${pasted.slice(0, 500)}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  } else {
    prompt = `Pasted recipe or ingredient list:\n${pasted}`;
  }
  const content: Anthropic.Beta.BetaContentBlockParam[] = [
    ...images.map((data) => ({ type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data } })),
    { type: "text", text: prompt },
  ];

  try {
    const res = await claude().beta.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: RECIPE_SYSTEM,
      output_config: { effort: "medium", format: betaZodOutputFormat(RecipeOut) },
      messages: [{ role: "user", content }],
    });
    const out = res.parsed_output;
    const where = images.length ? "in that screenshot. Try a clearer one, or paste the ingredients" : "on that page. Paste the ingredients instead";
    if (res.stop_reason === "refusal" || !out) return { ok: false, status: 422, error: images.length ? "Couldn't read that screenshot. Try a clearer one, or paste the ingredients." : "Couldn't read that recipe. Paste the ingredients instead." };
    if (!out.isRecipe || out.ingredients.length === 0) return { ok: false, status: 422, error: `Couldn't find a recipe ${where}.` };
    const sum = (k: "kcal" | "protein" | "carbs" | "fat") => Math.round(out.ingredients.reduce((s, i) => s + i[k], 0) * (k === "kcal" ? 1 : 10)) / (k === "kcal" ? 1 : 10);
    return {
      ok: true,
      data: {
        id: crypto.randomUUID(),
        url: finalUrl,
        title: out.title.slice(0, 120) || "Recipe",
        servings: out.servings > 0 ? out.servings : 1,
        servingsFromRecipe: out.servingsFromRecipe,
        ingredients: out.ingredients,
        total: { kcal: sum("kcal"), protein: sum("protein"), carbs: sum("carbs"), fat: sum("fat") },
        servingSize: out.servingSize,
        totalWeightG: Math.round(out.totalWeightG),
        confidence: out.confidence,
        note: out.note,
      },
    };
  } catch (e) {
    return claudeError(e);
  }
}

const PortionOut = z.object({
  servings: z.number().describe("How many of the recipe's servings were eaten, to one decimal (e.g. 0.8, 1.5)"),
  portion: z.string().describe("Short description of the portion, e.g. 'about 450 g, a heaped dinner plate'"),
  confidence: z.enum(["low", "medium", "high"]),
  note: z.string().describe("One short sentence on the main cue or assumption. Empty if nothing useful."),
  sides: z
    .array(
      z.object({
        name: z.string().describe("e.g. 'Steamed white rice'"),
        portion: z.string().describe("e.g. 'about 1 cup (180 g) cooked'"),
        kcal: z.number(),
        protein: z.number().describe("grams"),
        carbs: z.number().describe("grams"),
        fat: z.number().describe("grams"),
      }),
    )
    .describe("Food on the plate or in the bowl that is NOT part of the recipe (rice, bread, salad, a side), with your estimate. Empty if none or if there is no photo and the user mentions none."),
});

const PORTION_SYSTEM = `You estimate portion sizes for a personal fitness app. The user cooked or bought a known recipe and either photographed the portion they are about to eat, described it in words ("one bowl full", "half the recipe", "a third of the tray"), or both. You know the recipe, how many servings it makes, the cooked weight of the whole batch and what one serving looks like. Work out how many servings are on the plate or in the bowl.

Judge size from visual cues: plate or bowl diameter (Australian dinner plates are usually 26–28 cm, pasta bowls 20–23 cm), cutlery, hands, and the depth of food. Things on the plate that are not part of the recipe (rice, bread, salad, a side) are not counted in servings: list each in sides with an estimate from the same Australian food data, so the user can add them in one tap. If the user's words mention a side ("with rice"), list it too. Photo portion estimates tend to undercount, so when torn between two sizes, choose the larger. If the user gives words such as "half the pot" or "had seconds", trust them over the photo. For words alone, turn fractions of the recipe directly into servings (half of a 4-serve recipe is 2), and turn everyday measures ("a bowl", "a plate", "a cup") into grams with typical Australian sizes (a full pasta bowl holds about 350–400 g of a dense dish like pasta, curry or stew; a dinner plate about 450 g) and compare with the batch weight. If the photo shows no food, return 1 serving with low confidence and say so in the note.`;

/** Looks at a photo of a portion and says how many servings of the recipe it is. */
export async function estimatePortion(input: { recipe?: Recipe; image?: string; note?: string } | null): Promise<Result<PortionEstimate>> {
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, status: 503, error: "AI estimates aren't set up yet (no ANTHROPIC_API_KEY in Vercel)." };
  const r = input?.recipe;
  const image = input?.image?.replace(/^data:image\/\w+;base64,/, "");
  const note = (input?.note ?? "").slice(0, 500).trim();
  if (!r || !Array.isArray(r.ingredients) || !(r.servings > 0)) return { ok: false, status: 400, error: "Missing recipe" };
  if (!image && !note) return { ok: false, status: 400, error: "Describe your portion or add a photo" };
  if (image && image.length > 6_000_000) return { ok: false, status: 413, error: "Photo is too large" };

  const about = [
    `Recipe: ${String(r.title).slice(0, 120)}`,
    `Makes ${r.servings} servings; whole batch about ${r.totalWeightG} g cooked.`,
    `One serving: ${String(r.servingSize).slice(0, 200)}`,
    `Main ingredients: ${r.ingredients.slice(0, 25).map((i) => `${i.name} ${i.amount}`).join(", ").slice(0, 1500)}`,
    note ? `User says: ${note}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (image) content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: image } });
  content.push({ type: "text", text: image ? about : `${about}\nNo photo: work it out from the user's words alone.` });
  try {
    const res = await claude().beta.messages.parse({
      model: MODEL,
      max_tokens: 6000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: PORTION_SYSTEM,
      output_config: { effort: "low", format: betaZodOutputFormat(PortionOut) },
      messages: [{ role: "user", content }],
    });
    const out = res.parsed_output;
    if (res.stop_reason === "refusal" || !out) return { ok: false, status: 422, error: "Couldn't work that out. Set the serves yourself." };
    const sides = (out.sides ?? []).slice(0, 5).map((x) => ({ ...x, kcal: Math.round(x.kcal), protein: Math.round(x.protein), carbs: Math.round(x.carbs), fat: Math.round(x.fat) }));
    return { ok: true, data: { ...out, sides, servings: Math.min(20, Math.max(0.1, Math.round(out.servings * 10) / 10)) } };
  } catch (e) {
    return claudeError(e);
  }
}
