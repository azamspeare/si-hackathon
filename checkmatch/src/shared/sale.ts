import { compare, type Finding, type Product, type Seen } from "./compare.ts";
import { isFresh, isSure, type Look, RULES, remember, steady } from "./count.ts";

/**
 * One sale: the camera counts first, then the cashier enters the products, and "Pay" compares both.
 * Nothing is said about the register before "Pay". Pure functions: no camera, no AI, no clock.
 */

/** What is said to the cashier. */
export type Notice =
  | Finding
  /** The total is right, but one product looks like another. Nobody is blamed, because the AI can mix them up. */
  | { type: "mixed"; entered: string[]; seen: string[] }
  /** Products left the counter before the payment, so nobody can compare them any more. */
  | { type: "gone"; was: number; now: number }
  /** The total is clear, but not which products they are. Maybe they aren't in the list. */
  | { type: "not_recognised" }
  /** No picture came back after "Pay". */
  | { type: "no_answer" }
  | { type: "no_camera" };

export type Phase =
  | { name: "entering" }
  /** After "Pay": waiting for a fresh picture. */
  | { name: "checking"; since: number }
  | { name: "warning"; level: "red" | "amber"; notices: Notice[] }
  /** matched is false when the cashier said "The register is right". */
  | { name: "paid"; matched: boolean };

