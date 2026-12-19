import { describe, expect, test } from "vitest";
import { type Counted, isSteady, type Look, RULES, remember, steady } from "../src/shared/count.ts";
import { type Event, isUnclear, newSale, type Sale, shownTotal, step } from "../src/shared/sale.ts";

const products = [
  { id: "cola", name: "Cola", price: 12_000 },
  { id: "water", name: "Water", price: 5_000 },
  { id: "chips", name: "Chips", price: 15_000 },
  { id: "tea", name: "Tea", price: 22_000 },
];
const ALL = { cola: 1, water: 1, chips: 1, tea: 1 };
type Counter = Record<string, number | null>;

const sure = (n: number | null): Counted => ({ n, chance: 0.95 });
const sumOf = (counter: Counter) => Object.values(counter).reduce<number>((sum, n) => sum + (n ?? 0), 0);
const lookAt = (counter: Counter, check: number, total: number | null = sumOf(counter), at = 0): Look => ({
  total: sure(total),
  products: Object.fromEntries(products.map(({ id }) => [id, sure(counter[id] === undefined ? 0 : counter[id])])),
  check,
  at,
});

/** A shop with a clock. Pictures arrive every 0.4 seconds and know the newest question, like in the app. */
class Shop {
  now = 1000;
  sale: Sale = newSale(1000);
  do(event: DistributiveOmit<Event, "now">) {
    this.sale = step(this.sale, { ...event, now: this.now } as Event, products);
    return this;
  }
  see(counter: Counter, times = 1, total?: number | null, check?: number) {
    for (let i = 0; i < times; i++) {
      this.now += 400;
      this.do({ type: "look", look: lookAt(counter, check ?? this.sale.check, total, this.now) });
    }
    return this;
  }
  enter(...ids: string[]) {
    for (const id of ids) this.do({ type: "set", id, qty: (this.sale.cart[id] ?? 0) + 1 });
    return this;
  }
  pay(camera = true) {
    return this.do({ type: "pay", camera });
  }
  wait(ms: number, camera = true) {
    this.now += ms;
    return this.do({ type: "tick", camera });
  }
  get notices() {
    return this.sale.phase.name === "warning" ? this.sale.phase.notices : [];
  }
  get level() {
    return this.sale.phase.name === "warning" ? this.sale.phase.level : this.sale.phase.name;
  }
}
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
const shop = () => new Shop();
const ready = () => shop().see(ALL, 3);

describe("steady counts", () => {
  const totals = (...all: [number | null, number][]) => all.map(([n, chance]): Look => ({ total: { n, chance }, products: {}, check: 1, at: 0 }));
  const total = (looks: Look[]) => steady(looks, (look) => look.total);

  test("needs the same number in 3 pictures in a row, each sure enough", () => {
    expect(total(totals([4, 0.9], [4, 0.9]))).toBe(null);
    expect(total(totals([4, 0.9], [4, 0.7], [4, 0.9]))).toBe(4);
    expect(total(totals([4, 0.9], [3, 0.9], [4, 0.9]))).toBe(null);
    expect(total(totals([4, 0.9], [4, 0.69], [4, 0.9]))).toBe(null);
  });
  test("'can't tell' is never a number", () => expect(total(totals([null, 1], [null, 1], [null, 1]))).toBe(null));
  test("remembers only the last pictures", () => {
    const looks = totals([1, 1], [2, 1], [3, 1], [4, 1]);
    expect(looks.reduce(remember, []).map((look) => look.total.n)).toEqual([2, 3, 4]);
  });
  test("an old answer that comes late doesn't push out the newer ones", () => {
    const [old, ...newer] = totals([3, 1], [4, 1], [4, 1], [4, 1]).map((look, i) => ({ ...look, at: i }));
    expect(total([...newer, old!].reduce(remember, []))).toBe(4);
  });
  test("the phone may slow down only when everything is steady", () => {
    const look = lookAt(ALL, 1);
    expect(isSteady([look, look, look])).toBe(true);
    expect(isSteady([look, look, lookAt({ ...ALL, cola: null }, 1)])).toBe(false);
    expect(isSteady([])).toBe(false);
  });
});

