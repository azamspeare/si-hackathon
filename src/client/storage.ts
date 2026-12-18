import type { Item } from "../shared/decide.ts";
import { type Lang, texts } from "./texts.ts";

/** Small things we keep in this browser. Private mode can refuse to save, and the app must still work. */
function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(`joyida.${key}`) ?? "null") as T | null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(`joyida.${key}`, JSON.stringify(value));
  } catch {
    // Not saved. Everything still works until the page is closed.
  }
}

export function loadLang(): Lang {
  const lang = read<string>("lang") ?? navigator.language.slice(0, 2);
  return lang in texts ? (lang as Lang) : "uz";
}
export const saveLang = (lang: Lang) => write("lang", lang);

/** The last order, or null before the first one. */
export function loadItems(): Item[] | null {
  const items = read<Item[]>("items");
  return Array.isArray(items) && items.length ? items : null;
}
export const saveItems = (items: Item[]) => write("items", items);

export const knowsPrivacy = () => read<boolean>("privacy") === true;
export const acceptPrivacy = () => write("privacy", true);

/** A random ID of this browser. Opening the site once with ?team=1 marks it as ours. */
export const visitor = read<string>("visitor") ?? crypto.randomUUID();
write("visitor", visitor);
if (new URLSearchParams(location.search).get("team") === "1") write("team", true);
export const team = read<boolean>("team") === true;
