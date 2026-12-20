import { describe, expect, test } from "vitest";
import { type Counted, counterOf, type Look, sureOf, totalOf } from "../src/shared/count.ts";
import { type Event, newSale, type Sale, step } from "../src/shared/sale.ts";

const products = [
  { id: "cola", name: "Cola", price: 12_000 },
  { id: "water", name: "Water", price: 5_000 },
  { id: "chips", name: "Chips", price: 15_000 },
  { id: "tea", name: "Tea", price: 22_000 },
];
const ALL = { cola: 1, water: 1, chips: 1, tea: 1 };
type OnCounter = Record<string, number | null>;

const sure = (n: number | null): Counted => ({ n, chance: 0.95 });
const counted = (n: number | null): Counted => (n === null ? { n: 1, chance: 0.5 } : sure(n));
const sumOf = (counter: OnCounter) => Object.values(counter).reduce<number>((sum, n) => sum + (n ?? 0), 0);

/** A shop. `count` is a tap on "Done". null means that the AI isn't sure. `things` is everything that lies there, also a cup. */
class Shop {
  sale: Sale = newSale(1000);
  clock = 0;
  do(event: Event) {
    this.sale = step(this.sale, event, products);
    return this;
  }
  count(onCounter: OnCounter, things: number | null = sumOf(onCounter), check = this.sale.check) {
    const seen = products.map(({ id }) => [id, counted(onCounter[id] === undefined ? 0 : onCounter[id]!)]);
    const counter = counterOf({ total: counted(things), products: Object.fromEntries(seen), check, at: ++this.clock });
    if (!counter) throw new Error("The phone says: try again");
    return this.do({ type: "counted", check, counter });
  }
  enter(...ids: string[]) {
    for (const id of ids) this.do({ type: "set", id, qty: (this.sale.cart[id] ?? 0) + 1 });
    return this;
  }
  pay = () => this.do({ type: "pay" });
  again = () => this.do({ type: "again" });
  back = () => this.do({ type: "back" });
  get notices() {
    return this.sale.phase.name === "warning" ? this.sale.phase.notices : [];
  }
  get level() {
    return this.sale.phase.name === "warning" ? this.sale.phase.level : this.sale.phase.name;
  }
}
const shop = () => new Shop();
const ready = () => shop().count(ALL);
const GREEN = { name: "paid", matched: true };

describe("the saved count", () => {
  const look = (total: Counted, products: Look["products"] = {}): Look => ({ total, products, check: 1, at: 9 });

  test("a number counts only when the AI is sure enough", () => {
    expect([sureOf({ n: 4, chance: 0.7 }), sureOf({ n: 4, chance: 0.69 }), sureOf({ n: null, chance: 1 }), sureOf({ n: 0, chance: 1 })]).toEqual([4, null, null, 0]);
  });
  test("keeps the total and every product, and says which ones aren't sure", () => {
    expect(counterOf(look(sure(2), { cola: sure(1), tea: { n: 1, chance: 0.5 } }))).toEqual({ total: 2, products: { cola: 1, tea: null }, others: false, at: 9 });
  });

  // Real answers from 20 December 2026 to pictures of a cola, a Mars bar and an Orbit, next to a paper cup and an open candy.
  const cola = { n: 1, chance: 0.97 };
  const three = { cola, chocolate: { n: 1, chance: 0.97 }, orbit: { n: 1, chance: 0.94 }, tea: { n: 0, chance: 0.95 } };
  test.each([
    ["is sure that the cup is a product", { n: 4, chance: 0.9 }],
    ["can't decide about the cup", { n: 4, chance: 0.52 }],
    ["can't count everything", { n: null, chance: 0.9 }],
  ])("only products from the list count, also when the AI %s", (_, total) => {
    expect(counterOf(look(total, three))).toMatchObject({ total: 3, others: true });
  });
  test("without other things the total is confirmed", () => expect(counterOf(look({ n: 3, chance: 0.99 }, three))).toMatchObject({ total: 3, others: false }));
  test("more products than things: the AI saw one of them twice", () => expect(counterOf(look(sure(2), three))).toMatchObject({ total: 2, others: false }));
  test("more than nine products", () => {
    const many = Object.fromEntries(["a", "b", "c", "d"].map((id) => [id, sure(3)]));
    expect(counterOf(look(sure(null), many))).toMatchObject({ total: 12 });
  });

  test("with nothing from the list there is nothing to save, but the AI is sure", () => {
    const none = { cola: sure(0), tea: sure(0) };
    for (const total of [sure(0), sure(2), { n: 1, chance: 0.5 }]) expect([counterOf(look(total, none)), totalOf(look(total, none))]).toEqual([null, 0]);
  });
  test("when a product isn't clear and the total isn't either, the phone must try again", () => {
    const doubt = { cola, tea: { n: 1, chance: 0.5 } };
    for (const total of [sure(null), { n: 2, chance: 0.6 }]) expect([counterOf(look(total, doubt)), totalOf(look(total, doubt))]).toEqual([null, null]);
  });
});

