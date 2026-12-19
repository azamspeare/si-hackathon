/**
 * The photo test: how well does the AI see real food?
 *
 *   npm run test:ai               the settings of the app
 *   npm run test:ai -- --compare  also other resolutions, and items without "What it looks like"
 *
 * Put photos and photos.json into test-photos/ (see photos.example.json). "counts" is how many of each item
 * a person can see in the photo, in the order of "items". Needs a Mac, because sips makes the photos smaller.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { type Item, RULES } from "../src/shared/decide.ts";
import { lookAt, RESOLUTION, type Resolution } from "../src/worker/ai.ts";

const FOLDER = "test-photos";
const Test = z.object({
  items: z.array(z.object({ name: z.string(), looks: z.string(), qty: z.int().min(1).max(9) })).min(1),
  photos: z.array(z.object({ file: z.string(), counts: z.array(z.int().min(0)), package: z.enum(["open", "closed", "none"]) })).min(1),
});

const key = process.env.GEMINI_API_KEY;
if (!key) stop("Put GEMINI_API_KEY into .dev.vars first (see .dev.vars.example).");
if (!existsSync(join(FOLDER, "photos.json"))) stop(`Put your photos and photos.json into ${FOLDER}/ first (see photos.example.json).`);
const { items, photos } = Test.parse(JSON.parse(readFileSync(join(FOLDER, "photos.json"), "utf8")));
const wrong = photos.find((photo) => photo.counts.length !== items.length);
if (wrong) stop(`${wrong.file} has ${wrong.counts.length} counts, but there are ${items.length} items.`);

const pictures = makeSmall(photos.map((photo) => photo.file));
const compare = process.argv.includes("--compare");
await run(`${RESOLUTION} resolution, as in the app`, items, RESOLUTION);
if (compare) {
  for (const other of (["low", "medium", "high"] as const).filter((r) => r !== RESOLUTION)) await run(`${other} resolution`, items, other);
  await run('without "What it looks like"', items.map((item) => ({ ...item, looks: "" })), RESOLUTION);
}

async function run(title: string, order: Item[], resolution: Resolution) {
  console.log(`\n=== ${title}`);
  const ms: number[] = [];
  let right = 0;
  let falseSeen = 0;
  let notSeen = 0;
  let packageWrong = 0;

  // One after another, so the times are the same as in the app.
  for (const [p, photo] of photos.entries()) {
    const began = performance.now();
    const look = await lookAt(key, pictures[p]!, order, [], resolution);
    ms.push(performance.now() - began);

    const mistakes: string[] = [];
    order.forEach(({ name, qty }, i) => {
      const real = Math.min(photo.counts[i]!, qty);
      const seen = look.seen[i]!.filter((chance) => chance >= RULES.sure).length;
      if (seen === real) return;
      if (seen > real) falseSeen++;
      else notSeen++;
      mistakes.push(`${name}: ${real} in the photo, AI saw ${seen} (at least 1, 2, ...: ${look.seen[i]!.join(", ")})`);
    });
    const pack = look.open >= RULES.sure ? "open" : look.closed >= RULES.sure ? "closed" : "none";
    if (pack !== photo.package) {
      packageWrong++;
      mistakes.push(`package: ${photo.package}, AI saw ${pack} (open ${look.open}, closed ${look.closed})`);
    }
    if (!mistakes.length) right++;
    console.log(`${mistakes.length ? "WRONG" : "right"}  ${photo.file}  ${Math.round(ms.at(-1)!)} ms`);
    for (const mistake of mistakes) console.log(`         ${mistake}`);
  }

  console.log(`\n${right} of ${photos.length} photos right. Average time ${Math.round(ms.reduce((a, b) => a + b) / ms.length)} ms, slowest ${Math.round(Math.max(...ms))} ms.`);
  console.log(`False "seen": ${falseSeen} (dangerous, can give a wrong green). Not seen: ${notSeen}. Package wrong: ${packageWrong}.`);
}

/** The same size and quality as the pictures from the camera. */
function makeSmall(files: string[]): ArrayBuffer[] {
  const folder = mkdtempSync(join(tmpdir(), "joyida-"));
  try {
    return files.map((file, i) => {
      const small = join(folder, `${i}.jpg`);
      execFileSync("sips", ["-Z", "512", "-s", "format", "jpeg", "-s", "formatOptions", "65", join(FOLDER, file), "--out", small], { stdio: ["ignore", "ignore", "inherit"] });
      return new Uint8Array(readFileSync(small)).buffer;
    });
  } finally {
    rmSync(folder, { recursive: true });
  }
}

function stop(message: string): never {
  console.error(message);
  process.exit(1);
}