describe("the demo", () => {
  test("1. honest sale: green with the first fresh picture", () => {
    const s = ready().enter("cola", "water", "chips", "tea").pay();
    expect(s.level).toBe("checking");
    expect(s.see(ALL).sale.phase).toEqual({ name: "paid", matched: true });
    expect(s.sale.caught).toBe(null);
  });
  test("2. the cashier skips the cola: red after Pay, and one click fixes it", () => {
    const s = ready().enter("water", "chips", "tea").pay().see(ALL);
    expect(s.level).toBe("red");
    expect(s.notices).toEqual([{ type: "not_entered", id: "cola", n: 1, money: 12_000 }]);

    s.do({ type: "fix", notice: { type: "not_entered", id: "cola", n: 1, money: 12_000 } }).see(ALL);
    expect(s.sale).toMatchObject({ phase: { name: "paid", matched: true }, caught: "not_entered", answer: "fixed", moneySaved: 12_000 });
  });
  test("3. the cola is entered twice: red after Pay, and one click fixes it", () => {
    const s = ready().enter("cola", "cola", "water", "chips", "tea").pay().see(ALL);
    const notice = { type: "over", id: "cola", inRegister: 2, onCounter: 1 } as const;
    expect([s.level, s.notices]).toEqual(["red", [notice]]);

    s.do({ type: "fix", notice }).see(ALL);
    expect(s.sale).toMatchObject({ phase: { name: "paid", matched: true }, cart: ALL, caught: "over", answer: "fixed", moneySaved: 0 });
  });
  test("nothing is said about the register before Pay", () => {
    const s = ready();
    for (const id of ["cola", "cola", "cola", "water"]) expect(s.enter(id).see(ALL, 5).level).toBe("entering");
    expect(s.sale.caught).toBe(null);
  });
});

describe("the number on the counter", () => {
  const shown = (s: Shop) => shownTotal(s.sale);
  test("waits for the first steady count", () => expect([shown(shop()), shown(shop().see(ALL, 2)), shown(ready())]).toEqual([null, null, 4]));
  test("an old number doesn't stay when the AI can't decide between 7 and 8", () => {
    const wavers = shop().see({}, 3);
    expect(shown(wavers)).toBe(0);
    wavers.see(ALL, 1, 8).see(ALL, 1, 7);
    expect(shown(wavers)).toBe(0);
    wavers.see(ALL, 1, 8);
    expect(shown(wavers)).toBe(null);
  });
  test("new products are still being counted, but a picture that isn't clear is a problem", () => {
    const s = shop().see({}, 3).see({ cola: 1 }).see({ cola: 1, water: 1 }).see(ALL);
    expect([shown(s), isUnclear(s.sale)]).toEqual([null, false]);
    expect(isUnclear(s.see(ALL, 1, null).sale)).toBe(true);
    expect(isUnclear(shop().sale)).toBe(false);
  });
  test("doesn't flicker when a product is added or a hand passes", () => {
    const s = ready().see(ALL, 1, 5).see(ALL, 1, 5);
    expect(shown(s)).toBe(4);
    expect(shown(s.see(ALL, 1, 5))).toBe(5);
    expect(shown(s.see(ALL, 2, null))).toBe(5);
  });
});

