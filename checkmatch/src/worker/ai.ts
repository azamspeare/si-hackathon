import { Buffer } from "node:buffer";
import { z } from "zod";
import type { Problem } from "../shared/api.ts";
import type { Item, Look, Place } from "../shared/decide.ts";

/** Gemini Decision 2 answers fixed questions with probabilities: https://aistudio.google.com/docs/decisions-api */
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/decisions";
const MODEL = "gemini-decision-2";
const TIMEOUT_MS = 4000;

export type Resolution = "low" | "medium" | "high";
/** "low" costs half as many tokens as "medium" and saw food equally well in our test. */
export const RESOLUTION: Resolution = "low";

export class AiError extends Error {
  readonly problem: Problem;
  constructor(problem: Problem, message: string) {
    super(message);
    this.problem = problem;
  }
}

/** The model never sees our keys like item_0, so each question must be complete by itself. Every word costs tokens. */
const fullName = ({ name, looks }: Item) => name + (looks && ` (${looks})`);
const CANT_TELL = { cant_tell: "Hidden or blurred" };

/** "Servings" matters: without it the AI counts single fries, and one box of fries looks like two. */
function itemQuestion(item: Item) {
  const counts = Array.from({ length: item.qty }, (_, i) => [i + 1, i ? `${i + 1} separate servings` : "One serving, even if it has many pieces"]);
  return {
    type: "choice",
    instructions: `How many separate servings of this can be seen on the table, in a hand or in an open bag: ${fullName(item)}?`,
    criteria: { "0": "None", ...Object.fromEntries(counts), more: `More than ${item.qty}`, ...CANT_TELL },
  };
}

/** The AI can't give exact positions, but it knows in which ninth of the picture something is. */
const CELLS = ["top", "middle", "bottom"].flatMap((row, y) =>
  ["left", "center", "right"].map((column, x) => ({ name: `${row} ${column}`, x: (x + 0.5) / 3, y: (y + 0.5) / 3 })),
);

const placeQuestion = (item: Item) => ({
  type: "choice",
  instructions: `Where on the table, in a hand or in an open bag is this: ${fullName(item)}?`,
  criteria: { ...Object.fromEntries(CELLS.map((cell) => [cell.name, ""])), none: "It isn't there", ...CANT_TELL },
});

const packageQuestion = {
  type: "choice",
  instructions: "Is the big takeaway bag or box for the whole order open or closed? Ignore wraps and cups for one dish.",
  criteria: {
    open: "Its top is wide open",
    closed: "Its top is folded, stapled or tied, or its lid is on",
    none: "Not in the picture",
    cant_tell: "Its top is hidden or blurred",
  },
};

const Reply = z.object({ answers: z.record(z.string(), z.unknown()) });
const Answer = z.object({ probabilities: z.record(z.string(), z.number().min(0).max(1)) });
const Failure = z.object({ error: z.object({ code: z.union([z.string(), z.number()]), message: z.string() }) });

async function ask(key: string | undefined, input: unknown, questions: object) {
  if (!key) throw new AiError("key", "GEMINI_API_KEY is not set");

  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({ model: MODEL, input, questions }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch((error: Error) => {
    throw new AiError("ai", error.name);
  });
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const { code = "", message = "" } = Failure.safeParse(body).data?.error ?? {};
    throw new AiError(problemOf(response.status, message), `${response.status} ${code}`);
  }
  const reply = Reply.safeParse(body);
  if (!reply.success) throw new AiError("ai", "Unexpected answer format");
  return reply.data.answers;
}

function problemOf(status: number, message: string): Problem {
  if (/location is not supported/i.test(message)) return "location";
  if (status === 429) return "busy";
  if (status === 401 || status === 403 || /api key/i.test(message)) return "key";
  return "ai";
}

/**
 * Asks about one JPEG picture. An answer that is missing or broken counts as "can't tell".
 * The place costs extra tokens, so it's only asked for the items in `find`.
 */
export async function lookAt(key: string | undefined, picture: ArrayBuffer, items: Item[], find: number[] = [], resolution = RESOLUTION): Promise<Look> {
  const answers = await ask(
    key,
    [{ type: "image", mime_type: "image/jpeg", data: Buffer.from(picture).toString("base64"), resolution }],
    {
      package: packageQuestion,
      ...Object.fromEntries(items.map((item, i) => [`item_${i}`, itemQuestion(item)])),
      ...Object.fromEntries(find.map((i) => [`where_${i}`, placeQuestion(items[i]!)])),
    },
  );
  const chances = (key: string) => Answer.safeParse(answers[key]).data?.probabilities ?? {};
  const pack = chances("package");

  return {
    seen: items.map(({ qty }, i) => atLeast(chances(`item_${i}`), qty)),
    at: items.map((_, i) => middle(chances(`where_${i}`))),
    open: pack.open ?? 0,
    closed: pack.closed ?? 0,
  };
}

/** Turns "exactly 1, exactly 2, more" into "at least 1, at least 2". */
function atLeast(chances: Record<string, number>, qty: number): number[] {
  const result: number[] = [];
  let sum = chances.more ?? 0;
  for (let n = qty; n > 0; n--) {
    sum += chances[n] ?? 0;
    result.unshift(round(sum));
  }
  return result;
}

/** The middle of all cells, weighted by their chances. So an item between two cells gets a place between them. */
function middle(chances: Record<string, number>): Place | null {
  let [sum, x, y] = [0, 0, 0];
  for (const cell of CELLS) {
    const chance = chances[cell.name] ?? 0;
    sum += chance;
    x += chance * cell.x;
    y += chance * cell.y;
  }
  return sum >= 0.5 ? [round(x / sum), round(y / sum)] : null;
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/** The smallest possible question, to see if the key and the location work. */
export const ping = (key: string | undefined) =>
  ask(key, [{ type: "text", text: "A red apple." }], { fruit: { type: "noul", instructions: "Is this about a fruit?" } });
