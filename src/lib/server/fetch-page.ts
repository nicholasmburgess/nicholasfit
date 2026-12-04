import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const MAX_BYTES = 3_000_000;
const TIMEOUT_MS = 12_000;

export class PageError extends Error {
  status: number;
  constructor(message: string, status = 422) {
    super(message);
    this.status = status;
  }
}

/** True for loopback, private, link-local and other addresses a public web page never lives on. */
function isPrivate(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v.startsWith("::ffff:")) return isPrivate(v.slice(7));
    return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe8") || v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb");
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

async function checkUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new PageError("That doesn't look like a web link.", 400);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new PageError("Only http and https links work.", 400);
  if (url.username || url.password) throw new PageError("That link isn't supported.", 400);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (addrs.length === 0) throw new PageError("Couldn't find that website. Check the link.");
  if (addrs.some((a) => isPrivate(a.address))) throw new PageError("That link isn't supported.", 400);
  return url;
}

/** Fetches a public web page as text, following up to 4 redirects and refusing private addresses. */
export async function fetchPage(raw: string): Promise<{ url: string; html: string }> {
  let url = await checkUrl(raw);
  for (let hop = 0; hop < 5; hop++) {
    let res: Response;
    try {
      res = await fetch(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          // Many recipe sites turn away requests that don't look like a browser.
          "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "en-AU,en;q=0.9",
        },
      });
    } catch {
      throw new PageError("Couldn't reach that website. Try again, or paste the ingredients instead.", 502);
    }
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers.get("location");
      if (!next) break;
      url = await checkUrl(new URL(next, url).toString());
      continue;
    }
    if (res.status === 401 || res.status === 403 || res.status === 429) {
      throw new PageError("That website blocked the app from reading it. Paste the ingredients instead.", 502);
    }
    if (!res.ok) throw new PageError(`That page didn't load (error ${res.status}). Check the link.`, 502);
    const type = res.headers.get("content-type") ?? "";
    if (type && !/html|xml|text/i.test(type)) throw new PageError("That link isn't a web page.");
    return { url: url.toString(), html: await readCapped(res) };
  }
  throw new PageError("That link redirects too many times.");
}

async function readCapped(res: Response): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
  }
  reader.cancel().catch(() => {});
  return new TextDecoder().decode(Buffer.concat(chunks));
}