describe("never green for a sale with a difference", () => {
  test("a picture from before Pay is not enough", () => {
    const s = ready().enter("cola", "water", "chips", "tea").pay();
    expect(s.see(ALL, 5, undefined, s.sale.check - 1).level).toBe("checking");
  });
  test("a skipped product that was bagged before Pay", () => {
    const s = ready().enter("water", "chips", "tea").see({ ...ALL, cola: 0 }, 3).pay().see({ ...ALL, cola: 0 });
    expect([s.level, s.notices]).toEqual(["amber", [{ type: "gone", was: 4, now: 3 }]]);
  });
  test("a hand hides the skipped product in the moment of Pay", () => {
    const s = ready().enter("water", "chips", "tea").pay().see({ ...ALL, cola: 0 }, 3);
    expect([s.level, s.notices]).toEqual(["amber", [{ type: "gone", was: 4, now: 3 }]]);
    expect(s.do({ type: "again" }).see(ALL, 3).notices).toEqual([{ type: "not_entered", id: "cola", n: 1, money: 12_000 }]);
  });
  test("one product entered and everything bagged", () => {
    const s = ready().enter("water").see({}, 3).pay().see({});
    expect(s.notices).toEqual([{ type: "gone", was: 4, now: 0 }]);
  });
  test("no camera, or it's gone while checking", () => {
    expect(ready().enter("cola").pay(false).notices).toEqual([{ type: "no_camera" }]);
    expect(ready().enter("cola").pay().wait(500, false).notices).toEqual([{ type: "no_camera" }]);
  });
  test("no fresh picture in time, or it isn't clear", () => {
    const s = ready().enter("cola").pay().wait(RULES.payMs - 1);
    expect(s.level).toBe("checking");
    expect([s.wait(1).level, s.notices]).toEqual(["amber", [{ type: "no_answer" }]]);
    expect(ready().enter("cola", "water", "chips", "tea").pay().see(ALL, 4, null).wait(RULES.payMs).notices).toEqual([{ type: "unsure" }]);
  });
  test("nothing was ever counted", () => expect(shop().enter("cola").pay().wait(RULES.payMs).level).toBe("amber"));
  test("a product from outside the list", () => expect(shop().see({ cola: 1 }, 3, 2).enter("cola").pay().see({ cola: 1 }, 1, 2).notices).toEqual([{ type: "unknown", n: 1 }]));
  test("keeping a warning is saved and isn't green", () => {
    const s = ready().enter("water", "chips", "tea").pay().see(ALL).do({ type: "keep" });
    expect(s.sale).toMatchObject({ phase: { name: "paid", matched: false }, caught: "not_entered", answer: "kept", moneySaved: 0 });
  });
});

describe("never blames an honest cashier", () => {
  test("a product is entered before the camera has seen it", () => {
    const s = shop().see({ cola: 1 }, 3).enter("cola", "water").see({ cola: 1, water: 1 }, 3).pay().see({ cola: 1, water: 1 });
    expect(s.sale).toMatchObject({ phase: { name: "paid", matched: true }, caught: null });
  });
  test("everything is entered before the first count", () => {
    const s = shop().enter("cola", "water", "chips", "tea").pay().see(ALL, 2);
    expect(s.level).toBe("checking");
    expect(s.see(ALL).sale.phase).toEqual({ name: "paid", matched: true });
  });
  test("a hand hides a product at Pay, and then it's back", () => {
    const s = ready().enter("cola", "water", "chips", "tea").pay().see({ ...ALL, cola: 0 }).see(ALL, 3);
    expect(s.sale.phase).toEqual({ name: "paid", matched: true });
  });
  test("the AI takes the tea for water: amber, not red", () => {
    const mixed = { cola: 1, water: 2, chips: 1 };
    const s = shop().see(mixed, 3).enter("cola", "water", "chips").pay().see(mixed, 1);
    expect(s.level).toBe("red");
    const t = shop().see(mixed, 3).enter("cola", "water", "chips", "tea").pay().see(mixed);
    expect([t.level, t.notices]).toEqual(["amber", [{ type: "mixed", entered: ["tea"], seen: ["water"] }]]);
  });
  test("the AI imagines a product that isn't there", () => {
    const s = shop().see({ cola: 1, water: 1, tea: 1 }, 3, 2).enter("cola", "water").pay().see({ cola: 1, water: 1, tea: 1 }, 1, 2);
    expect(s.sale.phase).toEqual({ name: "paid", matched: true });
  });
  test("one product flickers that nobody entered", () => {
    const s = shop().see({ cola: 1, water: 1, tea: null }, 3, 2).enter("cola", "water").pay().see({ cola: 1, water: 1, tea: null }, 1, 2);
    expect(s.sale.phase).toEqual({ name: "paid", matched: true });
  });
  test("the AI doesn't recognise an entered product", () => {
    const s = shop().see({ cola: 1 }, 3, 2).enter("cola", "water").pay().see({ cola: 1 }, 1, 2);
    expect([s.level, s.notices]).toEqual(["amber", [{ type: "not_recognised" }]]);
  });
  test("two things from outside the list, and two colas in the register", () => {
    const s = shop().see({}, 3, 2).enter("cola", "cola").pay().see({}, 1, 2);
    expect([s.level, s.notices]).toEqual(["amber", [{ type: "not_recognised" }]]);
  });
  test("the total is clear, but the AI can't decide if it's a cola", () => {
    const s = shop().see({ cola: null }, 3, 1).enter("cola").pay().see({ cola: null }, 3, 1);
    expect(s.level).toBe("checking");
    expect([s.wait(RULES.payMs).level, s.notices]).toEqual(["amber", [{ type: "not_recognised" }]]);
  });
  test("the cashier can correct the sale during a warning, and Pay checks again", () => {
    const s = ready().enter("water", "chips", "tea").pay().see(ALL).enter("cola");
    expect(s.level).toBe("entering");
    expect(s.pay().see(ALL).sale.phase).toEqual({ name: "paid", matched: true });
  });
  test("removing the only product leaves nothing to check", () => {
    const s = shop().see({}, 3).enter("cola").pay().see({});
    expect(s.notices).toEqual([{ type: "over", id: "cola", inRegister: 1, onCounter: 0 }]);
    expect(s.do({ type: "fix", notice: { type: "over", id: "cola", inRegister: 1, onCounter: 0 } }).sale).toMatchObject({ phase: { name: "entering" }, cart: {} });
  });
});

