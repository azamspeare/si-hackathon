import type { Problem } from "../shared/api.ts";
import { type Look, sureOf } from "../shared/count.ts";
import { sendFrame, WatchError } from "./api.ts";
import { type Boxes, boxFinder, type Picture } from "./boxes.ts";
import { isSame, measure, type Scene, type Shift } from "./scene.ts";

/**
 * Before "Done" the phone sends a picture when something changes, so both screens show a live count. "Done" keeps one sharp
 * picture, and only the count of that one is compared with the register. Every picture shows exactly what the person sees.
 */

/**
 * How much we may ask in a minute. A free Gemini key allows 50,000 tokens, for all phones together.
 * After turning on billing in Google AI Studio, put 3_000_000 here: then the app never has to save.
 */
const TOKENS_PER_MINUTE = 48_000;
/** Measured: the picture with the question about the total, and one product. Until the first answer we expect 8 products. */
const TOKENS = { picture: 1290, product: 130 };
/** How much must stay for more important pictures. "Done" may use up everything, so it never waits. */
const KEEP = { changed: TOKENS_PER_MINUTE / 4, calm: (TOKENS_PER_MINUTE * 7) / 8 };

const SAMPLE_MS = 100;
const FAST_MS = 350;
const SLOW_MS = 2000;
/** While a hand moves over the counter, wait until it's still, but not longer than this. */
const MOVING_MS = 1500;
/** When the AI isn't sure, this many more pictures of the same scene are sent quickly. More than that don't help. */
const MORE = 2;
/** After this time the next picture doesn't wait for the answer any more. */
const TOO_LONG_MS = 1500;
/** The AI sometimes needs seconds, or has no time. So "Done" asks again after these times, until the first answer is here. */
const ASK_AFTER_MS = [0, 1500, 3500];
/** After "too many requests" wait twice as long each time, up to this. After other failures up to SLOW_MS. */
const LONGEST_PAUSE_MS = 4000;
/** 512 px counts as well as 1024 px in our photo test, and the answer comes 0.3 s earlier. */
const LONGEST_SIDE = 512;
const JPEG_QUALITY = 0.65;
/** Short breaks happen all the time. Only tell the person about longer ones. */
const SHOW_PROBLEM_MS = 2500;

/** The pictures of the last minute. Shared by everything, because opening the camera again doesn't give us more tokens. */
type Cost = { at: number; tokens: number };
let spent: Cost[] = [];
let tokensNeeded = TOKENS.picture + TOKENS.product * 8;
function tokensLeft(): number {
  const minuteAgo = performance.now() - 60_000;
  spent = spent.filter(({ at }) => at > minuteAgo);
  return spent.reduce((left, { tokens }) => left - tokens, TOKENS_PER_MINUTE);
}

interface Events {
  /** What the register wants now. Without an open register nobody needs pictures. */
  register(): { open: boolean; check: number };
  /** The live count. null when the AI isn't sure. */
  total(n: number | null): void;
  /** Where the products lie now. */
  boxes(found: Boxes): void;
  /** The phone moved, so the boxes must move by this part of the picture. */
  moved(by: Shift): void;
  /** null means that watching works again. */
  problem(problem: Problem | null): void;
}

