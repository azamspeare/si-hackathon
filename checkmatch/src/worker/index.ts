import { Hono } from "hono";
import { z } from "zod";
import type { OrderReport, Problem, Stats } from "../shared/api.ts";
import type { Item } from "../shared/decide.ts";
import { AiError, lookAt, ping } from "./ai.ts";
import { hasBudget } from "./budget.ts";

type Bindings = Env & { GEMINI_API_KEY?: string };

const MAX_PICTURE_BYTES = 1_000_000;

const name = z.string().trim().min(1).max(60);
const qty = z.int().min(1).max(9);
const Items = z.array(z.object({ name, looks: z.string().trim().max(120), qty })).min(1).max(20) satisfies z.ZodType<Item[]>;
const Indexes = z.array(z.int().min(0)).max(20);

const Report = z.object({
  id: z.uuid(),
  visitor: z.uuid(),
  team: z.boolean(),
  items: z.array(z.object({ name, qty, state: z.enum(["packed", "outside", "missing", "check"]) })).min(1).max(20),
  result: z.enum(["good", "missing", "check", "unseen"]),
  wasRight: z.boolean().nullable(),
  pictures: z.int().min(0).max(100_000),
  averageAnswerMs: z.int().min(0).max(60_000),
}) satisfies z.ZodType<OrderReport>;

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

/** Every AI call goes through here first. */
app.on(["GET", "POST"], ["/look", "/health"], async (c, next) => {
  if (!(await hasBudget(c.env, c.executionCtx))) throw new AiError("limit", "MAX_AI_CALLS_PER_DAY reached");
  await next();
});

app.get("/health", async (c) => {
  await ping(c.env.GEMINI_API_KEY);
  return c.text("ok");
});

/** One picture in, probabilities out. Nothing is saved. */
app.post("/look", async (c) => {
  const form = await c.req.formData();
  const picture = form.get("picture");
  const items = Items.safeParse(parseJson(form.get("items")));
  const find = Indexes.safeParse(parseJson(form.get("find") ?? "[]"));
  if (!items.success || !find.success || find.data.some((i) => i >= items.data.length)) return c.json({ error: "Bad request" }, 400);
  if (!(picture instanceof File) || picture.size > MAX_PICTURE_BYTES) return c.json({ error: "Bad request" }, 400);
  return c.json(await lookAt(c.env.GEMINI_API_KEY, await picture.arrayBuffer(), items.data, find.data));
});

app.post("/orders", async (c) => {
  const report = Report.safeParse(await c.req.json().catch(() => null));
  if (!report.success) return c.json({ error: "Bad request" }, 400);
  const { id, visitor, team, items, result, wasRight, pictures, averageAnswerMs } = report.data;
  await c.env.DB.prepare(
    `INSERT INTO orders (id, visitor, team, items, result, was_right, pictures, average_answer_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET was_right = excluded.was_right`,
  )
    .bind(id, visitor, Number(team), JSON.stringify(items), result, wasRight === null ? null : Number(wasRight), pictures, averageAnswerMs)
    .run();
  return c.body(null, 204);
});

/** Totals only. Our own tests (team) and checks that saw nothing don't count. */
app.get("/stats", async (c) => {
  const stats = await c.env.DB.prepare(
    `SELECT COUNT(*) AS orders, COUNT(*) FILTER (WHERE result = 'missing') AS missing,
            COUNT(was_right) AS answered, COUNT(*) FILTER (WHERE was_right = 1) AS right
     FROM orders WHERE team = 0 AND result != 'unseen'`,
  ).first<Stats>();
  return c.json(stats);
});

function parseJson(text: unknown): unknown {
  try {
    return JSON.parse(String(text));
  } catch {
    return null;
  }
}

export default app;
