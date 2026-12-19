/**
 * The photo test: how well does the AI count the real products?
 *
 *   npm run test:ai               the settings of the app
 *   npm run test:ai -- --compare  also "medium" resolution, and with one reference photo of each product
 *
 * Put about 20 photos from above and answers.json into test-photos/ (see answers.example.json). "counts" is how many
 * of each product are on the counter, in the order of "products". Needs a Mac, because sips makes the photos smaller.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { type Counted, RULES } from "../src/shared/count.ts";
import { AiError, countProducts, RESOLUTION, type Resolution } from "../src/worker/ai.ts";

const FOLDER = "test-photos";
const Answers = z.object({
  products: z.array(z.object({ name: z.string().min(1), looks: z.string(), reference: z.string().optional() })).min(1).max(8),
  photos: z.array(z.object({ file: z.string(), total: z.int().min(0), counts: z.array(z.int().min(0)) })).min(1),
});

const key = process.env.GEMINI_API_KEY;
if (!key) stop("Put GEMINI_API_KEY into .dev.vars first (see .dev.vars.example).");
if (!existsSync(join(FOLDER, "answers.json"))) stop(`Put your photos and answers.json into ${FOLDER}/ first (see answers.example.json).`);
const { products: listed, photos } = Answers.parse(JSON.parse(readFileSync(join(FOLDER, "answers.json"), "utf8")));
const wrong = photos.find((photo) => photo.counts.length !== listed.length);
if (wrong) stop(`${wrong.file} has ${wrong.counts.length} counts, but there are ${listed.length} products.`);

const products = listed.map((product, i) => ({ ...product, id: String(i) }));
const pictures = makeSmall(photos.map((photo) => photo.file));
await run(`${RESOLUTION} resolution, as in the app`, RESOLUTION);
if (process.argv.includes("--compare")) {
  await run("medium resolution", "medium");
  const files = products.map((product) => product.reference);
  if (files.every((file) => file !== undefined)) await run("with a reference photo of each product", RESOLUTION, makeSmall(files));
  else console.log('\nNo test with reference photos: every product needs a "reference" in answers.json.');
}

async function run(title: string, resolution: Resolution, references?: ArrayBuffer[]) {
  console.log(`\n=== ${title}`);
  const ms: number[] = [];
  let [right, totalRight, sureButWrong] = [0, 0, 0];

  // One after another, so the times are the same as in the app.
  for (const [p, photo] of photos.entries()) {
    const { seen, took } = await patiently(() => countProducts(key, pictures[p]!, products, resolution, references));
    ms.push(took);

    const mistakes: string[] = [];
    const check = (name: string, real: number, { n, chance }: Counted) => {
      if (n === real && chance >= RULES.sure) return true;
      if (n !== null && n !== real && chance >= RULES.sure) sureButWrong++;
      mistakes.push(`${name}: ${real} on the counter, AI says ${n ?? "can't tell"} (${chance.toFixed(2)})`);
      return false;
    };
    if (check("total", photo.total, seen.total)) totalRight++;
    for (const [i, { id, name }] of products.entries()) check(name, photo.counts[i]!, seen.products[id]!);

    if (!mistakes.length) right++;
    console.log(`${mistakes.length ? "WRONG" : "right"}  ${photo.file}  ${Math.round(ms.at(-1)!)} ms`);
    for (const mistake of mistakes) console.log(`         ${mistake}`);
  }

  console.log(`\nTotal and products right: ${right} of ${photos.length}. Total right: ${totalRight} of ${photos.length}.`);
  console.log(`Sure, but wrong: ${sureButWrong} (dangerous). Average time ${Math.round(ms.reduce((a, b) => a + b) / ms.length)} ms, slowest ${Math.round(Math.max(...ms))} ms.`);
}

/** A free key allows about 24 pictures a minute. So wait when there are too many, and measure only the answer itself. */
async function patiently<T>(request: () => Promise<T>): Promise<{ seen: T; took: number }> {
  for (let tries = 1; ; tries++) {
    const began = performance.now();
    try {
      return { seen: await request(), took: performance.now() - began };
    } catch (error) {
      const canWait = error instanceof AiError && (error.problem === "busy" || error.problem === "ai") && tries < 6;
      if (!canWait) throw error;
      console.log(`       ${error.message}. Trying again${error.problem === "busy" ? " in 20 seconds" : ""}.`);
      if (error.problem === "busy") await new Promise((resolve) => setTimeout(resolve, 20_000));
    }
  }
}

/** The same size and quality as the pictures from the phone. */
function makeSmall(files: string[]): ArrayBuffer[] {
  const folder = mkdtempSync(join(tmpdir(), "checkmatch-"));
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
