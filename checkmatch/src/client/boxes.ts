import type { Box } from "../shared/api.ts";
import { findBoxes } from "./api.ts";
import { follow, type Scene, type Shift } from "./scene.ts";

/**
 * Finds out where each product lies. This is only for the eye: the count and the warnings never use it, and it has no
 * error message. Boxes belong to one scene. When the phone moves a little, they follow it. When something in the scene
 * changes, they disappear, and they come back when everything is still again. After "Done" one picture stays, and the boxes
 * belong to that one.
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

/** A sharp picture for the AI, and the same moment as a small scene. */
export interface Picture {
  image: string;
  scene: Scene;
}

interface Events {
  boxes(found: Boxes): void;
  /** The boxes must move by this part of the picture, to the right and down. */
  moved(by: Shift): void;
}

export function boxFinder(room: string, on: Events) {
  /** The newest answer. It stays when its scene is gone for a moment, for example behind a hand. */
  let found: (Picture & { boxes: Box[]; shift: Shift; number: number }) | null = null;
  let isShown = false;
  let asked: { scene: Scene; shift: Shift } | null = null;
  let number = 0;
  let onTheWay = 0;
  let askedAt = Number.NEGATIVE_INFINITY;
  let pause = 0;
  /** The count that already made us look a second time at the same scene. */
  let doubted: number | null = null;
  let finished = false;
  /** The picture from "Done". */
  let still: Picture | null = null;

  function hide() {
    if (isShown) on.boxes(NO_BOXES);
    isShown = false;
  }

  function clear() {
    hide();
    found = null;
  }

  /** Puts the boxes of the newest answer where their products are now. */
  function place(now: Scene, moving: boolean) {
    if (!found) return;
    let shift = follow(now, found.scene, found.shift);
    if (!shift) return hide();
    if (!isShown && moving) return;
    if (still && found.image !== still.image) {
      const [right, down] = [shift.x / now.width, shift.y / now.height];
      found = { ...found, ...still, boxes: found.boxes.map((box) => moveBox(box, right, down)) };
      shift = { x: 0, y: 0 };
      isShown = false;
    }
    if (!isShown) on.boxes({ boxes: found.boxes, image: found.image });
    if (!isShown || shift.x !== found.shift.x || shift.y !== found.shift.y) on.moved({ x: shift.x / now.width, y: shift.y / now.height });
    found.shift = shift;
    isShown = true;
  }

  async function ask({ image, scene }: Picture) {
    const question = { scene, shift: { x: 0, y: 0 } };
    const mine = ++number;
    asked = question;
    askedAt = performance.now();
    onTheWay++;
    try {
      const boxes = await findBoxes(room, image);
      pause = 0;
      // With two on the way, an older answer can come last.
      if (finished || (found && found.number > mine)) return;
      hide();
      found = { image, scene, boxes, shift: question.shift, number: mine };
    } catch {
      pause = Math.min(Math.max(pause * 2, PAUSE_MS), LONGEST_PAUSE_MS);
    } finally {
      onTheWay--;
      if (asked === question) asked = null;
    }
  }

  return {
    /** Call this for every new frame. `total` is the count, or null when the AI isn't sure. `picture` gives the newest sharp picture. */
    update(now: Scene, moving: boolean, total: number | null, picture: () => Picture | null) {
      place(now, moving);
      // Also follow the scene of the question, so its answer comes to the right place.
      const shift = asked && follow(now, asked.scene, asked.shift);
      if (asked && shift) asked.shift = shift;

      // Maybe a small product came without a visible change, or a box is missing. Look again, but only once.
      const isDoubtful = isShown && total !== null && total !== found?.boxes.length && total !== doubted;
      if (moving || shift || (isShown && !isDoubtful)) return;
      if (onTheWay >= AT_ONCE || performance.now() - askedAt < Math.max(GAP_MS, pause)) return;
      const sharp = picture();
      if (!sharp) return;
      doubted = isDoubtful ? total : null;
      void ask(sharp);
    },
    clear,
    /** From now on the boxes belong to this picture. null: they follow the camera again. */
    hold(picture: Picture | null) {
      still = picture;
    },
    stop() {
      finished = true;
      clear();
    },
  };
}

/** A box can't leave the picture. */
function moveBox({ name, at: [top, left, bottom, right] }: Box, x: number, y: number): Box {
  const inside = (edge: number) => Math.min(1, Math.max(0, edge));
  return { name, at: [inside(top + y), inside(left + x), inside(bottom + y), inside(right + x)] };
}
