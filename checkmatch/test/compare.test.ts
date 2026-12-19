import { describe, expect, test } from "vitest";
import { compare, type Finding, type Seen } from "../src/shared/compare.ts";

const products = [
  { id: "cola", name: "Cola", price: 12_000 },
  { id: "water", name: "Water", price: 5_000 },
  { id: "chips", name: "Chips", price: 15_000 },
  { id: "tea", name: "Tea", price: 22_000 },
];
const all = { cola: 1, water: 1, chips: 1, tea: 1 };

interface Case {
  cart?: Record<string, number>;
  now?: Record<string, number>;
  max?: Record<string, number>;
  total?: Seen;
  atPay: boolean;
}

function run({ cart = all, now = all, max = all, total = { now: 4, max: 4 }, atPay }: Case) {
  const seen = Object.fromEntries(products.map(({ id }) => [id, { now: now[id] ?? 0, max: max[id] ?? 0 }]));
  return compare({ products, cart, seen, total, atPay });
}

/** The table from PRODUCT.md, row by row. */
describe("compare", () => {
  test.each<[string, Case, Finding[]]>([
    ["honest sale, while entering", { atPay: false }, []],
    ["honest sale, after Pay", { atPay: true }, []],
    ["cola skipped, while entering", { cart: { ...all, cola: 0 }, atPay: false }, []],
    ["cola skipped, after Pay", { cart: { ...all, cola: 0 }, atPay: true }, [{ type: "not_entered", id: "cola", n: 1, money: 12_000 }]],
    ["cola entered twice, while entering", { cart: { ...all, cola: 2 }, atPay: false }, [{ type: "over", id: "cola", inRegister: 2, onCounter: 1 }]],
    ["a hand hides the cola after everything was entered", { now: { ...all, cola: 0 }, total: { now: 3, max: 4 }, atPay: false }, []],
    [
      "water entered instead of tea, after Pay",
      { cart: { cola: 1, water: 2, chips: 1 }, atPay: true },
      [
        { type: "over", id: "water", inRegister: 2, onCounter: 1 },
        { type: "not_entered", id: "tea", n: 1, money: 22_000 },
      ],
    ],
    ["the customer put the tea back, after Pay", { now: { ...all, tea: 0 }, total: { now: 3, max: 4 }, atPay: true }, [{ type: "over", id: "tea", inRegister: 1, onCounter: 0 }]],
    ["a product from outside the list, after Pay", { cart: { ...all, tea: 0 }, now: { ...all, tea: 0 }, max: { ...all, tea: 0 }, atPay: true }, [{ type: "unknown", n: 1 }]],
    ["the AI doesn't recognise the cola, but the total is 4", { now: { ...all, cola: 0 }, max: { ...all, cola: 0 }, atPay: false }, [{ type: "unsure" }]],
    ["the products add up to 5, but the total is 4, after Pay", { now: { ...all, cola: 2 }, max: { ...all, cola: 2 }, atPay: true }, [{ type: "unsure" }]],
  ])("%s", (_, input, expected) => {
    expect(run(input)).toEqual(expected);
  });
});