describe("from one sale to the next", () => {
  const paid = () => ready().enter("cola", "water", "chips", "tea").pay().see(ALL);

  test("an empty counter starts a new sale", () => {
    const s = paid().see({ cola: 1 }, 3);
    expect(s.sale.phase.name).toBe("paid");
    expect(s.see({}, 3).sale).toMatchObject({ phase: { name: "entering" }, cart: {}, total: null });
  });
  test("late pictures of the last customer don't count", () => {
    const s = paid();
    const old = s.sale.check;
    s.do({ type: "new" });
    expect(s.see(ALL, 5, undefined, old).sale.total).toBe(null);
  });
  test("the same products on the counter: one new picture is enough for the next sale", () => {
    const s = paid().do({ type: "new" });
    expect(s.sale.total).toBe(null);
    expect(s.see(ALL).sale.total).toEqual({ now: 4, max: 4 });
    expect(s.enter("water", "chips", "tea").pay().see(ALL).notices).toEqual([{ type: "not_entered", id: "cola", n: 1, money: 12_000 }]);
  });
  test("other products on the counter: the next sale counts from the beginning", () => {
    const s = paid().do({ type: "new" }).see({ cola: 1 }, 2);
    expect(s.sale.total).toBe(null);
    expect(s.see({ cola: 1 }).sale.total).toEqual({ now: 1, max: 1 });
  });
  test("a customer who leaves without buying doesn't disturb the next one", () => {
    const s = ready().see({}, 3).see({ cola: 1 }, 3).enter("cola").pay().see({ cola: 1 });
    expect(s.sale.phase).toEqual({ name: "paid", matched: true });
  });
  test("the cart can't change after the payment, and an empty cart can't be paid", () => {
    expect(paid().enter("cola").sale.cart.cola).toBe(1);
    expect(ready().pay().level).toBe("entering");
  });
  test("changing the cart during the check stops the check", () => expect(ready().enter("cola").pay().enter("water").level).toBe("entering"));
  test("questions to the camera always get a higher number", () => {
    const s = ready().enter("cola");
    const checks = [s.sale.check];
    for (const event of [{ type: "pay", camera: true }, { type: "set", id: "cola", qty: 1 }, { type: "pay", camera: true }, { type: "new" }] as const) checks.push(s.do(event).sale.check);
    expect(checks).toEqual([...checks].sort((a, b) => a - b));
    expect(new Set(checks).size).toBe(4);
  });
});
