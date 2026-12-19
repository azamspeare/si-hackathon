/** Compares what the camera sees now with what it saw before, without any AI. */

const GRID = 12;

/**
 * Looks at the green channel. Blur makes neighbouring pixels similar, so sharpness adds up their differences.
 * cells is the average light in each of 12 x 12 parts, to notice when something moves.
 */
export function measure({ data, width, height }: ImageData) {
  const cells = new Array<number>(GRID * GRID).fill(0);
  let sharpness = 0;
  for (let y = 0; y < height - 1; y++) {
    for (let x = 0; x < width - 1; x++) {
      const i = (y * width + x) * 4 + 1;
      sharpness += (data[i]! - data[i + 4]!) ** 2 + (data[i]! - data[i + width * 4]!) ** 2;
      cells[Math.floor((y * GRID) / height) * GRID + Math.floor((x * GRID) / width)]! += data[i]!;
    }
  }
  return { sharpness, cells: cells.map((sum) => (sum * GRID * GRID) / (width * height)) };
}

/** A small shake changes every part a little. A new thing changes one part a lot. */
export function isDifferent(now: number[], before: number[]): boolean {
  const MUCH = 18;
  if (now.length !== before.length) return true;
  // The camera changes its brightness all the time, so compare without the common part.
  const common = now.reduce((sum, light, i) => sum + light - before[i]!, 0) / now.length;
  return now.some((light, i) => Math.abs(light - before[i]! - common) > MUCH);
}
