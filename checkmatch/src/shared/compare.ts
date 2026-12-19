/** Compares the register with the counter. This function is from PRODUCT.md, word for word. Its cases are in test/compare.test.ts. */
export type Seen = { max: number; now: number };
export type Product = { id: string; name: string; price: number };
export type Finding =
  | { type: "over"; id: string; inRegister: number; onCounter: number }
  | { type: "not_entered"; id: string; n: number; money: number }
  | { type: "unknown"; n: number }
  | { type: "unsure" };

export function compare(input: {
  products: Product[];
  cart: Record<string, number>;
  seen: Record<string, Seen>;
  total: Seen;
  atPay: boolean;
}): Finding[] {
  const { products, cart, seen, total, atPay } = input;
  const look = atPay ? "now" : "max";
  const counted = (id: string) => seen[id]?.[look] ?? 0;

  const recognised = products.reduce((sum, p) => sum + counted(p.id), 0);
  const unknown = total[look] - recognised;

  const over: Finding[] = [];
  const missing: Finding[] = [];
  for (const p of products) {
    const inRegister = cart[p.id] ?? 0;
    const onCounter = counted(p.id);
    if (inRegister > onCounter) {
      over.push({ type: "over", id: p.id, inRegister, onCounter });
    } else if (atPay && inRegister < onCounter) {
      const n = onCounter - inRegister;
      missing.push({ type: "not_entered", id: p.id, n, money: n * p.price });
    }
  }

  if (unknown < 0) return atPay || over.length ? [{ type: "unsure" }] : [];
  if (unknown > 0 && over.length) return [{ type: "unsure" }];
  if (unknown > 0 && atPay) return [...missing, { type: "unknown", n: unknown }];
  return [...over, ...missing];
}