describe("the demo", () => {
  test("1. honest sale: green at once", () => {
    expect(ready().enter("cola", "water", "chips", "tea").pay().sale).toMatchObject({ phase: GREEN, caught: null });
  });
  test("2. the cashier skips the cola: red after Pay, and one click fixes it", () => {
    const s = ready().enter("water", "chips", "tea").pay();
    const notice = { type: "not_entered", id: "cola", n: 1, money: 12_000 } as const;
    expect([s.level, s.notices]).toEqual(["red", [notice]]);
    expect(s.do({ type: "fix", notice }).sale).toMatchObject({ phase: GREEN, caught: "not_entered", answer: "fixed", moneySaved: 12_000 });
  });
  test("3. the cola is entered twice: red after Pay, and one click fixes it", () => {
    const s = ready().enter("cola", "cola", "water", "chips", "tea").pay();
    const notice = { type: "over", id: "cola", inRegister: 2, onCounter: 1 } as const;
    expect([s.level, s.notices]).toEqual(["red", [notice]]);
    expect(s.do({ type: "fix", notice }).sale).toMatchObject({ phase: GREEN, cart: ALL, caught: "over", answer: "fixed", moneySaved: 0 });
  });
  test("nothing is said about the register before Pay", () => {
    const s = ready();
    for (const id of ["cola", "cola", "cola", "water"]) expect(s.enter(id).level).toBe("entering");
    expect(s.sale.caught).toBe(null);
  });
});

describe("never green for a sale with a difference", () => {
  test("Pay before Done: says what to do, and the count brings the result at once", () => {
    const s = shop().enter("water", "chips", "tea").pay();
    expect([s.level, s.notices]).toEqual(["amber", [{ type: "not_counted" }]]);
    expect(s.count(ALL).notices).toEqual([{ type: "not_entered", id: "cola", n: 1, money: 12_000 }]);
    expect(shop().enter("cola").pay().count({ cola: 1 }).sale.phase).toEqual(GREEN);
  });
  test("a count for an older question doesn't count", () => {
    const s = ready().do({ type: "new" });
    expect(s.count(ALL, 4, s.sale.check - 1).sale.counter).toBe(null);
  });
  test("keeping a warning is saved and isn't green", () => {
    const skipped = ready().enter("water", "chips", "tea").pay().do({ type: "keep" });
    expect(skipped.sale).toMatchObject({ phase: { name: "paid", matched: false }, caught: "not_entered", answer: "kept", moneySaved: 0 });
    const uncounted = shop().enter("cola").pay().do({ type: "keep" });
    expect(uncounted.sale).toMatchObject({ phase: { name: "paid", matched: false }, caught: "unsure", answer: "kept" });
  });
});

describe("things from outside the list", () => {
  const notEntered = { type: "not_entered", id: "water", n: 1, money: 5_000 };
  const over = { type: "over", id: "cola", inRegister: 2, onCounter: 1 };
  test.each([
    ["a cup", 3],
    ["maybe a cup", null],
  ])("%s doesn't matter", (_, things) => {
    const s = () => shop().count({ cola: 1, water: 1 }, things);
    expect(s().enter("cola", "water").pay().sale).toMatchObject({ phase: GREEN, caught: null });
    expect(s().enter("cola").pay().sale.phase).toEqual({ name: "warning", level: "red", notices: [notEntered] });
    // Maybe the other thing is a second cola that the AI didn't recognise. So it says what differs, but blames nobody.
    expect(s().enter("cola", "cola", "water").pay().sale).toMatchObject({ phase: { name: "warning", level: "amber", notices: [over] }, caught: "unsure" });
  });
});

describe("never blames an honest cashier", () => {
  test("everything is entered before the count", () => expect(shop().enter("cola", "water", "chips", "tea").count(ALL).pay().sale).toMatchObject({ phase: GREEN, caught: null }));
  test("the AI takes the tea for water: amber, not red", () => {
    const mixed = { cola: 1, water: 2, chips: 1 };
    expect(shop().count(mixed).enter("cola", "water", "chips").pay().level).toBe("red");
    const s = shop().count(mixed).enter("cola", "water", "chips", "tea").pay();
    expect([s.level, s.notices]).toEqual(["amber", [{ type: "mixed", entered: ["tea"], seen: ["water"] }]]);
  });
  test("the AI imagines a product that isn't there", () => expect(shop().count({ cola: 1, water: 1, tea: 1 }, 2).enter("cola", "water").pay().sale.phase).toEqual(GREEN));
  test("the AI doubts a product that nobody entered, but the rest makes up the total", () => {
    expect(shop().count({ cola: 1, water: 1, tea: null }, 2).enter("cola", "water").pay().sale.phase).toEqual(GREEN);
  });
  test.each([
    ["the AI isn't sure about an entered product", { cola: null }, 1, ["cola"]],
    ["the AI isn't sure if the last product is tea", { cola: 1, tea: null }, 2, ["cola"]],
  ])("%s: amber", (_, onCounter: OnCounter, total, entered) => {
    const s = shop().count(onCounter, total).enter(...entered).pay();
    expect([s.level, s.notices]).toEqual(["amber", [{ type: "not_recognised" }]]);
  });
  test("the AI doesn't recognise an entered product: amber, and it says which one", () => {
    const s = shop().count({ cola: 1 }, 2).enter("cola", "water").pay();
    expect([s.level, s.notices]).toEqual(["amber", [{ type: "over", id: "water", inRegister: 1, onCounter: 0 }]]);
  });
  test("removing the only product leaves nothing to compare", () => {
    const s = shop().count({ tea: 1 }).enter("cola").pay().do({ type: "fix", notice: { type: "over", id: "cola", inRegister: 1, onCounter: 0 } });
    expect(s.sale).toMatchObject({ phase: { name: "entering" }, cart: {} });
  });
});

