import { compare, type Finding, type Product, type Seen } from "./compare.ts";
import type { Counter } from "./count.ts";

/**
 * One sale: the phone counts and saves what lies on the counter, the cashier enters the products, and "Pay" compares both.
 * Nothing is said about the register before "Pay". Pure functions: no camera, no AI, no clock.
 */

/** What is said to the cashier. */
export type Notice =
  | Extract<Finding, { type: "over" | "not_entered" }>
  /** The total is right, but one product looks like another. Nobody is blamed, because the AI can mix them up. */
  | { type: "mixed"; entered: string[]; seen: string[] }
  /** The total is clear, but not which products they are. */
  | { type: "not_recognised" }
  /** "Pay" came before "Done" on the phone. */
  | { type: "not_counted" };

export type Phase =
  | { name: "entering" }
  | { name: "warning"; level: "red" | "amber"; notices: Notice[] }
  /** matched is false when the cashier said "The register is right". */
  | { name: "paid"; matched: boolean };

export interface Sale {
  cart: Record<string, number>;
  /** The number of the question to the phone. A higher one means: count again. */
  check: number;
  /** The phone's answer to it. null until somebody taps "Done". */
  counter: Counter | null;
  phase: Phase;
  /** For the numbers: the first warning, the last answer to a warning, and the money it saved. */
  caught: "not_entered" | "over" | "unsure" | null;
  answer: "fixed" | "again" | "kept" | null;
  moneySaved: number;
}

export type Event =
  /** From the phone. No counter means that somebody is counting again there. */
  | { type: "counted"; check: number; counter: Counter | null }
  | { type: "set"; id: string; qty: number }
  | { type: "pay" }
  | { type: "fix"; notice: Extract<Notice, { type: "over" | "not_entered" }> }
  /** Closes the warning. The register and the count stay, so "Pay" compares them again. */
  | { type: "back" }
  /** Asks the phone for a new count. */
  | { type: "again" }
  | { type: "keep" }
  | { type: "new" };

export const newSale = (check: number): Sale => ({ cart: {}, check, counter: null, phase: { name: "entering" }, caught: null, answer: null, moneySaved: 0 });

export const inCart = (sale: Sale) => Object.values(sale.cart).reduce((sum, qty) => sum + qty, 0);

const setQty = (sale: Sale, id: string, qty: number): Sale => {
  const { [id]: _, ...cart } = sale.cart;
  return { ...sale, cart: qty > 0 ? { ...cart, [id]: Math.min(qty, 99) } : cart };
};

export function step(sale: Sale, event: Event, products: Product[]): Sale {
  const { phase } = sale;
  switch (event.type) {
    case "counted": {
      const { check, counter } = event;
      // It answers an older question, or the phone only repeats it after a broken connection.
      if (check !== sale.check || counter?.at === sale.counter?.at) return sale;
      // After the payment it can only be the next customer.
      if (phase.name === "paid") return { ...newSale(check), counter };
      const next = { ...sale, counter };
      if (phase.name === "entering") return next;
      // "Pay" was already pressed, so a new count gets its result at once.
      return counter ? settle(next, products) : { ...next, phase: { name: "entering" } };
    }

    case "set": {
      if (phase.name === "paid") return sale;
      // Correcting the register by hand after a red warning is as good as the button for it.
      const answer = sale.answer ?? (sale.caught && sale.caught !== "unsure" ? "fixed" : null);
      return { ...setQty(sale, event.id, event.qty), answer, phase: { name: "entering" } };
    }

    case "pay":
      return phase.name === "entering" && inCart(sale) ? settle(sale, products) : sale;

    case "fix": {
      if (phase.name !== "warning") return sale;
      const { notice } = event;
      const qty = notice.type === "over" ? notice.onCounter : (sale.cart[notice.id] ?? 0) + notice.n;
      const money = notice.type === "not_entered" ? notice.money : 0;
      const fixed: Sale = { ...setQty(sale, notice.id, qty), answer: "fixed", moneySaved: sale.moneySaved + money };
      return inCart(fixed) ? settle(fixed, products) : { ...fixed, phase: { name: "entering" } };
    }

    case "back":
      return phase.name === "warning" ? { ...sale, phase: { name: "entering" } } : sale;

    case "again":
      return phase.name === "warning" ? { ...sale, check: sale.check + 1, counter: null, answer: "again", phase: { name: "entering" } } : sale;

    case "keep":
      return phase.name === "warning" ? { ...sale, answer: "kept", phase: { name: "paid", matched: false } } : sale;

    case "new":
      return newSale(sale.check + 1);
  }
}

/** Compares the register with the saved count. */
function settle(sale: Sale, products: Product[]): Sale {
  if (!sale.counter) return warn(sale, "amber", [{ type: "not_counted" }]);
  const { level, notices } = judge(sale, sale.counter, products);
  return notices.length ? warn(sale, level, notices) : { ...sale, phase: { name: "paid", matched: true } };
}

/** No notices means: everything matches. */
function judge(sale: Sale, { total, products: counted, others }: Counter, products: Product[]): { level: "red" | "amber"; notices: Notice[] } {
  const unclear: { level: "amber"; notices: Notice[] } = { level: "amber", notices: [{ type: "not_recognised" }] };

  // The AI must be sure about the entered products. It may doubt another one, as long as the rest makes up the total without it.
  const seen: Record<string, Seen> = {};
  for (const { id } of products) {
    const n = counted[id] ?? null;
    if (n !== null) seen[id] = { now: n, max: n };
    else if (sale.cart[id]) return unclear;
  }
  const findings = compare({ products, cart: sale.cart, seen: withoutImagined(sale.cart, seen, total), total: { now: total, max: total }, atPay: true });

  // Things from outside the list aren't in the total. So "unknown" can only be a product that the AI isn't sure about.
  const notices = findings.filter((finding) => finding.type === "over" || finding.type === "not_entered");
  if (notices.length < findings.length) return unclear;

  const over = notices.filter((notice) => notice.type === "over");
  const missing = notices.filter((notice) => notice.type === "not_entered");
  if (over.length && missing.length && inCart(sale) === total) {
    return { level: "amber", notices: [{ type: "mixed", entered: over.map(({ id }) => id), seen: missing.map(({ id }) => id) }] };
  }
  // Maybe one of the other things is the product that seems to be entered too often. So say what differs, but blame nobody.
  return { level: over.length && others ? "amber" : "red", notices };
}

/**
 * The number of products is much more reliable than their names. So when the entered products alone make up the total,
 * there is no place for another one, and the AI only imagined it.
 */
function withoutImagined(cart: Sale["cart"], seen: Record<string, Seen>, total: number): Record<string, Seen> {
  const entered = Object.entries(seen).filter(([id]) => cart[id]);
  return entered.reduce((sum, [, { now }]) => sum + now, 0) === total ? Object.fromEntries(entered) : seen;
}

function warn(sale: Sale, level: "red" | "amber", notices: Notice[]): Sale {
  const first = notices[0]!.type;
  const caught = level === "red" && (first === "over" || first === "not_entered") ? first : "unsure";
  // A red warning says more than an earlier amber one.
  return { ...sale, caught: sale.caught === null || sale.caught === "unsure" ? caught : sale.caught, phase: { name: "warning", level, notices } };
}
