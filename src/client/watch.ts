import type { Problem } from "../shared/api.ts";
import { type Item, type Look, RULES } from "../shared/decide.ts";
import { look, WatchError } from "./api.ts";

/**
 * Sends pictures to the AI: fast while something changes, slowly while nothing does.
 * Every picture is the sharpest new one, and shows exactly what the person sees on the screen.
 */

/**
 * How much we may ask in a minute. A free Gemini key allows 50,000 tokens, for all phones together.
 * After turning on billing in Google AI Studio, put 3_000_000 here: then the app never has to save.
 */
const TOKENS_PER_MINUTE = 48_000;
/** A third can be used at once. The rest comes back second by second. */
const BURST = TOKENS_PER_MINUTE / 3;
const TOKENS_PER_MS = (TOKENS_PER_MINUTE - BURST) / 60_000;
/** Only for moments when something waits for proof, so the end of packing is never slow. */
const RESERVE = BURST / 3;
/** Measured: the picture with the question about the package, one item, each more of the same item, and one place. */
const TOKENS = { picture: 395, item: 98, more: 11, place: 120 };

const SAMPLE_MS = 100;
/** Between two pictures while something changes or waits for proof. */
const FAST_MS = 350;
/** Between two pictures while nothing changes. */
const SLOW_MS = 2000;
/** The second picture leaves before the first answer is back. An answer that takes too long stops counting. */
const AT_ONCE = 2;
const TOO_LONG_MS = 1200;
/** After "too many requests" wait twice as long each time, up to this. */
const LONGEST_PAUSE_MS = 4000;
/** 512 px sees food as well as 768 px in our photo test, and the answer comes 0.3 s earlier. */
const LONGEST_SIDE = 512;
const JPEG_QUALITY = 0.65;
const LAST_ANSWER_MS = 1500;
/** Short breaks happen all the time. Only tell the person about longer ones. */
const SHOW_PROBLEM_MS = 2500;

/** Shared by all checks, because opening the camera again doesn't give us more tokens. */
let budget = BURST;
let budgetAt = performance.now();
function refillBudget() {
  const now = performance.now();
  budget = Math.min(budget + (now - budgetAt) * TOKENS_PER_MS, BURST);
  budgetAt = now;
}

interface Events {
  look(look: Look, ms: number): void;
  /** null means that watching works again. */
  problem(problem: Problem | null): void;
  /** Watching stopped for so long that something could have been packed unseen. */
  blind(): void;
  /** Something is waiting for proof, so don't slow down now. */
  isUrgent(): boolean;
  /** The items that need a label on the picture. */
  toFind(): number[];
}

export async function openCamera(video: HTMLVideoElement): Promise<MediaStream> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 960 } },
  });
  video.srcObject = stream;
  await video.play().catch(() => {});
  return stream;
}

/** Starts watching. The returned function stops it. Say true to wait a moment for the last answers. */
export function watch(video: HTMLVideoElement, track: MediaStreamTrack, items: Item[], on: Events) {
  const order = JSON.stringify(items);
  const orderTokens = items.reduce((sum, { qty }) => sum + TOKENS.item + TOKENS.more * (qty - 1), TOKENS.picture);
  const camera = sharpest(video);
  const waiting = new Set<Promise<void>>();
  let finished = false;
  let onTheWay = 0;
  let pause = 0;
  let sentAt = Number.NEGATIVE_INFINITY;
  let sent = 0;
  let newest = 0;
  let lastAnswer = performance.now();

  function failed(problem: Problem) {
    if (problem === "busy") pause = Math.min(Math.max(pause * 2, FAST_MS), LONGEST_PAUSE_MS);
    const gap = performance.now() - lastAnswer;
    if (gap > SHOW_PROBLEM_MS) on.problem(problem);
    if (gap > RULES.maxGapMs) on.blind();
  }

  async function lookOnce(picture: Promise<Blob>, find: number[]) {
    const began = performance.now();
    const number = ++sent;
    try {
      const answer = await look(order, find, await picture);
      if (finished) return;
      if (performance.now() - lastAnswer > RULES.maxGapMs) on.blind();
      lastAnswer = performance.now();
      pause = pause > FAST_MS ? pause / 2 : 0;
      on.problem(null);
      // With two on the way, an older answer can come last. It would only bring back the past.
      if (number < newest) return;
      newest = number;
      on.look(answer, Math.round(lastAnswer - began));
    } catch (error) {
      if (!finished) failed(error instanceof WatchError ? error.problem : "ai");
    }
  }

  const timer = setInterval(() => {
    refillBudget();
    // A stopped camera keeps its last frame. Never send that one again.
    if (track.readyState !== "live" || track.muted) return failed("camera");

    const changed = camera.sample();
    const urgent = on.isUrgent();
    const rest = pause || (urgent || changed ? FAST_MS : SLOW_MS);
    if (performance.now() - sentAt < rest || onTheWay >= (pause ? 1 : AT_ONCE)) return;

    const find = on.toFind();
    const cost = orderTokens + TOKENS.place * find.length;
    if (budget - cost < (urgent ? 0 : RESERVE)) return;

    const picture = camera.take();
    if (!picture) return;
    sentAt = performance.now();
    budget -= cost;
    const answer = lookOnce(picture, find).finally(() => waiting.delete(answer));
    waiting.add(answer);
    onTheWay++;
    Promise.race([answer, sleep(TOO_LONG_MS)]).then(() => onTheWay--);
  }, SAMPLE_MS);

  return async function stop(wait: boolean) {
    clearInterval(timer);
    if (wait) await Promise.race([Promise.all(waiting), sleep(LAST_ANSWER_MS)]);
    finished = true;
  };
}

