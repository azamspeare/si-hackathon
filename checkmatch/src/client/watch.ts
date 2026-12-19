import type { Problem } from "../shared/api.ts";
import { isSteady, type Look, RULES, remember } from "../shared/count.ts";
import { sendFrame, WatchError } from "./api.ts";

/**
 * Sends pictures to the AI: at once when the register asks, fast while something changes, slowly while nothing does.
 * Every picture is the sharpest new one, and shows exactly what the person sees on the phone.
 */

/**
 * How much we may ask in a minute. A free Gemini key allows 50,000 tokens, for all phones together.
 * After turning on billing in Google AI Studio, put 3_000_000 here: then the app never has to save.
 */
const TOKENS_PER_MINUTE = 48_000;
/** Half can be used at once. The rest comes back second by second. */
const BURST = TOKENS_PER_MINUTE / 2;
const TOKENS_PER_MS = (TOKENS_PER_MINUTE - BURST) / 60_000;
/** Measured: the picture with the question about the total, and one product. Until the first answer we expect 8 products. */
const TOKENS = { picture: 1290, product: 130 };

/** Why a picture is sent, and how much must stay for more important ones. "Pay" may use up everything, so it never waits. */
type Reason = "asked" | "changed" | "calm";
const KEEP: Record<Reason, number> = { asked: 0, changed: BURST / 4, calm: (BURST * 4) / 5 };

const SAMPLE_MS = 100;
const FAST_MS = 350;
const SLOW_MS = 2000;
/** While a hand moves over the counter no count can be steady. So wait until it's still, but not longer than this. */
const MOVING_MS = 1500;
/** A count needs 3 pictures, so 3 may be on the way together. An answer that takes too long stops counting. */
const AT_ONCE = RULES.times;
const TOO_LONG_MS = 1500;
/** After "too many requests" wait twice as long each time, up to this. */
const LONGEST_PAUSE_MS = 4000;
/** 512 px counts as well as 1024 px in our photo test, and the answer comes 0.3 s earlier. */
const LONGEST_SIDE = 512;
const JPEG_QUALITY = 0.65;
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
  /** What the register wants now. Without an open register nobody needs pictures. */
  register(): { open: boolean; check: number };
  look(look: Look): void;
  /** null means that watching works again. */
  problem(problem: Problem | null): void;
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

/** Starts watching. The returned function stops it. */
export function watch(video: HTMLVideoElement, track: MediaStreamTrack, room: string, on: Events) {
  const camera = sharpest(video);
  let recent: Look[] = [];
  let check = -1;
  /** How many pictures were sent for the newest question. */
  let asked = 0;
  let finished = false;
  let onTheWay = 0;
  let pause = 0;
  let sentAt = Number.NEGATIVE_INFINITY;
  let sent = 0;
  let newest = 0;
  let lastAnswer = performance.now();

  function failed(problem: Problem) {
    if (problem === "busy") pause = Math.min(Math.max(pause * 2, FAST_MS), LONGEST_PAUSE_MS);
    if (performance.now() - lastAnswer > SHOW_PROBLEM_MS) on.problem(problem);
  }

  async function send(picture: Promise<Blob>, check: number) {
    const number = ++sent;
    try {
      const answer = await sendFrame(room, check, await picture);
      if (finished) return;
      lastAnswer = performance.now();
      pause = pause > FAST_MS ? pause / 2 : 0;
      on.problem(null);
      // With more than one on the way, an older answer can come last. It would only bring back the past.
      if (!answer.registerOpen || number < newest) return;
      newest = number;
      recent = remember(recent, answer.look);
      on.look(answer.look);
    } catch (error) {
      if (!finished) failed(error instanceof WatchError ? error.problem : "ai");
    }
  }

  const timer = setInterval(() => {
    refillBudget();
    // A stopped camera keeps its last frame. Never send that one again.
    if (track.readyState !== "live" || track.muted) return failed("camera");

    const register = on.register();
    if (!register.open) {
      recent = [];
      lastAnswer = performance.now();
      return;
    }
    if (register.check !== check) {
      // Only a picture from now on can answer the new question.
      check = register.check;
      asked = 0;
      camera.forget();
    }

    const { changed, moving } = camera.sample();
    const reason: Reason = asked < RULES.times ? "asked" : changed || !isSteady(recent) ? "changed" : "calm";
    const isFirst = asked === 0 && !pause;
    const rest = pause || (reason === "calm" ? SLOW_MS : reason === "changed" && moving ? MOVING_MS : FAST_MS);
    if (!isFirst && (performance.now() - sentAt < rest || onTheWay >= (pause ? 1 : AT_ONCE))) return;

    const products = recent.length ? Object.keys(recent[0]!.products).length : 8;
    const cost = TOKENS.picture + TOKENS.product * products;
    if (budget - cost < KEEP[reason]) return;

    const picture = camera.take();
    if (!picture) return;
    sentAt = performance.now();
    budget -= cost;
    asked++;
    onTheWay++;
    Promise.race([send(picture, check), sleep(TOO_LONG_MS)]).then(() => onTheWay--);
  }, SAMPLE_MS);

  return function stop() {
    clearInterval(timer);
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
  let samples: number[][] = [];
  /** The last pictures that were sent. One picture proves nothing, so a new scene is sent 3 times without waiting. */
  let sent: number[][] = Array.from({ length: RULES.times }, () => []);

  function copy(canvas: HTMLCanvasElement, context: CanvasRenderingContext2D, longest: number) {
    const [x, y, width, height] = visiblePart(video);
    const scale = Math.min(1, longest / Math.max(width, height));
    const [w, h] = [Math.round(width * scale), Math.round(height * scale)];
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    context.drawImage(video, x, y, width, height, 0, 0, w, h);
  }

  return {
    /** Looks at the video now. `changed` means that this wasn't sent 3 times yet. */
    sample(): { changed: boolean; moving: boolean } {
      if (!video.videoWidth || !video.clientWidth || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return { changed: false, moving: false };
      copy(small, smallContext, 160);
      const { sharpness, cells } = measure(smallContext.getImageData(0, 0, small.width, small.height));
      if (sharpness > score || performance.now() - keptAt > FAST_MS || isDifferent(cells, kept)) {
        copy(best, bestContext, LONGEST_SIDE);
        score = sharpness;
        kept = cells;
        keptAt = performance.now();
      }
      samples = [...samples.slice(-STILL_SAMPLES), cells];
      return { changed: sent.some((before) => isDifferent(cells, before)), moving: samples.some((before) => isDifferent(cells, before)) };
    },
    /** The next picture must be a new one. */
    forget() {
      score = -1;
      keptAt = 0;
    },
    /** null until there is a new frame. After the page was in the background, the last one is old. */
    take(): Promise<Blob> | null {
      if (score < 0 || performance.now() - keptAt > 2 * FAST_MS) return null;
      score = -1;
      sent = [...sent.slice(1), kept];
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
/** The counter is still when it looks the same as in this many samples before, so for 0.3 seconds. */
const STILL_SAMPLES = 3;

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
