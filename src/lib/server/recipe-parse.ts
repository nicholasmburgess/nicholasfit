/** Pulls a schema.org Recipe (or, failing that, readable text) out of a web page. No network, no AI. */

export type ParsedRecipe = {
  title: string;
  servings: number | null;
  ingredients: string[];
  /** The site's own per-serving nutrition, when it publishes one. Used only as a cross-check. */
  siteNutrition: string | null;
  image: string | null;
};

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", frac12: "½", frac14: "¼", frac34: "¾", deg: "°", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", hellip: "…" };

export function decode(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z0-9]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function str(v: unknown): string {
  if (typeof v === "string") return decode(v);
  if (typeof v === "number") return String(v);
  if (Array.isArray(v)) return str(v[0]);
  if (v && typeof v === "object" && "text" in v) return str((v as { text: unknown }).text);
  return "";
}

function isType(node: Record<string, unknown>, type: string): boolean {
  const t = node["@type"];
  return Array.isArray(t) ? t.includes(type) : t === type;
}

/** Depth-first search through JSON-LD (handles @graph, arrays and nesting such as mainEntity). */
function findRecipe(node: unknown, depth = 0): Record<string, unknown> | null {
  if (!node || typeof node !== "object" || depth > 6) return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const r = findRecipe(n, depth + 1);
      if (r) return r;
    }
    return null;
  }
  const obj = node as Record<string, unknown>;
  if (isType(obj, "Recipe")) return obj;
  for (const v of Object.values(obj)) {
    const r = findRecipe(v, depth + 1);
    if (r) return r;
  }
  return null;
}

/** "Serves 4", ["4", "4 servings"], 6, "Makes 12 muffins" -> a number of servings. */
export function parseServings(v: unknown): number | null {
  const values = Array.isArray(v) ? v : [v];
  for (const x of values) {
    if (typeof x === "number" && x > 0) return x;
    const m = typeof x === "string" ? x.match(/(\d+(?:\.\d+)?)/) : null;
    if (m && Number(m[1]) > 0 && Number(m[1]) < 200) return Number(m[1]);
  }
  return null;
}

function nutritionText(n: unknown): string | null {
  if (!n || typeof n !== "object") return null;
  const o = n as Record<string, unknown>;
  const parts = (
    [
      ["calories", "energy"],
      ["proteinContent", "protein"],
      ["carbohydrateContent", "carbs"],
      ["fatContent", "fat"],
      ["servingSize", "serving size"],
    ] as const
  )
    .map(([k, label]) => (o[k] ? `${label} ${str(o[k])}` : ""))
    .filter(Boolean);
  return parts.length ? parts.join(", ") : null;
}

export function parseRecipe(html: string): ParsedRecipe | null {
  const blocks = html.matchAll(/<script[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi);
  for (const [, body] of blocks) {
    let json: unknown;
    try {
      json = JSON.parse(body.trim());
    } catch {
      // Some sites put raw newlines inside strings; try once more without them.
      try {
        json = JSON.parse(body.replace(/[\r\n\t]+/g, " "));
      } catch {
        continue;
      }
    }
    const r = findRecipe(json);
    if (!r) continue;
    const raw = r.recipeIngredient ?? r.ingredients;
    const ingredients = (Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/\n/) : []).map(str).filter(Boolean).slice(0, 80);
    if (ingredients.length === 0) continue;
    const img = r.image;
    const image = typeof img === "string" ? img : Array.isArray(img) ? str(typeof img[0] === "object" ? (img[0] as { url?: unknown }).url : img[0]) : img && typeof img === "object" ? str((img as { url?: unknown }).url) : "";
    return {
      title: str(r.name) || "Recipe",
      servings: parseServings(r.recipeYield),
      ingredients,
      siteNutrition: nutritionText(r.nutrition),
      image: /^https:\/\//.test(image) ? image : null,
    };
  }
  return null;
}

/** Readable text of a page for Claude when there's no structured recipe: title plus body without scripts or navigation. */
export function pageText(html: string, max = 24_000): { title: string; text: string } {
  const title = decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  const body = html
    .replace(/<(script|style|noscript|svg|nav|header|footer|form|iframe)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|li|h\d|tr|br)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n");
  const text = body
    .split("\n")
    .map(decode)
    .filter((l) => l.length > 1)
    .join("\n")
    .slice(0, max);
  return { title, text };
}
