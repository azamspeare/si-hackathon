/** Compares what the camera sees now with what it saw before, without any AI. */

const GRID = 12;
/** One part of the picture must change this much (of 255) before it's another scene. */
const MUCH = 18;

/** A small grey picture. `cells` is the average light in each of 12 x 12 parts. */
export interface Scene {
  light: Uint8Array;
  width: number;
  height: number;
  cells: number[];
}

/** How far a scene moved, in pixels of the small picture. */
export interface Shift {
  x: number;
  y: number;
}

/** Looks at the green channel. Blur makes neighbouring pixels similar, so sharpness adds up their differences. */
export function measure({ data, width, height }: { data: ArrayLike<number>; width: number; height: number }): { sharpness: number; scene: Scene } {
  const light = new Uint8Array(width * height);
  for (let i = 0; i < light.length; i++) light[i] = data[i * 4 + 1]!;

  const cells = new Array<number>(GRID * GRID).fill(0);
  let sharpness = 0;
  for (let y = 0; y < height - 1; y++) {
    for (let x = 0; x < width - 1; x++) {
      const i = y * width + x;
      sharpness += (light[i]! - light[i + 1]!) ** 2 + (light[i]! - light[i + width]!) ** 2;
      cells[cellOf(x, y, width, height)]! += light[i]!;
    }
  }
  return { sharpness, scene: { light, width, height, cells: cells.map((sum) => (sum * GRID * GRID) / (width * height)) } };
}

const cellOf = (x: number, y: number, width: number, height: number) => Math.floor((y * GRID) / height) * GRID + Math.floor((x * GRID) / width);

/** A small shake changes every part a little. A new thing changes one part a lot. */
function isDifferent(changes: number[]): boolean {
  // The camera changes its brightness all the time, so compare without the common part.
  const common = changes.reduce((sum, change) => sum + change, 0) / changes.length;
  return changes.some((change) => Math.abs(change - common) > MUCH);
}

/** The same things in the same places? A phone in a hand moves the whole picture a little, and that's still the same. */
export function isSame(now: Scene, before: Scene | null): boolean {
  if (!before || now.width !== before.width || now.height !== before.height) return false;
  return !isDifferent(now.cells.map((light, i) => light - before.cells[i]!)) || follow(now, before) !== null;
}

/** How far to look around the last place, 10 times a second: 4 % of the picture. */
const REACH = 6;
/** When more than this part has left the picture, there can be new things at the other side. */
const FARTHEST = 0.15;
/** Every fourth pixel is enough. Each line starts one pixel further, so every row and every column is used. */
const STEP = 4;
/** A plain counter looks the same everywhere. Then stay where we are. */
const PER_PIXEL = 0.03;

/** Where is the scene from `before` now? Looks around the last place. null when something in it changed, or it's gone. */
export function follow(now: Scene, before: Scene, last: Shift = { x: 0, y: 0 }): Shift | null {
  const { width, height } = before;
  if (now.width !== width || now.height !== height) return null;

  const common = average(now.cells) - average(before.cells);
  let best = last;
  let least = Number.POSITIVE_INFINITY;
  for (let y = last.y - REACH; y <= last.y + REACH; y++) {
    for (let x = last.x - REACH; x <= last.x + REACH; x++) {
      if (Math.abs(x) > width * FARTHEST || Math.abs(y) > height * FARTHEST) continue;
      const off = difference(now, before, x, y, common) + PER_PIXEL * (Math.abs(x - last.x) + Math.abs(y - last.y));
      if (off < least) {
        least = off;
        best = { x, y };
      }
    }
  }
  return least === Number.POSITIVE_INFINITY || isDifferent(changes(now, before, best)) ? null : best;
}

/** The average difference in light, when `before` is moved by x and y. */
function difference(now: Scene, before: Scene, x: number, y: number, common: number): number {
  const { width, height, light } = before;
  let sum = 0;
  let count = 0;
  for (let row = Math.max(0, -y); row < Math.min(height, height - y); row++) {
    const from = row * width;
    const to = (row + y) * width + x;
    for (let column = Math.max(0, -x) + (row % STEP); column < Math.min(width, width - x); column += STEP) {
      sum += Math.abs(now.light[to + column]! - light[from + column]! - common);
      count++;
    }
  }
  return sum / count;
}

/** The change in each of the 12 x 12 parts, when `before` is moved by this shift. Parts that left the picture don't count. */
function changes(now: Scene, before: Scene, { x, y }: Shift): number[] {
  const { width, height, light } = before;
  const sums = new Array<number>(GRID * GRID).fill(0);
  const counts = new Array<number>(GRID * GRID).fill(0);
  for (let row = Math.max(0, -y); row < Math.min(height, height - y); row++) {
    for (let column = Math.max(0, -x); column < Math.min(width, width - x); column++) {
      const cell = cellOf(column, row, width, height);
      sums[cell]! += now.light[(row + y) * width + column + x]! - light[row * width + column]!;
      counts[cell]!++;
    }
  }
  const half = (width * height) / (GRID * GRID) / 2;
  return sums.flatMap((sum, i) => (counts[i]! > half ? sum / counts[i]! : []));
}

const average = (numbers: number[]) => numbers.reduce((sum, n) => sum + n, 0) / numbers.length;