describe("going back from a warning", () => {
  test("keeps the register and the count, and Pay compares again at once", () => {
    // Chocolate was entered twice instead of Orbit in the first real test.
    const s = ready().enter("cola", "cola", "water", "chips").pay();
    expect(s.notices).toEqual([{ type: "mixed", entered: ["cola"], seen: ["tea"] }]);
    const { cart, counter, check } = s.sale;
    expect(s.back().sale).toMatchObject({ phase: { name: "entering" }, cart, counter, check });
    expect(s.pay().level).toBe("amber");
    expect(s.back().do({ type: "set", id: "cola", qty: 1 }).enter("tea").pay().sale.phase).toEqual(GREEN);
  });
  test("a correction by hand after a red warning is a caught mistake", () => {
    expect(ready().enter("water", "chips", "tea").pay().back().enter("cola").pay().sale).toMatchObject({ phase: GREEN, caught: "not_entered", answer: "fixed" });
    // Also without Back, because the products under the warning can still be clicked.
    expect(ready().enter("water", "chips", "tea").pay().enter("cola").pay().sale).toMatchObject({ phase: GREEN, answer: "fixed" });
  });
  test("but not after an amber one, or when a new count took the warning back", () => {
    expect(shop().enter("cola").pay().back().enter("water").count({ cola: 1, water: 1 }).pay().sale).toMatchObject({ phase: GREEN, caught: "unsure", answer: null });
    expect(ready().enter("cola").pay().again().count({ cola: 1, water: 1 }).enter("water").pay().sale).toMatchObject({ phase: GREEN, answer: "again" });
  });
  test("before Done: the phone isn't disturbed", () => {
    const s = shop().enter("cola").pay();
    const { check } = s.sale;
    expect(s.back().sale).toMatchObject({ phase: { name: "entering" }, check, cart: { cola: 1 } });
  });
  test("only a warning has a way back", () => {
    const paid = ready().enter("cola", "water", "chips", "tea").pay();
    expect(paid.back().sale.phase).toEqual(GREEN);
  });
});

describe("counting again", () => {
  test("from the laptop: a new question to the phone, and the old count is gone", () => {
    const s = ready().enter("water", "chips", "tea").pay();
    const before = s.sale.check;
    expect(s.again().sale).toMatchObject({ phase: { name: "entering" }, counter: null, check: before + 1, cart: { water: 1 } });
    expect(s.count({ water: 1, chips: 1, tea: 1 }).pay().sale).toMatchObject({ phase: GREEN, answer: "again" });
  });
  test("from the phone: the warning goes away, and the cart stays", () => {
    const s = ready().enter("cola").pay().do({ type: "counted", check: 1000, counter: null });
    expect(s.sale).toMatchObject({ phase: { name: "entering" }, counter: null, cart: { cola: 1 } });
  });
  test("a new count during a warning brings a new result, also when its first message got lost", () => {
    expect(ready().enter("cola").pay().count({ cola: 1 }).sale.phase).toEqual(GREEN);
  });
  test("the phone repeats its count after a broken connection: nothing changes", () => {
    const s = ready().enter("cola").pay();
    const before = s.sale;
    expect(s.do({ type: "counted", check: 1000, counter: before.counter }).sale).toBe(before);
  });
});

describe("from one sale to the next", () => {
  const paid = () => ready().enter("cola", "water", "chips", "tea").pay();

  test("New sale empties everything and asks the phone for a new count", () => {
    const s = paid();
    expect(s.do({ type: "new" }).sale).toEqual(newSale(1001));
  });
  test("when the phone starts to count again after the payment, that's the next customer", () => {
    const s = paid().do({ type: "counted", check: 1000, counter: null });
    expect(s.sale).toEqual(newSale(1000));
    expect(s.count({ cola: 1 }).enter("cola").pay().sale.phase).toEqual(GREEN);
    expect(paid().count({ tea: 1 }).sale).toMatchObject({ phase: { name: "entering" }, cart: {}, counter: { total: 1 } });
  });
  test("the cart can't change after the payment, and an empty cart can't be paid", () => {
    expect(paid().enter("cola").sale.cart.cola).toBe(1);
    expect(ready().pay().level).toBe("entering");
  });
});
