import { compare, type Finding, type Product, type Seen } from "./compare.ts";
import { type Look, RULES, remember, steady } from "./count.ts";

/**
 * One sale, from the first product to the payment. Pure functions: no camera, no AI, no clock.
 * Every number from the camera is checked with fresh pictures before anyone gets a warning.
 */

/** What is said to the cashier. */
export type Notice =
  | Finding
  /** The total is right, but one product looks like another. Nobody is blamed, because the AI can mix them up. */
  | { type: "mixed"; entered: string[]; seen: string[] }
  /** Products left the counter before the payment, so nobody can compare them any more. */
  | { type: "gone"; was: number; now: number }
  | { type: "no_camera" };

export type Phase =
  | { name: "entering" }
  /** After "Pay": waiting for a fresh picture. */
  | { name: "checking"; since: number }
  | { name: "warning"; at: "entering" | "pay"; level: "red" | "amber"; notices: Notice[] }
  /** matched is false when the cashier said "The register is right". */
  | { name: "paid"; matched: boolean };

export interface Sale {
  id: number;
  cart: Record<string, number>;
  /** null before the first steady total. */
  total: Seen | null;
  seen: Record<string, Seen>;
  /** The last pictures. */
  recent: Look[];
  /** The newest question to the camera. It is a time, so a later question always has a higher number. */
  check: number;
  /** The warning that waits for a fresh picture while the cashier is entering. */
  suspect: string | null;
  phase: Phase;
  /** Warnings that the cashier has already answered with "The register is right". */
  kept: string[];
  /** For the numbers: the first warning, the last answer to a warning, and the money it saved. */
  caught: "not_entered" | "over" | "unsure" | null;
  answer: "fixed" | "again" | "kept" | null;
  moneySaved: number;
}

export type Event = { now: number } & (
  | { type: "look"; look: Look }
  /** Time passes. */
  | { type: "tick"; camera: boolean }
  | { type: "set"; id: string; qty: number }
  | { type: "pay"; camera: boolean }
  | { type: "fix"; notice: Extract<Notice, { type: "over" | "not_entered" }> }
  | { type: "again" }
  | { type: "keep" }
  | { type: "new" }
);

export const newSale = (now: number): Sale => ({
  id: now,
  cart: {},
  total: null,
  seen: {},
  recent: [],
  check: now,
  suspect: null,
  phase: { name: "entering" },
  kept: [],
  caught: null,
  answer: null,
  moneySaved: 0,
});

const ENTERING: Phase = { name: "entering" };
export const inCart = (sale: Sale) => Object.values(sale.cart).reduce((sum, qty) => sum + qty, 0);
const keyOf = (notices: Notice[]) => JSON.stringify(notices);

/** A new question to the camera. Its numbers must always grow, even when the clock doesn't. */
const ask = (sale: Sale, now: number): Sale => ({ ...sale, check: Math.max(now, sale.check + 1) });

const setQty = (sale: Sale, id: string, qty: number): Sale => {
  const { [id]: _, ...cart } = sale.cart;
  return { ...sale, cart: qty > 0 ? { ...cart, [id]: Math.min(qty, 99) } : cart };
};

