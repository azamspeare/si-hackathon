/** The AI says what it sees in one picture. This file decides when a count can be trusted. */

/** n is null when the AI can't tell, or when there are more than it may count. */
export interface Counted {
  n: number | null;
  chance: number;
}

/** What the AI saw in one picture. */
export interface Look {
  total: Counted;
  products: Record<string, Counted>;
  /** The newest question from the register that the phone knew when it took the picture. */
  check: number;
  /** When the picture reached our server. */
  at: number;
}

/** Set these with the photo test: npm run test:ai */
export const RULES = {
  /** A count is steady when this many pictures in a row give the same number, each with at least this chance. */
  times: 3,
  sure: 0.7,
  /** After "Pay" the cashier waits no longer than this. */
  payMs: 3000,
  /** The phone says "alive" every second. After this time without it, the camera isn't connected. */
  cameraMs: 3000,
};

/** The last pictures, the newest at the end. Several are on the way together, so an older answer can come last. */
export const remember = (recent: Look[], look: Look): Look[] => [...recent, look].sort((a, b) => a.at - b.at).slice(-RULES.times);

/** At least one of the last pictures was taken after this question. */
export const isFresh = (recent: Look[], check: number): boolean => recent.some((look) => look.check >= check);

export const isSure = ({ n, chance }: Counted): boolean => n !== null && chance >= RULES.sure;

/** The steady count in the last pictures, or null. */
export function steady(recent: Look[], of: (look: Look) => Counted | undefined): number | null {
  if (recent.length < RULES.times) return null;
  const n = of(recent[0]!)?.n ?? null;
  return recent.every((look) => {
    const counted = of(look);
    return counted !== undefined && counted.n === n && isSure(counted);
  })
    ? n
    : null;
}

/** Every number is steady, so more pictures of the same counter would say nothing new. */
export const isSteady = (recent: Look[]): boolean =>
  steady(recent, (look) => look.total) !== null && Object.keys(recent.at(-1)!.products).every((id) => steady(recent, (look) => look.products[id]) !== null);