export interface Watching {
  /** Keeps the sharpest picture of this moment, so the phone can move away. `look` is the count of exactly this one. */
  hold(): { image: string; look: Promise<Look> } | null;
  /** Back to the live count. */
  release(): void;
  stop(): void;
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

/** Can the browser switch the light of this camera? TypeScript doesn't know `torch` yet. */
export const hasLight = (track: MediaStreamTrack) => (track.getCapabilities?.() as { torch?: boolean } | undefined)?.torch === true;

/** Never ask the track if the light is on: iOS 18 answers with the value from before. */
export const turnLight = (track: MediaStreamTrack, torch: boolean) => track.applyConstraints({ advanced: [{ torch } as MediaTrackConstraintSet] });

export function watch(video: HTMLVideoElement, track: MediaStreamTrack, room: string, on: Events): Watching {
  const camera = sharpest(video);
  const finder = boxFinder(room, on);
  let total: number | null = null;
  let isHeld = false;
  /** Grows with every hold and release. An answer from before doesn't count any more. */
  let turn = 0;
  /** How many more pictures of the same scene were sent, because the AI wasn't sure. */
  let again = 0;
  let onTheWay = 0;
  let pause = 0;
  let sentAt = Number.NEGATIVE_INFINITY;
  let newest = 0;
  let lastAnswer = performance.now();

  /** Asks about one picture. It only costs something when there is an answer. */
  async function ask(image: string): Promise<Look> {
    const cost = { at: performance.now(), tokens: tokensNeeded };
    spent.push(cost);
    try {
      // Not toBlob: Chrome sometimes holds it back for seconds while a live camera is on the screen.
      const picture = await (await fetch(`data:image/jpeg;base64,${image}`)).blob();
      const answer = await sendFrame(room, on.register().check, picture);
      if (!answer.registerOpen) throw new WatchError("offline");
      tokensNeeded = TOKENS.picture + TOKENS.product * Object.keys(answer.look.products).length;
      return answer.look;
    } catch (error) {
      spent = spent.filter((one) => one !== cost);
      throw error instanceof WatchError ? error : new WatchError("ai");
    }
  }

  async function send(image: string) {
    const mine = turn;
    try {
      const look = await ask(image);
      if (mine !== turn || look.at < newest) return;
      newest = look.at;
      lastAnswer = performance.now();
      pause = pause > FAST_MS ? pause / 2 : 0;
      total = sureOf(look.total);
      on.problem(null);
      on.total(total);
    } catch (error) {
      if (mine !== turn) return;
      const { problem } = error as WatchError;
      pause = Math.min(Math.max(pause * 2, FAST_MS), problem === "busy" ? LONGEST_PAUSE_MS : SLOW_MS);
      failed(problem);
    }
  }

  function failed(problem: Problem) {
    if (performance.now() - lastAnswer > SHOW_PROBLEM_MS) on.problem(problem);
  }

  /** The first answer to the picture from "Done". When all fail, the last reason. */
  async function insist(image: string): Promise<Look> {
    const mine = turn;
    let isAnswered = false;
    const tries = ASK_AFTER_MS.map(async (wait) => {
      await sleep(wait);
      if (isAnswered || mine !== turn) throw new WatchError("ai");
      return ask(image);
    });
    try {
      const look = await Promise.any(tries);
      if (mine === turn) total = sureOf(look.total);
      return look;
    } catch (error) {
      throw (error as AggregateError).errors.at(-1);
    } finally {
      isAnswered = true;
    }
  }

  function restart() {
    camera.forget();
    total = null;
    again = 0;
    sentAt = Number.NEGATIVE_INFINITY;
    lastAnswer = performance.now();
  }

  /** A stopped camera keeps its last frame. Never use that one again. */
  const isStopped = () => track.readyState !== "live" || track.muted;

  const timer = setInterval(() => {
    if (!isHeld && isStopped()) {
      finder.clear();
      return failed("camera");
    }
    if (!on.register().open) {
      if (isHeld) return;
      // An opened register knows nothing yet, so it needs a picture even if nothing changed.
      restart();
      return finder.clear();
    }

    const { changed, moving, scene } = camera.sample();
    if (scene) finder.update(scene, moving, total, camera.picture);
    if (isHeld) return;

    if (changed) again = 0;
    const reason = changed || (total === null && again < MORE) ? "changed" : "calm";
    const rest = Math.max(pause, reason === "calm" ? SLOW_MS : moving ? MOVING_MS : FAST_MS);
    if (onTheWay || performance.now() - sentAt < rest || tokensLeft() - tokensNeeded < KEEP[reason]) return;

    const image = camera.take();
    if (!image) return;
    sentAt = performance.now();
    if (!changed) again++;
    onTheWay++;
    Promise.race([send(image), sleep(TOO_LONG_MS)]).then(() => onTheWay--);
  }, SAMPLE_MS);

  return {
    hold() {
      const still = isStopped() ? null : camera.hold();
      if (!still) return null;
      turn++;
      isHeld = true;
      total = null;
      on.problem(null);
      finder.hold(still);
      return { image: still.image, look: insist(still.image) };
    },
    release() {
      turn++;
      isHeld = false;
      finder.hold(null);
      restart();
    },
    stop() {
      clearInterval(timer);
      turn++;
      finder.stop();
    },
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
  let kept: Scene | null = null;
  let samples: Scene[] = [];
  /** The last picture that was sent. */
  let sent: Scene | null = null;
  /** The picture from "Done". While it's there, the camera doesn't matter. */
  let still: Picture | null = null;

  function copy(canvas: HTMLCanvasElement, context: CanvasRenderingContext2D, longest: number) {
    const [x, y, width, height] = visiblePart(video);
    const scale = Math.min(1, longest / Math.max(width, height));
    const [w, h] = [Math.round(width * scale), Math.round(height * scale)];
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    context.drawImage(video, x, y, width, height, 0, 0, w, h);
  }

  /** null until there is a new frame. After the page was in the background, the last one is old. */
  function picture(): Picture | null {
    if (still) return still;
    if (!kept || score < 0 || performance.now() - keptAt > 2 * FAST_MS) return null;
    const image = best.toDataURL("image/jpeg", JPEG_QUALITY).split(",")[1];
    return image ? { image, scene: kept } : null;
  }

  /** Looks at the video now. `changed` means that this wasn't sent yet. */
  function sample(): { changed: boolean; moving: boolean; scene: Scene | null } {
    if (still) return { changed: false, moving: false, scene: still.scene };
    if (!video.videoWidth || !video.clientWidth || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return { changed: false, moving: false, scene: null };
    copy(small, smallContext, 160);
    const { sharpness, scene } = measure(smallContext.getImageData(0, 0, small.width, small.height));
    if (sharpness > score || performance.now() - keptAt > FAST_MS || !isSame(scene, kept)) {
      copy(best, bestContext, LONGEST_SIDE);
      score = sharpness;
      kept = scene;
      keptAt = performance.now();
    }
    const moving = samples.some((before) => !isSame(scene, before));
    samples = [...samples.slice(1 - STILL_SAMPLES), scene];
    return { changed: !isSame(scene, sent), moving, scene };
  }

  return {
    sample,
    picture,
    /** The sharpest new picture in base64, for the count. The next one will be another one. */
    take(): string | null {
      const next = picture();
      if (!next) return null;
      score = -1;
      sent = next.scene;
      return next.image;
    },
    /** The sharpest picture of this moment stays until `forget`. */
    hold(): Picture | null {
      sample();
      still = picture();
      return still;
    },
    /** Starts from the beginning: the next picture is a new one, and counts as a change. */
    forget() {
      still = null;
      sent = null;
      score = -1;
      keptAt = 0;
    },
  };
}

/** The screen cuts the sides off the video (object-fit: cover). Returns the part that is left: x, y, width, height. */
function visiblePart({ videoWidth, videoHeight, clientWidth, clientHeight }: HTMLVideoElement) {
  const scale = Math.max(clientWidth / videoWidth, clientHeight / videoHeight);
  const [width, height] = [clientWidth / scale, clientHeight / scale];
  return [(videoWidth - width) / 2, (videoHeight - height) / 2, width, height] as const;
}

/** The counter is still when it looks the same as in this many samples before, so for 0.3 seconds. */
const STILL_SAMPLES = 3;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
