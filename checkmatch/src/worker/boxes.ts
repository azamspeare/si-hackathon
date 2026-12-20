import { Buffer } from "node:buffer";
import { z } from "zod";
import type { Box, ProductInfo } from "../shared/api.ts";
import { AiError, askGoogle, SCENE } from "./ai.ts";

/**
 * Where is each product? Gemini Decision 2 can only choose between answers, so a normal Gemini model draws the boxes.
 * On 30 photos it found 194 of 195 products, with no box too many, and 186 names were right. The second one is the backup.
 */
const MODELS = { first: "gemini-3.5-flash-lite", backup: "gemini-3.1-flash-lite" };
const TIMEOUT_MS = 5000;
const MOST = 20;

const schema = {
  type: "array",
  items: {
    type: "object",
    properties: { box_2d: { type: "array", items: { type: "integer" } }, product: { type: "integer" } },
    required: ["box_2d", "product"],
  },
};

const instructions = (products: ProductInfo[]) => `Find all ${SCENE.products}, ${SCENE.place}, each one exactly once. ${SCENE.hints} Don't include ${SCENE.others}, or things in the background.
product is the number of the product in this list, or 0 if it isn't in the list:
${products.map(({ name, looks }, i) => `${i + 1}. ${name}${looks && ` (${looks})`}`).join("\n")}
box_2d is [ymin, xmin, ymax, xmax], normalized to 0-1000, tight around the product.`;

const Reply = z.object({ steps: z.array(z.object({ content: z.array(z.object({ text: z.string().optional() })).optional() })) });
const side = z.number().min(0).max(1000);
const Found = z.object({ box_2d: z.tuple([side, side, side, side]), product: z.int() });

export async function findProducts(key: string | undefined, picture: ArrayBuffer, products: ProductInfo[]): Promise<Box[]> {
  const ask = (model: string) =>
    askGoogle(
      key,
      "interactions",
      {
        model,
        // Without this, Google keeps the picture for up to 55 days. We promise that no pictures are saved.
        store: false,
        input: [
          { type: "image", mime_type: "image/jpeg", data: Buffer.from(picture).toString("base64") },
          { type: "text", text: instructions(products) },
        ],
        generation_config: { thinking_level: "minimal" },
        response_format: { type: "text", mime_type: "application/json", schema },
      },
      TIMEOUT_MS,
    );

  const reply = await ask(MODELS.first).catch((error: unknown) => {
    // Each model has its own limit, so the backup often works when the first one is busy.
    if (error instanceof AiError && (error.problem === "busy" || error.problem === "ai")) return ask(MODELS.backup);
    throw error;
  });
  return read(reply).flatMap(({ box_2d: [top, left, bottom, right], product }) => {
    // Things from outside the list don't count, so they get no frame.
    const name = products[product - 1]?.name;
    return name && bottom > top && right > left ? [{ name, at: [top / 1000, left / 1000, bottom / 1000, right / 1000] }] : [];
  });
}

/** The last text in the answer is the list. A broken box is left out. */
function read(reply: unknown) {
  const text = Reply.safeParse(reply)
    .data?.steps.flatMap(({ content }) => content ?? [])
    .findLast((part) => part.text)?.text;
  try {
    const list = z.array(z.unknown()).parse(JSON.parse(text ?? ""));
    return list.slice(0, MOST).flatMap((item) => Found.safeParse(item).data ?? []);
  } catch {
    throw new AiError("ai", "Unexpected list of boxes");
  }
}
