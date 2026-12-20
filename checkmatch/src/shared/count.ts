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

/** What lay on the counter when somebody tapped "Done". */
export interface Counter {
  /** Only products from the list. */
  total: number;
  /** null means that the AI isn't sure about this product. */
  products: Record<string, number | null>;
  /** Maybe there is more than `total`: a thing that isn't in the list, or a product that the AI didn't recognise. */
  others: boolean;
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

/**
 * How many products from the list lie on the counter. Other things, like a cup, don't count, and it doesn't matter when the
 * AI isn't sure about them. null when it isn't sure about a product, and the question about everything doesn't help either.
 */
export function totalOf({ total, products }: Look): number | null {
  const everything = sureOf(total);
  const counts = Object.values(products).map(sureOf);
  if (counts.includes(null)) return everything;
  const listed = counts.reduce<number>((sum, n) => sum + n!, 0);
  // There can't be more products than things. Then the AI saw one of them as two.
  return Math.min(listed, everything ?? listed);
}

/** null when there is nothing to compare with: the AI isn't sure, or there are no products from the list. */
export function counterOf(look: Look): Counter | null {
  const total = totalOf(look);
  if (!total) return null;
  const everything = sureOf(look.total);
  const products = Object.fromEntries(Object.entries(look.products).map(([id, counted]) => [id, sureOf(counted)]));
  return { total, products, others: everything === null || everything > total, at: look.at };
}
