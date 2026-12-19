import { describe, expect, test } from "vitest";
import {
  addLook, decide, isChecking, isPackageClosed, isTicked, isUrgent, type Item, type Memory, newMemory, type Place, reopen, setByHand, toFind,
} from "../src/shared/decide.ts";

const item = (name: string, qty = 1): Item => ({ name, looks: "", qty });
const burgerAndSauce = [item("burger"), item("sauce")];

/** One picture. A number is the chance to see at least one, a list is for at least 1, 2, ... */
const look = (pack: "open" | "closed" | "none", ...seen: (number | number[])[]) => ({
  seen: seen.map((p) => (typeof p === "number" ? [p] : p)),
  open: pack === "open" ? 0.95 : 0.02,
  closed: pack === "closed" ? 0.95 : 0.02,
  at: seen.map((): Place => [0.5, 0.5]),
});

const show = (memory: Memory, pictures: number, ...args: Parameters<typeof look>) =>
  Array.from({ length: pictures }).reduce<Memory>((m) => addLook(m, look(...args)), memory);

describe("the result", () => {
  test("everything was seen and the package is closed: good", () => {
    let m = show(newMemory(burgerAndSauce), 4, "open", 0.95, 0.9);
    expect(isPackageClosed(m)).toBe(false);
    m = show(m, 3, "closed", 0.02, 0.03);
    expect(isPackageClosed(m)).toBe(true);
    expect(decide(m)).toEqual({ result: "good", states: ["packed", "packed"] });
  });

  test("one item was never seen: missing", () => {
    const m = show(show(newMemory(burgerAndSauce), 4, "open", 0.95, 0.05), 3, "closed", 0, 0);
    expect(decide(m)).toEqual({ result: "missing", states: ["packed", "missing"] });
  });

  test("an item is still on the table when the package closes: missing, even if it was ticked", () => {
    const m = show(show(newMemory(burgerAndSauce), 4, "open", 0.95, 0.95), 3, "closed", 0.02, 0.93);
    expect(isTicked(m, 1)).toBe(true);
    expect(decide(m)).toEqual({ result: "missing", states: ["packed", "outside"] });
  });

  test("an item that may still be on the table is never green", () => {
    const m = show(show(newMemory(burgerAndSauce), 4, "open", 0.95, 0.95), 3, "closed", 0.02, 0.6);
    expect(decide(m)).toEqual({ result: "check", states: ["packed", "check"] });
  });

  test("an item seen earlier and now in the package stays packed", () => {
    let m = show(newMemory(burgerAndSauce), 3, "open", 0.95, 0.9);
    m = show(m, 20, "open", 0.01, 0.01);
    m = show(m, 3, "closed", 0, 0);
    expect(decide(m).result).toBe("good");
  });

  test("two ordered but one seen: check by hand", () => {
    const two = [item("burger", 2)];
    const m = show(show(newMemory(two), 5, "open", [0.95, 0.1]), 3, "closed", [0, 0]);
    expect(decide(m)).toEqual({ result: "check", states: ["check"] });
  });

  test("the same burger in different pictures is never counted twice", () => {
    let m = newMemory([item("burger", 2)]);
    for (let i = 0; i < 5; i++) m = show(show(m, 3, "open", [0.95, 0.05]), 3, "open", [0, 0]);
    expect(m.best).toEqual([1]);
  });

  test("not sure if one or two, but sure there is at least one: one is accepted", () => {
    const m = show(newMemory([item("burger", 2)]), 3, "open", [0.9, 0.45]);
    expect(m.best).toEqual([1]);
  });

  test("an unclear item: check by hand", () => {
    const m = show(show(newMemory(burgerAndSauce), 4, "open", 0.95, 0.6), 3, "closed", 0, 0);
    expect(decide(m)).toEqual({ result: "check", states: ["packed", "check"] });
  });

  test("one strange answer never ticks an item", () => {
    let m = show(newMemory(burgerAndSauce), 4, "open", 0.95, 0.02);
    m = show(m, 1, "open", 0.95, 0.99);
    m = show(m, 4, "open", 0.95, 0.02);
    m = show(m, 3, "closed", 0, 0);
    expect(decide(m)).toEqual({ result: "missing", states: ["packed", "missing"] });
  });

  test("2 pictures are enough only when the AI has almost no doubt", () => {
    expect(isTicked(show(newMemory(burgerAndSauce), 1, "open", 0, 0.99), 1)).toBe(false);
    expect(isTicked(show(newMemory(burgerAndSauce), 2, "open", 0, 0.96), 1)).toBe(true);
    expect(isTicked(show(newMemory(burgerAndSauce), 2, "open", 0, 0.9), 1)).toBe(false);
    expect(isTicked(show(newMemory(burgerAndSauce), 3, "open", 0, 0.9), 1)).toBe(true);
    const apart = show(show(show(newMemory(burgerAndSauce), 1, "open", 0, 0.99), 1, "open", 0, 0.02), 1, "open", 0, 0.99);
    expect(isTicked(apart, 1)).toBe(false);
  });

  test("missing and unsure together: missing wins", () => {
    const three = [...burgerAndSauce, item("cola")];
    const m = show(show(newMemory(three), 4, "open", 0.95, 0.6, 0.01), 3, "closed", 0, 0, 0);
    expect(decide(m)).toEqual({ result: "missing", states: ["packed", "check", "missing"] });
  });

  test("a break in the internet: what wasn't seen must be checked, not missing", () => {
    const m = { ...show(show(newMemory(burgerAndSauce), 4, "open", 0.95, 0.02), 3, "closed", 0, 0), blind: true };
    expect(decide(m)).toEqual({ result: "check", states: ["packed", "check"] });
  });

  test("fewer than 5 pictures: the order wasn't seen", () => {
    expect(decide(show(newMemory(burgerAndSauce), 4, "open", 0.95, 0.95)).result).toBe("unseen");
    expect(decide(newMemory(burgerAndSauce)).result).toBe("unseen");
  });
});