export interface Sale {
  id: number;
  cart: Record<string, number>;
  /** null before the first steady total. */
  total: Seen | null;
  /** The last pictures. */
  recent: Look[];
  /** The newest question to the camera. It is a time, so a later question always has a higher number. */
  check: number;
  phase: Phase;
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

/** The last pictures can come from the sale before. Together with one new picture that agrees, they count for this one. */
export const newSale = (now: number, recent: Look[] = []): Sale => ({
  id: now,
  cart: {},
  total: null,
  recent,
  check: now,
  phase: { name: "entering" },
  caught: null,
  answer: null,
  moneySaved: 0,
});

export const inCart = (sale: Sale) => Object.values(sale.cart).reduce((sum, qty) => sum + qty, 0);

/** The number of a new question to the camera. It must always grow, even when the clock doesn't. */
const nextCheck = (sale: Sale, now: number) => Math.max(now, sale.check + 1);

const setQty = (sale: Sale, id: string, qty: number): Sale => {
  const { [id]: _, ...cart } = sale.cart;
  return { ...sale, cart: qty > 0 ? { ...cart, [id]: Math.min(qty, 99) } : cart };
};

export function step(sale: Sale, event: Event, products: Product[]): Sale {
  const { now } = event;
  switch (event.type) {
    case "new":
      return newSale(nextCheck(sale, now), sale.recent);

    case "look": {
      // A picture from before this sale shows the products of the last customer.
      if (event.look.check < sale.id) return sale;
      const next = addLook(sale, event.look);
      if (sale.phase.name === "paid") return next.total?.now === 0 ? newSale(nextCheck(sale, now), next.recent) : next;
      return settle(next, products, now, true);
    }

    case "tick":
      return settle(sale, products, now, event.camera);

    case "set":
      return sale.phase.name === "paid" ? sale : { ...setQty(sale, event.id, event.qty), phase: { name: "entering" } };

    case "pay":
      if (sale.phase.name !== "entering" || !inCart(sale)) return sale;
      return check(sale, now, event.camera);

    case "fix": {
      if (sale.phase.name !== "warning") return sale;
      const { notice } = event;
      const qty = notice.type === "over" ? notice.onCounter : (sale.cart[notice.id] ?? 0) + notice.n;
      const money = notice.type === "not_entered" ? notice.money : 0;
      const fixed: Sale = { ...setQty(sale, notice.id, qty), answer: "fixed", moneySaved: sale.moneySaved + money };
      return inCart(fixed) ? check(fixed, now, true) : { ...fixed, phase: { name: "entering" } };
    }

    case "again":
      return sale.phase.name === "warning" ? check({ ...sale, answer: "again" }, now, true) : sale;

    case "keep":
      return sale.phase.name === "warning" ? { ...sale, answer: "kept", phase: { name: "paid", matched: false } } : sale;
  }
}

function check(sale: Sale, now: number, camera: boolean): Sale {
  if (!camera) return warn(sale, "amber", [{ type: "no_camera" }]);
  return { ...sale, check: nextCheck(sale, now), phase: { name: "checking", since: now } };
}

function addLook(sale: Sale, look: Look): Sale {
  const recent = remember(sale.recent, look);
  const now = steady(recent, ({ total }) => total);
  if (now === null || !isFresh(recent, sale.id)) return { ...sale, recent };
  // Nothing was entered and the counter is empty again: what lay there before doesn't belong to the next customer.
  const isLeft = now === 0 && !inCart(sale);
  return { ...sale, recent, total: { now, max: isLeft ? 0 : Math.max(now, sale.total?.max ?? 0) } };
}

/**
 * The total is much more reliable than the name of a product. So when the entered products alone make up the total,
 * there is no place for another one, and the AI only imagined it.
 */
function withoutImagined(cart: Sale["cart"], seen: Record<string, Seen>, total: number): Record<string, Seen> {
  const entered = Object.entries(seen).filter(([id]) => cart[id]);
  return entered.reduce((sum, [, { now }]) => sum + now, 0) === total ? Object.fromEntries(entered) : seen;
}

/** The number for "On the counter". null when none of the last pictures agrees with it any more, so an old number never stays. */
export const shownTotal = ({ total, recent }: Sale): number | null => (total && recent.some((look) => look.total.n === total.now) ? total.now : null);

/** There is no number because a picture wasn't clear, and not because products are still being put down. */
export const isUnclear = (sale: Sale): boolean => shownTotal(sale) === null && sale.recent.some(({ total }) => !isSure(total));

/** After "Pay": decides as soon as the pictures are good enough, and at the latest when the time is over. */
function settle(sale: Sale, products: Product[], now: number, camera: boolean): Sale {
  if (sale.phase.name !== "checking") return sale;
  if (!camera) return warn(sale, "amber", [{ type: "no_camera" }]);

  const isLate = now - sale.phase.since >= RULES.payMs;
  const verdict = judge(sale, products, isLate);
  if (!verdict) return isLate ? warn(sale, "amber", [whyNot(sale)]) : sale;
  if (!verdict.notices.length) return { ...sale, phase: { name: "paid", matched: true } };
  return warn(sale, verdict.level, verdict.notices);
}

/** Why there is no result. The cashier must know if it's the AI, the picture or the product list. */
function whyNot({ recent, check }: Sale): Notice {
  if (!isFresh(recent, check)) return { type: "no_answer" };
  return { type: steady(recent, ({ total }) => total) === null ? "unsure" : "not_recognised" };
}

/** null means: the pictures don't say enough yet. No notices means: everything matches. */
function judge(sale: Sale, products: Product[], isLate: boolean): { level: "red" | "amber"; notices: Notice[] } | null {
  if (!isFresh(sale.recent, sale.check) || !sale.total) return null;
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
  const clean = withoutImagined(sale.cart, seen, total);
  const findings = compare({ products, cart: sale.cart, seen: clean, total: { now: total, max: total }, atPay: true });

  const isOpen = findings.some((finding) => finding.type === "unsure" || finding.type === "unknown");
  if (isOpen && flickers && !isLate) return null;
  if (findings.some((finding) => finding.type === "unsure") || (isOpen && flickers)) return { level: "amber", notices: [{ type: "not_recognised" }] };

  const over = findings.filter((finding) => finding.type === "over");
  const missing = findings.filter((finding) => finding.type === "not_entered");
  if (over.length && missing.length && inCart(sale) === total) {
    return { level: "amber", notices: [{ type: "mixed", entered: over.map(({ id }) => id), seen: missing.map(({ id }) => id) }] };
  }
  return { level: over.length || missing.length ? "red" : "amber", notices: findings };
}

function warn(sale: Sale, level: "red" | "amber", notices: Notice[]): Sale {
  const first = notices[0]!.type;
  const caught = level === "red" && (first === "over" || first === "not_entered") ? first : "unsure";
  // A red warning says more than an earlier amber one.
  return { ...sale, caught: sale.caught === null || sale.caught === "unsure" ? caught : sale.caught, phase: { name: "warning", level, notices } };
}
