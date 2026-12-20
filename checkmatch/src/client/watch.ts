import type { Problem } from "../shared/api.ts";
import { isSteady, type Look, RULES, remember, steady } from "../shared/count.ts";
import { sendFrame, WatchError } from "./api.ts";
import { type Boxes, boxFinder, type Picture } from "./boxes.ts";
import { isSame, measure, type Scene, type Shift } from "./scene.ts";

/**
 * Sends pictures to the AI: at once when the register asks, fast while something changes, slowly while nothing does.
 * Every picture is the sharpest new one, and shows exactly what the person sees on the phone.
 */

/**
 * How much we may ask in a minute. A free Gemini key allows 50,000 tokens, for all phones together.
 * After turning on billing in Google AI Studio, put 3_000_000 here: then the app never has to save.
 */
const TOKENS_PER_MINUTE = 48_000;
/** Measured: the picture with the question about the total, and one product. Until the first answer we expect 8 products. */
const TOKENS = { picture: 1290, product: 130 };

/** Why a picture is sent, and how much must stay for more important ones. "Pay" may use up everything, so it never waits. */
type Reason = "asked" | "changed" | "calm";
const KEEP: Record<Reason, number> = { asked: 0, changed: TOKENS_PER_MINUTE / 4, calm: (TOKENS_PER_MINUTE * 7) / 8 };

const SAMPLE_MS = 100;
const FAST_MS = 350;
const SLOW_MS = 2000;
/** While a hand moves over the counter no count can be steady. So wait until it's still, but not longer than this. */
const MOVING_MS = 1500;
/** A count needs 3 pictures, so 3 may be on the way together. An answer that takes too long stops counting. */
const AT_ONCE = RULES.times;
const TOO_LONG_MS = 1500;
/** When the register waits this long for an answer, one more picture is sent. */
const LATE_MS = 1000;
/** After "too many requests" wait twice as long each time, up to this. After other failures up to SLOW_MS. */
const LONGEST_PAUSE_MS = 4000;
/** 512 px counts as well as 1024 px in our photo test, and the answer comes 0.3 s earlier. */
const LONGEST_SIDE = 512;
const JPEG_QUALITY = 0.65;
/** Short breaks happen all the time. Only tell the person about longer ones. */
const SHOW_PROBLEM_MS = 2500;

/** The pictures of the last minute. Shared by all checks, because opening the camera again doesn't give us more tokens. */
type Cost = { at: number; tokens: number };
let spent: Cost[] = [];
function tokensLeft(): number {
  const minuteAgo = performance.now() - 60_000;
  spent = spent.filter(({ at }) => at > minuteAgo);
  return spent.reduce((left, { tokens }) => left - tokens, TOKENS_PER_MINUTE);
}

