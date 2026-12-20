import { Buffer } from "node:buffer";
import { Hono, type HonoRequest } from "hono";
import { z } from "zod";
import { type Box, type CountReport, type FrameAnswer, type Problem, ROOM_CODE, type SaleReport, type Stats } from "../shared/api.ts";
import type { Look } from "../shared/count.ts";
import { AiError, countProducts, ping } from "./ai.ts";
import { findProducts } from "./boxes.ts";
import { hasBudget } from "./budget.ts";

export { Room } from "./room.ts";

type Bindings = Env & { GEMINI_API_KEY?: string };

const MAX_PICTURE_BYTES = 1_000_000;
const MAX_SUM = 1_000_000_000;

const Sale = z.object({
  id: z.uuid(),
  team: z.boolean(),
  products: z.array(z.object({ name: z.string().trim().min(1).max(40), qty: z.int().min(1).max(99) })).max(8),
  totalSum: z.int().min(0).max(MAX_SUM),
  result: z.enum(["match", "not_entered", "over", "unsure"]),
  moneySaved: z.int().min(0).max(MAX_SUM),
  answerToWarning: z.enum(["fixed", "again", "kept"]).nullable(),
}) satisfies z.ZodType<SaleReport>;

const Count = z.object({
  id: z.uuid(),
  place: z.string().trim().max(80),
  counted: z.int().min(0).max(99),
  wasRight: z.boolean(),
}) satisfies z.ZodType<CountReport>;

const app = new Hono<{ Bindings: Bindings }>().basePath("/api");

app.onError((error, c) => {
  const problem: Problem = error instanceof AiError ? error.problem : "ai";
  console.error(problem, error.message);
  return c.json({ problem }, problem === "busy" || problem === "limit" ? 429 : 502);
});

app.use(async (c, next) => {
  const { success } = await c.env.LIMIT.limit({ key: c.req.header("cf-connecting-ip") ?? "local" });
  if (!success) throw new AiError("busy", "Too many requests from one address");
  await next();
});

app.get("/health", async (c) => {
  await needBudget(c.env);
  await ping(c.env.GEMINI_API_KEY);
  return c.text("ok");
});

/** The laptop and the phone stay connected here. */
app.get("/rooms/:code/:role{register|camera}", (c) => {
  if (!ROOM_CODE.test(c.req.param("code"))) return c.json({ error: "Bad room code" }, 400);
  if (c.req.header("upgrade") !== "websocket") return c.text("WebSocket only", 426);
  return roomOf(c.env, c.req.param("code")).fetch(c.req.raw);
});

/** One picture from the phone. The laptop gets it together with its count. Nothing is saved. */
app.post("/rooms/:code/frame", async (c) => {
  const at = Date.now();
  const check = z.coerce.number().int().min(0).safeParse(c.req.header("x-check"));
  if (!ROOM_CODE.test(c.req.param("code")) || !check.success) return c.json({ error: "Bad request" }, 400);
  const picture = await readPicture(c.req);
  if (!picture) return c.json({ error: "Not a JPEG, or too big" }, 400);

  const room = roomOf(c.env, c.req.param("code"));
  const products = await room.products();
  if (!products) return c.json({ registerOpen: false } satisfies FrameAnswer);
  try {
    await needBudget(c.env);
    const look: Look = { ...(await countProducts(c.env.GEMINI_API_KEY, picture, products)), check: check.data, at };
    await room.publish({ type: "picture", image: Buffer.from(picture).toString("base64"), look });
    return c.json({ registerOpen: true, look } satisfies FrameAnswer);
  } catch (error) {
    await room.publish({ type: "problem", problem: error instanceof AiError ? error.problem : "ai" });
    throw error;
  }
});

/** Where the products lie in one picture. Only the phone gets the answer, because only it knows if that's still true. */
app.post("/rooms/:code/boxes", async (c) => {
  if (!ROOM_CODE.test(c.req.param("code"))) return c.json({ error: "Bad request" }, 400);
  const picture = await readPicture(c.req);
  if (!picture) return c.json({ error: "Not a JPEG, or too big" }, 400);
  const products = await roomOf(c.env, c.req.param("code")).products();
  if (!products) return c.json([] satisfies Box[]);
  await needBudget(c.env);
  return c.json(await findProducts(c.env.GEMINI_API_KEY, picture, products));
});

app.post("/sales", async (c) => {
  const sale = Sale.safeParse(await c.req.json().catch(() => null));
  if (!sale.success) return c.json({ error: "Bad request" }, 400);
  const { id, team, products, totalSum, result, moneySaved, answerToWarning } = sale.data;
  await c.env.DB.prepare("INSERT OR IGNORE INTO sales (id, team, products, total_sum, result, money_saved, answer_to_warning) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(id, Number(team), JSON.stringify(products), totalSum, result, moneySaved, answerToWarning)
    .run();
  return c.body(null, 204);
});

app.post("/counts", async (c) => {
  const count = Count.safeParse(await c.req.json().catch(() => null));
  if (!count.success) return c.json({ error: "Bad request" }, 400);
  const { id, place, counted, wasRight } = count.data;
  await c.env.DB.prepare("INSERT OR IGNORE INTO counts (id, place, counted, was_right) VALUES (?, ?, ?, ?)").bind(id, place, counted, Number(wasRight)).run();
  return c.body(null, 204);
});

/** Totals only. Our own sales (team) don't count. A mistake is caught when the cashier fixed it after a red warning. */
app.get("/stats", async (c) => {
  const [sales, counts] = await c.env.DB.batch<Record<string, number>>([
    c.env.DB.prepare(
      `SELECT COUNT(*) AS sales, COUNT(*) FILTER (WHERE result IN ('not_entered', 'over') AND answer_to_warning = 'fixed') AS caught,
              COALESCE(SUM(money_saved), 0) AS money
       FROM sales WHERE team = 0`,
    ),
    c.env.DB.prepare("SELECT COUNT(*) AS counts, COUNT(*) FILTER (WHERE was_right = 1) AS right FROM counts"),
  ]);
  return c.json({ ...sales!.results[0], ...counts!.results[0] } as unknown as Stats);
});

const roomOf = (env: Env, code: string) => env.ROOM.get(env.ROOM.idFromName(code));

/** Every AI call goes through here first. */
async function needBudget(env: Env) {
  if (!(await hasBudget(env))) throw new AiError("limit", "MAX_AI_CALLS_PER_DAY reached");
}

/** null when it isn't a JPEG, or too big. */
async function readPicture(request: HonoRequest): Promise<ArrayBuffer | null> {
  if (Number(request.header("content-length")) > MAX_PICTURE_BYTES) return null;
  const picture = await request.arrayBuffer();
  const [a, b, c] = new Uint8Array(picture.slice(0, 3));
  return a === 0xff && b === 0xd8 && c === 0xff && picture.byteLength <= MAX_PICTURE_BYTES ? picture : null;
}

export default app;