export function step(sale: Sale, event: Event, products: Product[]): Sale {
  const { now } = event;
  switch (event.type) {
    case "new":
      return newSale(Math.max(now, sale.check + 1));

    case "look": {
      // A picture from before this sale shows the products of the last customer.
      if (event.look.check < sale.id) return sale;
      const next = addLook(sale, event.look);
      if (sale.phase.name === "paid") return next.total?.now === 0 ? newSale(Math.max(now, sale.check + 1)) : next;
      if (sale.phase.name === "checking") return settle(next, products, now, true);
      return watchEntering(next, products, now);
    }

    case "tick":
      return sale.phase.name === "checking" ? settle(sale, products, now, event.camera) : sale;

    case "set": {
      if (sale.phase.name === "paid") return sale;
      return watchEntering({ ...setQty(sale, event.id, event.qty), phase: ENTERING }, products, now);
    }

    case "pay":
      if (sale.phase.name !== "entering" || !inCart(sale)) return sale;
      return check(sale, now, event.camera);

    case "fix": {
      if (sale.phase.name !== "warning") return sale;
      const { notice } = event;
      const qty = notice.type === "over" ? notice.onCounter : (sale.cart[notice.id] ?? 0) + notice.n;
      const money = notice.type === "not_entered" ? notice.money : 0;
      const fixed: Sale = { ...setQty(sale, notice.id, qty), answer: "fixed", moneySaved: sale.moneySaved + money };
      return sale.phase.at === "pay" && inCart(fixed) ? check(fixed, now, true) : watchEntering({ ...fixed, phase: ENTERING }, products, now);
    }

    case "again": {
      if (sale.phase.name !== "warning") return sale;
      const again: Sale = { ...sale, answer: "again", suspect: null };
      return sale.phase.at === "pay" ? check(again, now, true) : watchEntering({ ...again, phase: ENTERING }, products, now);
    }

    case "keep": {
      if (sale.phase.name !== "warning") return sale;
      const kept: Sale = { ...sale, answer: "kept", kept: [...sale.kept, keyOf(sale.phase.notices)] };
      return { ...kept, phase: sale.phase.at === "pay" ? { name: "paid", matched: false } : ENTERING };
    }
  }
}

function check(sale: Sale, now: number, camera: boolean): Sale {
  if (!camera) return warn(sale, "pay", "amber", [{ type: "no_camera" }]);
  return { ...ask(sale, now), suspect: null, phase: { name: "checking", since: now } };
}

function addLook(sale: Sale, look: Look): Sale {
  const recent = remember(sale.recent, look);
  const update = (before: Seen | null | undefined, n: number | null) => (n === null ? (before ?? null) : { now: n, max: Math.max(n, before?.max ?? 0) });

  const total = update(sale.total, steady(recent, (l) => l.total));
  // Nothing was entered and the counter is empty again: what lay there before doesn't belong to the next customer.
  if (total?.now === 0 && !inCart(sale)) return { ...sale, recent, total: { now: 0, max: 0 }, seen: {} };

  const seen = { ...sale.seen };
  for (const id of Object.keys(look.products)) {
    const next = update(seen[id], steady(recent, (l) => l.products[id]));
    if (next) seen[id] = next;
  }
  return { ...sale, recent, total, seen };
}

/** At least one picture was taken after the newest question, and it agrees with the pictures before it. */
const isFresh = (sale: Sale) => sale.recent.length >= RULES.times && sale.recent.at(-1)!.check >= sale.check;

/**
 * The total is much more reliable than the name of a product. So when the entered products alone make up the total,
 * there is no place for another one, and the AI only imagined it.
 */
function withoutImagined(sale: Sale, look: "now" | "max", seen: Record<string, Seen>, total: Seen): Record<string, Seen> {
  const entered = Object.entries(seen).filter(([id]) => sale.cart[id]);
  return entered.reduce((sum, [, counted]) => sum + counted[look], 0) === total[look] ? Object.fromEntries(entered) : seen;
}

/** While entering there is only one possible warning: a product was entered more times than it was ever seen. */
function watchEntering(sale: Sale, products: Product[], now: number): Sale {
  const { phase, total } = sale;
  if (!total || phase.name === "paid" || phase.name === "checking") return sale;
  if (phase.name === "warning" && phase.at === "pay") return sale;

  const seen = withoutImagined(sale, "max", sale.seen, total);
  const over = compare({ products, cart: sale.cart, seen, total, atPay: false }).filter((finding) => finding.type === "over");
  const key = keyOf(over);
  if (!over.length || sale.kept.includes(key)) return { ...sale, suspect: null, phase: ENTERING };
  if (phase.name === "warning" && keyOf(phase.notices) === key) return sale;

  // Maybe the product was put down a moment ago. Only a fresh picture can tell.
  if (sale.suspect !== key) return { ...ask(sale, now), suspect: key, phase: ENTERING };
  const isProven = isFresh(sale) && steady(sale.recent, (l) => l.total) !== null && over.every(({ id }) => steady(sale.recent, (l) => l.products[id]) !== null);
  return isProven ? warn(sale, "entering", "red", over) : sale;
}