/** Keeps the sharpest frame since the last one was taken, because a phone in a hand moves. A new scene always wins. */
function sharpest(video: HTMLVideoElement) {
  const best = document.createElement("canvas");
  const small = document.createElement("canvas");
  const bestContext = best.getContext("2d")!;
  const smallContext = small.getContext("2d", { willReadFrequently: true })!;
  let score = -1;
  let keptAt = 0;
  let kept: number[] = [];
  /** The last two pictures that were sent. One picture proves nothing, so a new scene is sent twice without waiting. */
  let sent: number[][] = [[], []];

  function copy(canvas: HTMLCanvasElement, context: CanvasRenderingContext2D, longest: number) {
    const [x, y, width, height] = visiblePart(video);
    const scale = Math.min(1, longest / Math.max(width, height));
    const [w, h] = [Math.round(width * scale), Math.round(height * scale)];
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    context.drawImage(video, x, y, width, height, 0, 0, w, h);
  }

  return {
    /** Looks at the video now. True if it shows something that wasn't sent twice yet. */
    sample(): boolean {
      if (!video.videoWidth || !video.clientWidth || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return false;
      copy(small, smallContext, 160);
      const { sharpness, cells } = measure(smallContext.getImageData(0, 0, small.width, small.height));
      if (sharpness > score || performance.now() - keptAt > FAST_MS || isDifferent(cells, kept)) {
        copy(best, bestContext, LONGEST_SIDE);
        score = sharpness;
        kept = cells;
        keptAt = performance.now();
      }
      return sent.some((before) => isDifferent(cells, before));
    },
    /** null until there is a new frame. After the page was in the background, the last one is old. */
    take(): Promise<Blob> | null {
      if (score < 0 || performance.now() - keptAt > 2 * FAST_MS) return null;
      score = -1;
      sent = [sent[1]!, kept];
      // Not toBlob: Chrome sometimes holds it back for seconds while a live camera is on the screen.
      return fetch(best.toDataURL("image/jpeg", JPEG_QUALITY)).then((response) => response.blob());
    },
  };
}

/** The screen cuts the sides off the video (object-fit: cover). Returns the part that is left: x, y, width, height. */
function visiblePart({ videoWidth, videoHeight, clientWidth, clientHeight }: HTMLVideoElement) {
  const scale = Math.max(clientWidth / videoWidth, clientHeight / videoHeight);
  const [width, height] = [clientWidth / scale, clientHeight / scale];
  return [(videoWidth - width) / 2, (videoHeight - height) / 2, width, height] as const;
}

const GRID = 12;

/**
 * Looks at the green channel. Blur makes neighbouring pixels similar, so sharpness adds up their differences.
 * cells is the average light in each of 12 x 12 parts, to notice when something moves.
 */
function measure({ data, width, height }: ImageData) {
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
function isDifferent(now: number[], before: number[]): boolean {
  const MUCH = 18;
  if (now.length !== before.length) return true;
  // The camera changes its brightness all the time, so compare without the common part.
  const common = now.reduce((sum, light, i) => sum + light - before[i]!, 0) / now.length;
  return now.some((light, i) => Math.abs(light - before[i]! - common) > MUCH);
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
