import type { Box } from "../shared/api.ts";
import { findBoxes } from "./api.ts";
import { isDifferent } from "./scene.ts";

/**
 * Finds out where each product lies. This is only for the eye: the count and the warnings never use it, and it has no
 * error message. Boxes belong to one scene, so they disappear as soon as something moves, and come back when it's still.
 */

/** An answer takes 1 to 4 seconds. Something new may be asked before the last answer is here. */
const AT_ONCE = 2;
const GAP_MS = 1500;
/** When Google has no time for us, wait twice as long each time. */
const PAUSE_MS = 5000;
const LONGEST_PAUSE_MS = 60_000;

export interface Boxes {
  boxes: Box[];
  /** The picture where they were found, in base64. null when there are no boxes to show. */
  image: string | null;
}
export const NO_BOXES: Boxes = { boxes: [], image: null };

export function boxFinder(room: string, show: (found: Boxes) => void) {
  let latest: number[] = [];
  /** The scenes of the boxes on the screen, and of the newest question. */
  let shown: { scene: number[]; n: number } | null = null;
  let asked: number[] | null = null;
  let onTheWay = 0;
  let askedAt = Number.NEGATIVE_INFINITY;
  let pause = 0;
  /** The count that already made us look a second time at the same scene. */
  let doubted: number | null = null;
  let finished = false;

  function clear() {
    if (shown) show(NO_BOXES);
    shown = null;
    doubted = null;
  }

  async function ask(scene: number[], image: string) {
    asked = scene;
    askedAt = performance.now();
    onTheWay++;
    try {
      const boxes = await findBoxes(room, image);
      pause = 0;
      if (finished || isDifferent(latest, scene)) return;
      shown = { scene, n: boxes.length };
      show({ boxes, image });
    } catch {
      pause = Math.min(Math.max(pause * 2, PAUSE_MS), LONGEST_PAUSE_MS);
    } finally {
      onTheWay--;
      if (asked === scene) asked = null;
    }
  }

  return {
    /** Call this for every new frame. `total` is the steady count, or null. `picture` gives the newest sharp picture. */
    update(scene: number[], moving: boolean, total: number | null, picture: () => string | null) {
      latest = scene;
      if (shown && isDifferent(scene, shown.scene)) clear();
      // Maybe a small product came without a visible change, or a box is missing. Look again, but only once.
      const isDoubtful = shown !== null && total !== null && total !== shown.n && total !== doubted;
      const isAsked = asked !== null && !isDifferent(scene, asked);
      if (moving || isAsked || (shown && !isDoubtful)) return;
      if (onTheWay >= AT_ONCE || performance.now() - askedAt < Math.max(GAP_MS, pause)) return;
      const image = picture();
      if (!image) return;
      if (isDoubtful) doubted = total;
      void ask(scene, image);
    },
    clear,
    stop() {
      finished = true;
      clear();
    },
  };
}
