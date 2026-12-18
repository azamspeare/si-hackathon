import { Buffer } from "node:buffer";
import { z } from "zod";
import type { Problem } from "../shared/api.ts";
import type { Item, Look } from "../shared/decide.ts";

/** Gemini Decision 2 answers fixed questions with probabilities: https://aistudio.google.com/docs/decisions-api */
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/decisions";
const MODEL = "gemini-decision-2";
const TIMEOUT_MS = 4000;

export type Resolution = "low" | "medium" | "high";

export class AiError extends Error {
  readonly problem: Problem;
  constructor(problem: Problem, message: string) {
    super(message);
    this.problem = problem;
  }
}

/** The model never sees our keys like item_0, so each question must be complete by itself. */
function itemQuestion({ name, looks, qty }: Item) {
  const counts = Array.from({ length: qty }, (_, i) => [String(i + 1), `Exactly ${i + 1} can be seen`]);
  return {
    type: "choice",
    instructions:
      "Someone is packing a food order into a package. How many of this item can be seen in the picture: " +
      `on the table, in a hand, or inside the open package? The item: ${name}${looks && ` (${looks})`}. ` +
      "Count only what is really visible.",
    criteria: {
      "0": "None can be seen, and the view is clear",
      ...Object.fromEntries(counts),
      more: `More than ${qty} can be seen`,
      cant_tell: "Something could be hiding it, or the picture is blurred",
    },
  };
}

const packageQuestion = {
  type: "choice",
  instructions:
    "Someone is packing a food order into one takeaway package, a bag or a large box. Is that package open or closed " +
    "in the picture? Ignore small boxes, cups and wraps that hold a single dish.",
  criteria: {
    open: "The package is open: food can still be put in",
    closed: "The package is closed: its top is folded, tied, stapled or taped, or its lid is shut",
    none: "The package isn't in the picture",
    cant_tell: "Something hides the opening of the package, or the picture is blurred",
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

/** Asks about one JPEG picture. An answer that is missing or broken counts as "can't tell". */
export async function lookAt(key: string | undefined, picture: ArrayBuffer, items: Item[], resolution: Resolution = "medium"): Promise<Look> {
  const answers = await ask(
    key,
    [{ type: "image", mime_type: "image/jpeg", data: Buffer.from(picture).toString("base64"), resolution }],
    { package: packageQuestion, ...Object.fromEntries(items.map((item, i) => [`item_${i}`, itemQuestion(item)])) },
  );
  const chances = (key: string) => Answer.safeParse(answers[key]).data?.probabilities ?? {};
  const pack = chances("package");

  return {
    seen: items.map(({ qty }, i) => atLeast(chances(`item_${i}`), qty)),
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
    result.unshift(Math.round(sum * 1000) / 1000);
  }
  return result;
}

/** The smallest possible question, to see if the key and the location work. */
export const ping = (key: string | undefined) =>
  ask(key, [{ type: "text", text: "A red apple." }], { fruit: { type: "noul", instructions: "Is this about a fruit?" } });
