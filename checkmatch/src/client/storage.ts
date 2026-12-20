import type { ProductInfo } from "../shared/api.ts";
import type { Product } from "../shared/compare.ts";
import { ROOM_CODE } from "../shared/api.ts";
import { type Lang, texts } from "./texts.ts";

/** A product in the register. The photo is a small picture for the button, and stays in this browser. */
export type ShopProduct = Product & ProductInfo & { photo?: string };

export const MAX_PRODUCTS = 8;

/** Small things we keep in this browser. Private mode can refuse to save, and the app must still work. */
function read<T>(key: string, storage = localStorage): T | null {
  try {
    return JSON.parse(storage.getItem(`checkmatch.${key}`) ?? "null") as T | null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown, storage = localStorage) {
  try {
    storage.setItem(`checkmatch.${key}`, JSON.stringify(value));
  } catch {
    // Not saved. Everything still works until the page is closed.
  }
}

export function loadLang(): Lang {
  const lang = read<string>("lang") ?? navigator.language.slice(0, 2);
  return lang in texts ? (lang as Lang) : "uz";
}
export const saveLang = (lang: Lang) => write("lang", lang);

const SAMPLE_PRICES = [12_000, 5_000, 15_000, 22_000, 14_000, 18_000, 6_000];

/** Until somebody changes the products, the samples follow the language. */
export function loadProducts(lang: Lang): ShopProduct[] {
  const saved = read<ShopProduct[]>("products");
  if (Array.isArray(saved) && saved.length) return saved;
  return texts[lang].samples.map(([name, looks], i) => ({ id: `sample${i}`, name, looks, price: SAMPLE_PRICES[i]! }));
}
export const saveProducts = (products: ShopProduct[]) => write("products", products);

/** Without 0, O, 1 and I, so a person can read it. The same room stays until the page is closed. */
export function roomCode(): string {
  const saved = read<string>("room", sessionStorage);
  if (saved && ROOM_CODE.test(saved)) return saved;
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const code = Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => letters[n % letters.length]).join("");
  write("room", code, sessionStorage);
  return code;
}

export const loadPlace = () => read<string>("place") ?? "";
export const savePlace = (place: string) => write("place", place);

/** Opening the site once with ?team=1 marks this browser as ours. Its sales don't count. */
if (new URLSearchParams(location.search).get("team") === "1") write("team", true);
export const team = read<boolean>("team") === true;
