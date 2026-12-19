/**
 * The AI only says what it sees in one picture. This file remembers it and decides the result.
 * Everything here is a pure function, so it can be tested without a camera or an AI.
 */

export interface Item {
  name: string;
  /** What it looks like, in the words of the person packing. Can be empty. */
  looks: string;
  qty: number;
}

/** A place in the picture, from 0 (left, top) to 1 (right, bottom). */
export type Place = [x: number, y: number];

/** What the AI saw in one picture. */
export interface Look {
  /** seen[i][n - 1] is the probability that at least n of item i can be seen. */
  seen: number[][];
  /** Where item i is, if the AI can tell. */
  at: (Place | null)[];
  /** Probabilities that the package is open or closed. */
  open: number;
  closed: number;
}

/** Set these with the photo test: npm run test:ai */
export const RULES = {
  sure: 0.8,
  maybe: 0.5,
  /** "Sure" needs 3 of any 4 pictures in a row, "maybe" needs 2. One strange answer changes nothing. */
  window: 4,
  sureTimes: 3,
  maybeTimes: 2,
  /** The fast way: 2 pictures in a row are enough when the AI has almost no doubt. Only for food, not for the package. */
  verySure: 0.95,
  verySureTimes: 2,
  minPictures: 5,
  maxGapMs: 5000,
};

export interface Memory {
  qty: number[];
  /** The highest count that was accepted for each item. */
  best: number[];
  /** The AI once thought it might see the item. */
  maybe: boolean[];
  /** Ticked (true) or unticked (false) by a person. This always wins over the AI. */
  hand: (boolean | null)[];
  /** Where each item was seen last, until it got its tick. Only for the label on the picture. */
  place: (Place | null)[];
  /** The last few pictures since the camera was opened. */
  recent: Look[];
  /** The package was seen open since the camera was opened. */
  opened: boolean;
  pictures: number;
  /** Watching stopped for too long, so something could have been packed unseen. */
  blind: boolean;
}

export type State = "packed" | "outside" | "missing" | "check";
export type Result = "good" | "missing" | "check" | "unseen";

export const newMemory = (items: Item[]): Memory => ({
  qty: items.map((item) => item.qty),
  best: items.map(() => 0),
  maybe: items.map(() => false),
  hand: items.map(() => null),
  place: items.map(() => null),
  recent: [],
  opened: false,
  pictures: 0,
  blind: false,
});

const times = (looks: Look[], probability: (look: Look) => number, level: number) =>
  looks.filter((look) => probability(look) >= level).length;

export function addLook(memory: Memory, look: Look): Memory {
  const recent = [...memory.recent, look].slice(-RULES.window);
  const sure = (p: (look: Look) => number) =>
    times(recent, p, RULES.sure) >= RULES.sureTimes || times(recent.slice(-RULES.verySureTimes), p, RULES.verySure) >= RULES.verySureTimes;
  return {
    ...memory,
    recent,
    pictures: memory.pictures + 1,
    opened: memory.opened || sure((l) => l.open),
    best: memory.best.map((best, i) => {
      let count = memory.qty[i]!;
      while (count > best && !sure((l) => l.seen[i]?.[count - 1] ?? 0)) count--;
      return Math.max(count, best);
    }),
    maybe: memory.maybe.map(
      (was, i) => was || times(recent, (l) => l.seen[i]?.[0] ?? 0, RULES.maybe) >= RULES.maybeTimes,
    ),
    place: memory.place.map((place, i) => {
      if (isTicked(memory, i) && place) return place;
      return mayShow(look, i, 1) ? (look.at[i] ?? place) : null;
    }),
  };
}

/** One picture says that at least this many can be seen. It's not proven yet. */
const mayShow = (look: Look | undefined, i: number, count: number) => (look?.seen[i]?.[count - 1] ?? 0) >= RULES.maybe;

/** The newest picture shows something that isn't ticked yet, so the next pictures decide. */
export const isChecking = (memory: Memory, i: number) =>
  !isTicked(memory, i) && memory.best[i]! < memory.qty[i]! && mayShow(memory.recent.at(-1), i, memory.best[i]! + 1);

/** Items for which the AI should also say where they are: seen now, but without a label that can stay. */
export const toFind = (memory: Memory): number[] =>
  memory.qty.flatMap((_, i) => (mayShow(memory.recent.at(-1), i, 1) && !(isTicked(memory, i) && memory.place[i]) ? [i] : []));

/** Something is waiting for proof, so the next pictures should come fast. */
export function isUrgent(memory: Memory): boolean {
  const last = memory.recent.at(-1);
  const changing = last && (memory.opened ? last.closed : last.open) >= RULES.maybe;
  return memory.recent.length < RULES.window || Boolean(changing) || memory.qty.some((_, i) => isChecking(memory, i));
}

const closedLooks = (memory: Memory) => memory.recent.filter((look) => look.closed >= RULES.sure);

/** The package was open and is now closed: the person has finished packing. */
export const isPackageClosed = (memory: Memory) => memory.opened && closedLooks(memory).length >= RULES.sureTimes;

export const isTicked = (memory: Memory, i: number) => memory.hand[i] ?? memory.best[i]! >= memory.qty[i]!;

export const setByHand = (memory: Memory, i: number, packed: boolean): Memory => ({
  ...memory,
  hand: memory.hand.with(i, packed),
});

function stateOf(memory: Memory, i: number): State {
  const hand = memory.hand[i];
  if (hand !== null) return hand ? "packed" : "missing";

  // A closed package hides what is inside, so anything that can still be seen is outside.
  const closed = isPackageClosed(memory);
  const last = closed ? closedLooks(memory) : memory.recent.slice(-RULES.sureTimes);
  const visible = (level: number) => times(last, (l) => l.seen[i]?.[0] ?? 0, level) >= RULES.maybeTimes;
  if (closed && visible(RULES.sure)) return "outside";
  if (visible(RULES.maybe)) return "check";

  if (memory.best[i]! >= memory.qty[i]!) return "packed";
  if (memory.best[i]! > 0 || memory.maybe[i] || memory.blind) return "check";
  return "missing";
}

export function decide(memory: Memory): { result: Result; states: State[] } {
  const states = memory.qty.map((_, i) => stateOf(memory, i));
  const has = (...wanted: State[]) => states.some((state) => wanted.includes(state));
  const allByHand = memory.hand.every(Boolean);

  if (memory.pictures < RULES.minPictures && !allByHand) return { result: "unseen", states };
  if (has("missing", "outside")) return { result: "missing", states };
  return { result: has("check") ? "check" : "good", states };
}

/** Open the camera again for the same order. Only what was really packed keeps its tick. */
export function reopen(memory: Memory): Memory {
  const { states } = decide(memory);
  return {
    ...memory,
    recent: [],
    opened: false,
    place: memory.place.map(() => null),
    best: memory.best.map((best, i) => (states[i] === "outside" ? 0 : best)),
    hand: memory.hand.map((hand) => hand || null),
  };
}
