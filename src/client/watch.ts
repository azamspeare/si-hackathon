import type { Problem } from "../shared/api.ts";
import { type Item, type Look, RULES } from "../shared/decide.ts";
import { look, WatchError } from "./api.ts";

/** Sends about 2 pictures per second, one request at a time, always with the newest sharp picture. */

const EVERY_MS = 500;
/** After "too many requests" wait twice as long each time, up to this. */
const SLOWEST_MS = 4000;
const SAMPLE_MS = 100;
const LONGEST_SIDE = 768;
const JPEG_QUALITY = 0.7;
const LAST_ANSWER_MS = 1500;
/** Short breaks happen all the time. Only tell the person about longer ones. */
const SHOW_PROBLEM_MS = 2000;

interface Events {
  look(look: Look, ms: number): void;
  /** null means that watching works again. */
  problem(problem: Problem | null): void;
  /** Watching stopped for so long that something could have been packed unseen. */
  blind(): void;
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

/** Starts watching. The returned function stops it, and waits a moment for the last answer. */
export function watch(video: HTMLVideoElement, track: MediaStreamTrack, items: Item[], on: Events) {
  const order = JSON.stringify(items);
  const camera = sharpest(video);
  let running = true;
  let finished = false;
  let every = EVERY_MS;
  let lastAnswer = performance.now();

  async function lookOnce() {
    const began = performance.now();
    try {
      // A stopped camera keeps its last frame. Never send that one again.
      if (track.readyState !== "live" || track.muted) throw new WatchError("camera");
      const picture = await camera.take();
      if (!picture) return;
      const answer = await look(order, picture);
      if (finished) return;
      if (performance.now() - lastAnswer > RULES.maxGapMs) on.blind();
      lastAnswer = performance.now();
      every = Math.max(every / 2, EVERY_MS);
      on.problem(null);
      on.look(answer, Math.round(lastAnswer - began));
    } catch (error) {
      if (finished) return;
      const problem = error instanceof WatchError ? error.problem : "ai";
      if (problem === "busy") every = Math.min(every * 2, SLOWEST_MS);
      const gap = performance.now() - lastAnswer;
      if (gap > SHOW_PROBLEM_MS) on.problem(problem);
      if (gap > RULES.maxGapMs) on.blind();
    }
  }

  let current: Promise<void> = Promise.resolve();
  (async () => {
    while (running) {
      const next = sleep(every);
      current = lookOnce();
      await current;
      await next;
    }
  })();

  return async function stop() {
    running = false;
    await Promise.race([current, sleep(LAST_ANSWER_MS)]);
    finished = true;
    camera.stop();
  };
}

/** Looks at the video 10 times per second and keeps the sharpest frame of the last half second. */
function sharpest(video: HTMLVideoElement) {
  const best = document.createElement("canvas");
  const small = document.createElement("canvas");
  const bestContext = best.getContext("2d")!;
  const smallContext = small.getContext("2d", { willReadFrequently: true })!;
  let score = -1;
  let takenAt = 0;

  const timer = setInterval(() => {
    const { videoWidth, videoHeight } = video;
    if (!videoWidth || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;

    fit(small, videoWidth, videoHeight, 160);
    smallContext.drawImage(video, 0, 0, small.width, small.height);
    const now = sharpness(smallContext.getImageData(0, 0, small.width, small.height));
    if (now <= score && performance.now() - takenAt < EVERY_MS) return;

    fit(best, videoWidth, videoHeight, LONGEST_SIDE);
    bestContext.drawImage(video, 0, 0, best.width, best.height);
    score = now;
    takenAt = performance.now();
  }, SAMPLE_MS);

  return {
    /** null until there is a new frame. After the page was in the background, the last one is old. */
    async take(): Promise<Blob | null> {
      if (score < 0 || performance.now() - takenAt > 2 * EVERY_MS) return null;
      score = -1;
      // Not toBlob: Chrome sometimes holds it back for seconds while a live camera is on the screen.
      const url = best.toDataURL("image/jpeg", JPEG_QUALITY);
      return (await fetch(url)).blob();
    },
    stop: () => clearInterval(timer),
  };
}

function fit(canvas: HTMLCanvasElement, width: number, height: number, longest: number) {
  const scale = Math.min(1, longest / Math.max(width, height));
  const [w, h] = [Math.round(width * scale), Math.round(height * scale)];
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
}

/** Blur makes neighbouring pixels similar. Adds up the differences in the green channel. */
function sharpness({ data, width, height }: ImageData): number {
  let sum = 0;
  for (let y = 0; y < height - 1; y++) {
    for (let x = 0; x < width - 1; x++) {
      const i = (y * width + x) * 4 + 1;
      sum += (data[i]! - data[i + 4]!) ** 2 + (data[i]! - data[i + width * 4]!) ** 2;
    }
  }
  return sum;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
