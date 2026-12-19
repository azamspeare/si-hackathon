import { Buffer } from "node:buffer";
import { z } from "zod";
import type { Problem, ProductInfo } from "../shared/api.ts";
import type { Counted, Look } from "../shared/count.ts";

/** Gemini Decision 2 answers fixed questions with probabilities: https://aistudio.google.com/docs/decisions-api */
const GOOGLE = "https://generativelanguage.googleapis.com/v1beta";
const MODEL = "gemini-decision-2";
const TIMEOUT_MS = 4000;

export type Resolution = "low" | "medium" | "high";
/** On 30 photos of real counters "high" counted 29 right and was never sure about a wrong number. "low" was 4 times. */
export const RESOLUTION: Resolution = "high";

export class AiError extends Error {
  readonly problem: Problem;
  constructor(problem: Problem, message: string) {
    super(message);
    this.problem = problem;
  }
}

/** The model never sees our keys like p_0, so each question must be complete by itself. Every word costs tokens. */
const NUMBERS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

/**
 * Also for the boxes. With "a shop counter seen from above" the AI was only 74 % sure about two empty bottles on a dark
 * table, seen from the front. With these words it's 99 % sure, and on our 30 photos from above it counts as well as before.
 */
export const SCENE = {
  products: "separate products, like bottles, cans, packs and boxes",
  place: "on the table or shop counter in this picture",
  hints: "The picture can be dark, and a bottle can be empty or see-through.",
  others: "hands, phones, money, cards, receipts or shopping bags",
};

const totalQuestion = {
  type: "choice",
  instructions: `How many ${SCENE.products}, are ${SCENE.place}? ${SCENE.hints} Don't count ${SCENE.others}. Don't count things in the background.`,
  criteria: {
    "0": "No products",
    ...Object.fromEntries(NUMBERS.map((word, i) => [i + 1, `Exactly ${word}`])),
    more: "Ten or more",
    unclear: "The picture is blurred, or something covers the products",
  },
};

/** The names of the other products matter: without them the AI took one product for another more than twice as often. */
function productQuestion({ name, looks }: ProductInfo, products: ProductInfo[]) {
  const others = products.map((product) => product.name).filter((other) => other !== name);
  return {
    type: "choice",
    instructions: `How many of this product lie on the shop counter: ${name}${looks && ` (${looks})`}?${others.length ? ` Don't count other products: ${others.join(", ")}.` : ""}`,
    criteria: { "0": "None, or only other products", "1": "1", "2": "2", "3": "3", more: "4 or more", unclear: "Hidden or blurred" },
  };
}

const Reply = z.object({ answers: z.record(z.string(), z.unknown()) });
const Answer = z.object({ probabilities: z.record(z.string(), z.number().min(0).max(1)) });
const Failure = z.object({ error: z.object({ code: z.union([z.string(), z.number()]), message: z.string() }) });

/** Sends one request to Google. Every failure becomes a problem that we can explain to a person. */
export async function askGoogle(key: string | undefined, path: "decisions" | "interactions", question: object, timeoutMs: number): Promise<unknown> {
  if (!key) throw new AiError("key", "GEMINI_API_KEY is not set");

  const response = await fetch(`${GOOGLE}/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify(question),
    signal: AbortSignal.timeout(timeoutMs),
  }).catch((error: Error) => {
    throw new AiError("ai", error.name);
  });
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const { code = "", message = "" } = Failure.safeParse(body).data?.error ?? {};
    throw new AiError(problemOf(response.status, message), `${response.status} ${code}`);
  }
  return body;
}

async function ask(key: string | undefined, input: unknown, questions: object) {
  const reply = Reply.safeParse(await askGoogle(key, "decisions", { model: MODEL, input, questions }, TIMEOUT_MS));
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
 * Asks about one JPEG picture: how many products there are, and how many of each. All questions go in one request.
 * Only the photo test sends references: one photo of each product, in the same order.
 */
export async function countProducts(
  key: string | undefined,
  picture: ArrayBuffer,
  products: ProductInfo[],
  resolution = RESOLUTION,
  references: ArrayBuffer[] = [],
): Promise<Omit<Look, "check" | "at">> {
  const image = (jpeg: ArrayBuffer) => ({ type: "image", mime_type: "image/jpeg", data: Buffer.from(jpeg).toString("base64"), resolution });
  const text = (words: string) => ({ type: "text", text: `\n${words}:\n` });
  const questions = [totalQuestion, ...products.map((product) => productQuestion(product, products))];
  let input: object[] = [image(picture)];
  if (references.length) {
    input = [...references.flatMap((photo, i) => [text(`Reference photo of ${products[i]!.name}`), image(photo)]), text("CHECK THIS PHOTO"), ...input];
    for (const [i, question] of questions.entries()) questions[i] = { ...question, instructions: `Answer only about what is in the last photo. ${question.instructions}` };
  }

  const answers = await ask(key, input, Object.fromEntries(questions.map((question, i) => [i ? `p_${i - 1}` : "total", question])));
  return {
    total: likeliest(answers.total),
    products: Object.fromEntries(products.map(({ id }, i) => [id, likeliest(answers[`p_${i}`])])),
  };
}

/** The answer with the highest chance. "unclear", "more" and a missing answer are not a number. */
function likeliest(answer: unknown): Counted {
  const chances = Object.entries(Answer.safeParse(answer).data?.probabilities ?? {});
  const [choice, chance] = chances.reduce((best, next) => (next[1] > best[1] ? next : best), ["unclear", 0]);
  return { n: /^\d$/.test(choice) ? Number(choice) : null, chance };
}

/** The smallest possible question, to see if the key and the location work. */
export const ping = (key: string | undefined) =>
  ask(key, [{ type: "text", text: "A red apple." }], { fruit: { type: "noul", instructions: "Is this about a fruit?" } });
