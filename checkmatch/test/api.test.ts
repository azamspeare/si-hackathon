import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { OrderReport } from "../src/shared/api.ts";
import type { Look } from "../src/shared/decide.ts";
import { RESOLUTION } from "../src/worker/ai.ts";
import app from "../src/worker/index.ts";

async function call(path: string, init?: RequestInit, over: object = {}) {
  const ctx = createExecutionContext();
  const response = await app.request(`/api${path}`, init, { ...env, ...over }, ctx);
  await waitOnExecutionContext(ctx);
  return response;
}

/** Fakes Google and remembers what we sent to it. */
function google(body: unknown, status = 200) {
  const fake = vi.fn(async (_url: string, _init: RequestInit) => Response.json(body, { status }));
  vi.stubGlobal("fetch", fake);
  return { sent: () => JSON.parse(String(fake.mock.calls[0]![1].body)), headers: () => fake.mock.calls[0]![1].headers, fake };
}
afterEach(() => vi.unstubAllGlobals());

const choice = (probabilities: Record<string, number>) => ({ type: "choice", probabilities });
const burgers = [{ name: "burger", looks: "round, in white paper", qty: 2 }];

function picture(items: unknown, bytes = new Uint8Array([1, 2, 3]), find: unknown = []) {
  const body = new FormData();
  body.set("items", JSON.stringify(items));
  body.set("find", JSON.stringify(find));
  body.set("picture", new File([bytes], "picture.jpg", { type: "image/jpeg" }));
  return { method: "POST", body };
}

describe("POST /api/look", () => {
  test("turns the answer into 'at least' probabilities", async () => {
    const { sent, headers } = google({
      answers: { package: choice({ open: 0.9, closed: 0.1 }), item_0: choice({ "0": 0.05, "1": 0.45, "2": 0.4, more: 0.05, cant_tell: 0.05 }) },
    });
    const res = await call("/look", picture(burgers));
    expect(await res.json()).toEqual({ seen: [[0.9, 0.45]], at: [null], open: 0.9, closed: 0.1 });

    expect(headers()).toMatchObject({ "x-goog-api-key": "test-key" });
    expect(sent()).toMatchObject({
      model: "gemini-decision-2",
      input: [{ type: "image", mime_type: "image/jpeg", data: "AQID", resolution: RESOLUTION }],
    });
    expect(Object.keys(sent().questions.item_0.criteria)).toEqual(["0", "1", "2", "more", "cant_tell"]);
    expect(sent().questions.item_0.instructions).toContain("burger (round, in white paper)");
    expect(Object.keys(sent().questions)).toEqual(["package", "item_0"]);
  });

  test("finds the place only of the items we ask for", async () => {
    const { sent } = google({
      answers: { where_1: choice({ "top left": 0.1, "top center": 0.4, "top right": 0.4, none: 0.1 }), where_2: choice({ "top left": 0.3, none: 0.7 }) },
    });
    const three = ["burger", "fries", "cola"].map((name) => ({ name, looks: "", qty: 1 }));
    const { at } = await (await call("/look", picture(three, undefined, [1, 2]))).json<Look>();
    expect(at).toEqual([null, [0.611, 0.167], null]);
    expect(Object.keys(sent().questions)).toEqual(["package", "item_0", "item_1", "item_2", "where_1", "where_2"]);
  });

  test("a missing or broken answer counts as can't tell", async () => {
    google({ answers: { package: { type: "choice" } } });
    expect(await (await call("/look", picture(burgers))).json()).toEqual({ seen: [[0, 0]], at: [null], open: 0, closed: 0 });
  });

  test.each([
    ["too many requests", 429, { code: "rate_limit_exceeded", message: "Slow down" }, 429, "busy"],
    ["a wrong key", 400, { code: 400, message: "API key not valid. Please pass a valid API key." }, 502, "key"],
    ["a blocked country", 400, { code: 400, message: "User location is not supported for the API use." }, 502, "location"],
    ["Google is down", 503, { code: "service_unavailable", message: "Try later" }, 502, "ai"],
  ])("explains %s", async (_, status, error, ourStatus, problem) => {
    google({ error }, status);
    const res = await call("/look", picture(burgers));
    expect([res.status, await res.json()]).toEqual([ourStatus, { problem }]);
  });

  test("refuses bad orders and huge pictures without asking Google", async () => {
    const { fake } = google({});
    const bad = [picture([]), picture([{ name: "", looks: "", qty: 1 }]), picture([{ name: "x", looks: "", qty: 99 }]), picture(burgers, new Uint8Array(1_000_001)), picture(burgers, undefined, [1])];
    for (const init of bad) expect((await call("/look", init)).status).toBe(400);
    expect(fake).not.toHaveBeenCalled();
  });

  test("stops at the daily limit", async () => {
    const { fake } = google({});
    const res = await call("/look", picture(burgers), { MAX_AI_CALLS_PER_DAY: "0" });
    expect([res.status, await res.json()]).toEqual([429, { problem: "limit" }]);
    expect(fake).not.toHaveBeenCalled();
  });

  test("counts every call", async () => {
    google({ answers: {} });
    const calls = async () => (await env.DB.prepare("SELECT SUM(calls) AS n FROM ai_calls").first<{ n: number | null }>())?.n ?? 0;
    const before = await calls();
    for (let i = 0; i < 3; i++) await call("/look", picture(burgers));
    expect(await calls()).toBe(before + 3);
  });

  test("slows down one address", async () => {
    google({});
    const res = await call("/look", picture(burgers), { LIMIT: { limit: async () => ({ success: false }) } });
    expect(await res.json()).toEqual({ problem: "busy" });
  });
});

describe("GET /api/health", () => {
  test("ok, or the reason", async () => {
    google({ answers: { fruit: { type: "noul", noul: 0.99 } } });
    expect(await (await call("/health")).text()).toBe("ok");
    expect(await (await call("/health", {}, { GEMINI_API_KEY: "" })).json()).toEqual({ problem: "key" });
  });
});

describe("orders and stats", () => {
  const report = (over: Partial<OrderReport> = {}): OrderReport => ({
    id: crypto.randomUUID(),
    visitor: crypto.randomUUID(),
    team: false,
    items: [{ name: "sauce", qty: 1, state: "missing" }],
    result: "missing",
    wasRight: null,
    pictures: 40,
    averageAnswerMs: 350,
    ...over,
  });
  const save = (body: unknown) => call("/orders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  test("counts each order once, without the team and without empty checks", async () => {
    const order = report();
    expect((await save(order)).status).toBe(204);
    await save({ ...order, wasRight: true });
    await save(report({ result: "good", wasRight: false }));
    await save(report({ team: true }));
    await save(report({ result: "unseen" }));
    expect(await (await call("/stats")).json()).toEqual({ orders: 2, missing: 1, answered: 2, right: 1 });
  });

  test("refuses broken reports", async () => {
    expect((await save({ ...report(), result: "great" })).status).toBe(400);
    expect((await save("nonsense")).status).toBe(400);
  });
});