/** The number for "On the counter". null when none of the last pictures agrees with it any more, so an old number never stays. */
export const shownTotal = ({ total, recent }: Sale): number | null => (total && recent.some((look) => look.total.n === total.now) ? total.now : null);

/** The AI sees products, but its answers don't fit together. Only for the small text next to the numbers. */
export function isUnclear(sale: Sale, products: Product[]): boolean {
  if (!sale.total) return false;
  if (shownTotal(sale) === null) return true;
  const seen = withoutImagined(sale, "max", sale.seen, sale.total);
  return compare({ products, cart: sale.cart, seen, total: sale.total, atPay: false }).some((finding) => finding.type === "unsure");
}

/** After "Pay": decides as soon as the pictures are good enough, and at the latest when the time is over. */
function settle(sale: Sale, products: Product[], now: number, camera: boolean): Sale {
  if (sale.phase.name !== "checking") return sale;
  if (!camera) return warn(sale, "pay", "amber", [{ type: "no_camera" }]);

  const isLate = now - sale.phase.since >= RULES.payMs;
  const verdict = judge(sale, products, isLate);
  if (!verdict) return isLate ? warn(sale, "pay", "amber", [{ type: "unsure" }]) : sale;
  if (!verdict.notices.length) return { ...sale, phase: { name: "paid", matched: true } };
  if (sale.kept.includes(keyOf(verdict.notices))) return { ...sale, phase: { name: "paid", matched: false } };
  return warn(sale, "pay", verdict.level, verdict.notices);
}

/** null means: the pictures don't say enough yet. No notices means: everything matches. */
function judge(sale: Sale, products: Product[], isLate: boolean): { level: "red" | "amber"; notices: Notice[] } | null {
  if (!isFresh(sale) || !sale.total) return null;
  const total = steady(sale.recent, (look) => look.total);
  if (total === null) return null;
  if (total < sale.total.max) return { level: "amber", notices: [{ type: "gone", was: sale.total.max, now: total }] };

  // The entered products must be steady. Another one may flicker, as long as the rest makes up the total without it.
  const seen: Record<string, Seen> = {};
  let flickers = false;
  for (const { id } of products) {
    const n = steady(sale.recent, (look) => look.products[id]);
    if (n === null && sale.cart[id]) return null;
    if (n === null) flickers = true;
    else seen[id] = { now: n, max: n };
  }
  const clean = withoutImagined(sale, "now", seen, { now: total, max: total });
  const findings = compare({ products, cart: sale.cart, seen: clean, total: { now: total, max: total }, atPay: true });

  const isOpen = findings.some((finding) => finding.type === "unsure" || finding.type === "unknown");
  if (isOpen && flickers) return isLate ? { level: "amber", notices: [{ type: "unsure" }] } : null;

  const over = findings.filter((finding) => finding.type === "over");
  const missing = findings.filter((finding) => finding.type === "not_entered");
  if (over.length && missing.length && inCart(sale) === total) {
    return { level: "amber", notices: [{ type: "mixed", entered: over.map(({ id }) => id), seen: missing.map(({ id }) => id) }] };
  }
  return { level: over.length || missing.length ? "red" : "amber", notices: findings };
}

function warn(sale: Sale, at: "entering" | "pay", level: "red" | "amber", notices: Notice[]): Sale {
  const first = notices[0]!.type;
  const caught = level === "red" && (first === "over" || first === "not_entered") ? first : "unsure";
  // A red warning says more than an earlier amber one.
  return { ...sale, suspect: null, caught: sale.caught === null || sale.caught === "unsure" ? caught : sale.caught, phase: { name: "warning", at, level, notices } };
}
