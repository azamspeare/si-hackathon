import { describe, expect, test } from "vitest";
import { follow, isSame, measure } from "../src/client/scene.ts";

/** Products on a counter: left, top, width, height, light. */
type Thing = [number, number, number, number, number];
const THINGS: Thing[] = [
  [20, 30, 25, 40, 60],
  [60, 40, 30, 20, 120],
  [40, 100, 35, 30, 90],
];

function scene(things: Thing[], { x = 0, y = 0, brighter = 0 } = {}) {
  const [width, height] = [112, 160];
  const data = new Uint8ClampedArray(width * height * 4);
  // The same noise every time, a little different in every picture, like in a dark room.
  let seed = 1 + x * 7 + y * 13 + brighter;
  for (let i = 0; i < width * height; i++) {
    const [column, row] = [(i % width) - x, Math.floor(i / width) - y];
    const thing = things.findLast(([left, top, w, h]) => column >= left && column < left + w && row >= top && row < top + h);
    seed = (seed * 48271) % 2147483647;
    data[i * 4 + 1] = (thing?.[4] ?? 180) + brighter + (seed % 13) - 6;
  }
  return measure({ data, width, height }).scene;
}

describe("a moving phone", () => {
  const before = scene(THINGS);

  test("is followed to the pixel, also when the light changes", () => {
    expect(follow(scene(THINGS), before)).toEqual({ x: 0, y: 0 });
    expect(follow(scene(THINGS, { x: 4, y: -5 }), before)).toEqual({ x: 4, y: -5 });
    expect(follow(scene(THINGS, { x: -3, y: 2, brighter: 25 }), before)).toEqual({ x: -3, y: 2 });
  });

  test("is followed step by step, but not when too much has left the picture", () => {
    const near = follow(scene(THINGS, { x: 5, y: 5 }), before)!;
    expect(follow(scene(THINGS, { x: 10, y: 11 }), before, near)).toEqual({ x: 10, y: 11 });
    expect(follow(scene(THINGS, { x: 10, y: 11 }), before)).toBeNull();
    expect(follow(scene(THINGS, { x: 22, y: 0 }), before, { x: 16, y: 0 })).toBeNull();
  });

  test("shows the same scene, so nothing new is asked", () => {
    expect(isSame(scene(THINGS, { x: 4, y: 3 }), before)).toBe(true);
    expect(isSame(scene(THINGS), null)).toBe(false);
  });
});

describe("another scene", () => {
  const before = scene(THINGS);

  test.each([
    ["a product is gone", THINGS.slice(1)],
    ["a product came", [...THINGS, [80, 110, 20, 25, 60] as Thing]],
    ["one product moved and the others didn't", [...THINGS.slice(1), [20, 4, 25, 40, 60] as Thing]],
    ["a hand is in the picture", [...THINGS, [0, 60, 90, 25, 150] as Thing]],
    ["an empty counter", []],
  ])("%s, with a still phone and with a moving one", (_, things) => {
    for (const how of [{}, { x: 4, y: 3 }, { x: -5, y: 2, brighter: 20 }]) {
      expect(follow(scene(things, how), before)).toBeNull();
      expect(isSame(scene(things, how), before)).toBe(false);
    }
  });

  test("a picture of another size, for example when the phone was turned", () => {
    const turned = measure({ data: new Uint8ClampedArray(160 * 112 * 4), width: 160, height: 112 }).scene;
    expect(follow(turned, before)).toBeNull();
    expect(isSame(turned, before)).toBe(false);
  });
});