describe("the package", () => {
  test("a package that was never seen open doesn't end the check", () => {
    expect(isPackageClosed(show(newMemory(burgerAndSauce), 10, "closed", 0, 0))).toBe(false);
  });

  test("one strange picture doesn't end the check", () => {
    const m = show(show(newMemory(burgerAndSauce), 4, "open", 0, 0), 2, "closed", 0, 0);
    expect(isPackageClosed(m)).toBe(false);
    expect(isPackageClosed(show(m, 1, "open", 0, 0))).toBe(false);
  });

  test("2 pictures never end the check, even without doubt: a hand that folds the bag looks like a closed bag", () => {
    const sure = { ...look("closed", 0, 0), closed: 0.99 };
    const m = addLook(addLook(show(newMemory(burgerAndSauce), 4, "open", 0, 0), sure), sure);
    expect(isPackageClosed(m)).toBe(false);
    expect(isPackageClosed(addLook(m, sure))).toBe(true);
  });

  test("camera closed by the button with an item in view: check by hand", () => {
    const m = show(newMemory(burgerAndSauce), 6, "open", 0.95, 0.95);
    expect(decide(m)).toEqual({ result: "check", states: ["check", "check"] });
  });

  test("camera closed by the button and nothing in view: good", () => {
    const m = show(show(newMemory(burgerAndSauce), 4, "none", 0.95, 0.95), 3, "none", 0, 0);
    expect(decide(m).result).toBe("good");
  });
});

describe("while watching", () => {
  const calm = show(newMemory([item("burger", 2), item("sauce")]), 4, "open", [0.02, 0], 0.02);

  test("a seen item is checked first, then ticked", () => {
    const first = show(calm, 1, "open", [0.02, 0], 0.97);
    expect([isChecking(first, 1), isTicked(first, 1)]).toEqual([true, false]);
    const second = show(first, 1, "open", [0.02, 0], 0.97);
    expect([isChecking(second, 1), isTicked(second, 1)]).toEqual([false, true]);
  });

  test("one of two is ticked off: only a second one is worth checking", () => {
    const one = show(calm, 3, "open", [0.95, 0.02], 0);
    expect(isChecking(one, 0)).toBe(false);
    expect(isChecking(show(one, 1, "open", [0.95, 0.7], 0), 0)).toBe(true);
  });

  test("the label follows an item until its tick, then stays", () => {
    const at = (m: Memory, x: number, p: number) => addLook(m, { ...look("open", [0, 0], p), at: [null, [x, 0.5]] });
    let m = at(calm, 0.2, 0.9);
    expect(m.place).toEqual([null, [0.2, 0.5]]);
    expect(at(m, 0.3, 0.1).place[1]).toBe(null);
    m = at(at(m, 0.3, 0.9), 0.4, 0.9);
    expect([isTicked(m, 1), m.place[1]]).toEqual([true, [0.4, 0.5]]);
    expect(at(m, 0.8, 0.9).place[1]).toEqual([0.4, 0.5]);
    expect(reopen(m).place).toEqual([null, null]);
  });

  test("asks for the place until a ticked item has its label", () => {
    const none = { ...look("open", [0, 0], 0.97), at: [null, null] };
    expect(toFind(calm)).toEqual([]);
    const ticked = addLook(addLook(calm, none), none);
    expect([isTicked(ticked, 1), toFind(ticked)]).toEqual([true, [1]]);
    const found = addLook(ticked, { ...none, at: [null, [0.3, 0.4]] });
    expect([found.place[1], toFind(found)]).toEqual([[0.3, 0.4], []]);
  });

  test("hurries only while something needs proof", () => {
    expect(isUrgent(newMemory(burgerAndSauce))).toBe(true);
    expect(isUrgent(calm)).toBe(false);
    expect(isUrgent(show(calm, 1, "open", [0.02, 0], 0.6))).toBe(true);
    expect(isUrgent(show(calm, 1, "closed", [0.02, 0], 0.02))).toBe(true);
  });
});

describe("by hand", () => {
  test("a tick by hand is enough, also without pictures", () => {
    const m = setByHand(setByHand(newMemory(burgerAndSauce), 0, true), 1, true);
    expect(decide(m).result).toBe("good");
  });

  test("a tick by hand wins over the AI, in both directions", () => {
    const m = show(show(newMemory(burgerAndSauce), 4, "open", 0.95, 0.95), 3, "closed", 0, 0.95);
    expect(decide(setByHand(m, 1, true)).result).toBe("good");
    expect(decide(setByHand(m, 0, false)).states[0]).toBe("missing");
  });
});

describe("opening the camera again", () => {
  const first = show(show(newMemory(burgerAndSauce), 4, "open", 0.95, 0.95), 3, "closed", 0, 0.95);

  test("keeps packed items, and unticks the one left on the table", () => {
    const m = reopen(first);
    expect([isTicked(m, 0), isTicked(m, 1)]).toEqual([true, false]);
  });

  test("the package is still closed at first, and that doesn't end the check", () => {
    expect(isPackageClosed(show(reopen(first), 10, "closed", 0, 0.95))).toBe(false);
  });

  test("adding the missing item gives green", () => {
    let m = show(reopen(first), 3, "closed", 0, 0.95);
    m = show(m, 4, "open", 0, 0.95);
    m = show(m, 4, "closed", 0, 0);
    expect(isPackageClosed(m)).toBe(true);
    expect(decide(m).result).toBe("good");
  });
});
