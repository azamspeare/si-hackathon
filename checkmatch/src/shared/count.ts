/** The AI says what it sees in one picture. This file decides what of that can be trusted. */

/** n is null when the AI can't tell, or when there are more than it may count. */
export interface Counted {
  n: number | null;
  chance: number;
}

/** What the AI saw in one picture. */
export interface Look {
  total: Counted;
  products: Record<string, Counted>;
  /** The newest question from the register that the phone knew when it sent the picture. */
  check: number;
  /** When the picture reached our server. */
  at: number;
}

/** What lay on the counter when somebody tapped "Done". null means that the AI isn't sure about this product. */
export interface Counter {
  total: number;
  products: Record<string, number | null>;
  at: number;
}

export const RULES = {
  /** The AI must be at least this sure about a number. Set it with the photo test: npm run test:ai */
  sure: 0.7,
  /** The phone says "alive" every second. After this time without it, the camera isn't connected. */
  cameraMs: 3000,
};

/** The number, or null when the AI isn't sure about it. */
export const sureOf = ({ n, chance }: Counted): number | null => (chance >= RULES.sure ? n : null);

/** null when there is nothing to compare with: the total isn't clear, or there are no products. */
export function counterOf({ total, products, at }: Look): Counter | null {
  const n = sureOf(total);
  if (!n) return null;
  return { total: n, products: Object.fromEntries(Object.entries(products).map(([id, counted]) => [id, sureOf(counted)])), at };
}