interface Events {
  /** What the register wants now. Without an open register nobody needs pictures. */
  register(): { open: boolean; check: number };
  look(look: Look): void;
  /** Where the products lie now. */
  boxes(found: Boxes): void;
  /** The phone moved, so the boxes must move by this part of the picture. */
  moved(by: Shift): void;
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

/** Can the browser switch the light of this camera? TypeScript doesn't know `torch` yet. */
export const hasLight = (track: MediaStreamTrack) => (track.getCapabilities?.() as { torch?: boolean } | undefined)?.torch === true;

/** Never ask the track if the light is on: iOS 18 answers with the value from before. */
export const turnLight = (track: MediaStreamTrack, torch: boolean) => track.applyConstraints({ advanced: [{ torch } as MediaTrackConstraintSet] });

/** Starts watching. The returned function stops it. */
export function watch(video: HTMLVideoElement, track: MediaStreamTrack, room: string, on: Events) {
  const camera = sharpest(video);
  const finder = boxFinder(room, on);
  let recent: Look[] = [];
  let check = -1;
  /** How many pictures were sent for the newest question, without the failed ones. */
  let asked = 0;
  let isAnswered = false;
  /** How many more pictures of the same scene were sent, because the AI wasn't sure. */
  let again = 0;
  let finished = false;
  let onTheWay = 0;
  let pause = 0;
  let sentAt = Number.NEGATIVE_INFINITY;
  let lastAnswer = performance.now();

  function failed(problem: Problem) {
    if (performance.now() - lastAnswer > SHOW_PROBLEM_MS) on.problem(problem);
  }

  async function send(picture: Promise<Blob>, question: number, cost: Cost) {
    try {
      const answer = await sendFrame(room, question, await picture);
      if (finished) return;
      lastAnswer = performance.now();
      pause = pause > FAST_MS ? pause / 2 : 0;
      on.problem(null);
      if (!answer.registerOpen) return;
      recent = remember(recent, answer.look);
      if (question === check && isSteady(recent)) isAnswered = true;
      on.look(answer.look);
    } catch (error) {
      if (finished) return;
      const problem = error instanceof WatchError ? error.problem : "ai";
      pause = Math.min(Math.max(pause * 2, FAST_MS), problem === "busy" ? LONGEST_PAUSE_MS : SLOW_MS);
      // It brought no answer and cost nothing, so it doesn't count.
      spent = spent.filter((one) => one !== cost);
      if (question === check) asked--;
      failed(problem);
    }
  }

  const timer = setInterval(() => {
    // A stopped camera keeps its last frame. Never send that one again.
    if (track.readyState !== "live" || track.muted) {
      finder.clear();
      return failed("camera");
    }

    const register = on.register();
    if (!register.open) {
      recent = [];
      // An opened register starts from the beginning, even with the same question.
      check = -1;
      lastAnswer = performance.now();
      finder.clear();
      return;
    }
    if (register.check !== check) {
      // Only a picture from now on can answer the new question.
      check = register.check;
      asked = 0;
      isAnswered = false;
      camera.forget();
    }

    // A new scene gets 3 pictures at once. When half of the limit is used, it gets one, and more only if that one shows another number.
    const atOnce = tokensLeft() > TOKENS_PER_MINUTE / 2 ? AT_ONCE : 1;
    const { changed, moving, scene } = camera.sample(atOnce);
    if (scene) finder.update(scene, moving, steady(recent, (look) => look.total), camera.picture);
    if (changed) again = 0;
    // When the AI still isn't sure after that, more pictures of the same scene don't help. Save them for the next change.
    const isWorthIt = changed || (!isSteady(recent) && again < RULES.times);
    // One new picture that agrees with the last ones is enough for an answer.
    const isLate = performance.now() - sentAt > LATE_MS;
    const needed = isLate || !isSteady(recent) ? RULES.times : changed ? atOnce : 1;
    const reason: Reason = !isAnswered && asked < needed ? "asked" : isWorthIt ? "changed" : "calm";
    const isFirst = asked === 0 && !pause;
    const rest = Math.max(pause, reason === "calm" ? SLOW_MS : reason === "changed" && moving ? MOVING_MS : FAST_MS);
    if (!isFirst && (performance.now() - sentAt < rest || onTheWay >= (pause ? 1 : AT_ONCE))) return;

    const products = recent.length ? Object.keys(recent[0]!.products).length : 8;
    const tokens = TOKENS.picture + TOKENS.product * products;
    if (tokensLeft() - tokens < KEEP[reason]) return;

    const picture = camera.take();
    if (!picture) return;
    // Not toBlob: Chrome sometimes holds it back for seconds while a live camera is on the screen.
    const blob = fetch(`data:image/jpeg;base64,${picture}`).then((response) => response.blob());
    sentAt = performance.now();
    const cost = { at: sentAt, tokens };
    spent.push(cost);
    asked++;
    if (!changed) again++;
    onTheWay++;
    Promise.race([send(blob, check, cost), sleep(TOO_LONG_MS)]).then(() => onTheWay--);
  }, SAMPLE_MS);

  return function stop() {
    clearInterval(timer);
    finished = true;
    finder.stop();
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
  /** The last pictures that were sent. */
  let sent: (Scene | null)[] = Array.from({ length: RULES.times }, () => null);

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
    if (!kept || score < 0 || performance.now() - keptAt > 2 * FAST_MS) return null;
    const image = best.toDataURL("image/jpeg", JPEG_QUALITY).split(",")[1];
    return image ? { image, scene: kept } : null;
  }

  return {
    /** Looks at the video now. `changed` means that this wasn't sent so many times yet. */
    sample(times: number): { changed: boolean; moving: boolean; scene: Scene | null } {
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
      return { changed: sent.slice(-times).some((before) => !isSame(scene, before)), moving, scene };
    },
    /** The next picture must be a new one. */
    forget() {
      score = -1;
      keptAt = 0;
    },
    /** The sharpest new picture in base64, for the count. The next one will be another one. */
    take(): string | null {
      const next = picture();
      if (!next) return null;
      score = -1;
      sent = [...sent.slice(1), next.scene];
      return next.image;
    },
    picture,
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
