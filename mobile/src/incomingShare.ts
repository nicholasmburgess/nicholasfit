import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { clearSharedPayloads, getSharedPayloads } from "expo-sharing";

/** What the iPhone Share button handed to the app: recipe screenshots (base64 JPEG) and/or a recipe link. */
export type IncomingShare = { images: string[]; url: string | null };

/** Matches the website's MAX_SCREENSHOTS and the share extension's limit in app.json. */
const MAX_IMAGES = 4;
/** Long side in px: big enough for small recipe text, small enough to pass to the website quickly. */
const MAX_SIDE = 1600;

async function shrink(uri: string): Promise<string | null> {
  try {
    const original = await ImageManipulator.manipulate(uri).renderAsync();
    const scale = Math.min(1, MAX_SIDE / Math.max(original.width, original.height));
    const ctx = ImageManipulator.manipulate(uri);
    if (scale < 1) ctx.resize({ width: Math.round(original.width * scale), height: Math.round(original.height * scale) });
    const out = await (await ctx.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.8, base64: true });
    return out.base64 ?? null;
  } catch {
    return null;
  }
}

/** Reads what was shared into the app, once: the shared files are deleted afterwards. */
export async function takeIncomingShare(): Promise<IncomingShare | null> {
  let payloads;
  try {
    payloads = getSharedPayloads();
  } catch {
    return null;
  }
  if (!payloads.length) return null;
  const imageUris = payloads.filter((p) => p.shareType === "image" && p.value).map((p) => p.value).slice(0, MAX_IMAGES);
  const url = payloads.find((p) => p.shareType === "url" && /^https?:\/\//i.test(p.value))?.value ?? null;
  const images = (await Promise.all(imageUris.map(shrink))).filter((s): s is string => !!s);
  try {
    clearSharedPayloads();
  } catch {}
  return { images, url };
}
