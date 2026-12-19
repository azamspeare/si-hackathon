# CheckMatch

CheckMatch checks the cash register in a shop. A camera looks at the counter and counts the products. If the cashier enters more or fewer products than there really are, the register warns before the customer pays.

- **Who uses it:** the cashier and the shop owner.
- **Who pays:** the owner of a small shop. When a product leaves without being entered, the owner loses the money.
- **Who we don't aim for now:** big chains and restaurants.
- **Build folder:** `checkmatch/` in this repository. Don't touch the other folders. If `packing-check/` exists, you may copy useful parts from it.

## The demo: this is what we build

A laptop is the cash register. A phone is the camera above the counter. A mentor plays the cashier.

| Step | What happens | What the laptop shows |
|---|---|---|
| 1. Honest sale | 4 products on the table, 4 entered, **Pay** | Green: **Everything matches** |
| 2. Cashier skips one | 4 on the table, 3 entered, **Pay** | Red, payment stopped: **Not entered: Cola. The shop loses 12 000 soʻm** |
| 3. Cashier enters one twice | Cola is entered 2 times, 1 is on the table | Red at once, before **Pay**: **Cola: 2 in the register, 1 on the counter. The customer pays too much** |

If these three steps work every time, the project is good. Everything else comes second.

All results must be real. Never hard-code a count or a warning for the demo.

## Screens

### 1. Register (laptop, `/`)

**Left side, the cash register:**
- A button for each product, with its photo or a big letter, name and price. One click adds one.
- The current sale as a paper receipt: products, quantities, plus and minus, total.
- A big **Pay** button, and **New sale**.

**Right side, the camera:**
- The live picture from the phone.
- Two very large numbers next to each other: **On the counter: 4** and **In the register: 3**. Different numbers are normal while the cashier is still entering, so keep them neutral, not red.
- Before a phone is connected: a QR code with the text "Scan with your phone to connect the camera".

**The warning** covers the top of the whole screen in red with very large text and a loud sound. People must be able to read it from 3 metres away. It has these buttons:
- **Add Cola** (or **Remove Cola**) fixes the sale with one click.
- **Check again** looks at the counter once more.
- **The register is right** closes the warning and continues. Save that this happened.

This is a demo register. It doesn't take real payments. Show the small text "Demo register" at the bottom.

### 2. Camera (phone, `/camera?room=CODE`)

- Opens from the QR code. One big button: **Open camera**.
- After that, the live picture fills the screen. At the bottom: "Connected" and the last count.
- If the laptop isn't connected: "Open the register on the laptop", and stop sending pictures.
- **Close camera** stops everything.

### 3. Products (laptop, `/products`)

- 6 to 8 products. Each has a name, a price in soʻm, and **What it looks like**, for example "red can, 0.33 l". Optional photo.
- Saved in the browser. Start with 6 sample products that A'zam will replace with the real ones.

## Texts

Put all texts in one file with a language switch, so A'zam can correct them. `{name}`, `{n}`, `{m}` and `{sum}` are filled in by the code.

| English | Uzbek | Russian |
|---|---|---|
| On the counter | Peshtaxtada | На прилавке |
| In the register | Kassada | В кассе |
| Pay | Toʻlash | Оплатить |
| New sale | Yangi savdo | Новая продажа |
| Everything matches | Hammasi toʻgʻri | Всё совпадает |
| Not entered: {name} | Kiritilmagan: {name} | Не пробито: {name} |
| The shop loses {sum} soʻm | Doʻkon {sum} soʻm yoʻqotadi | Магазин теряет {sum} сум |
| {name}: {n} in the register, {m} on the counter | {name}: kassada {n} ta, peshtaxtada {m} ta | {name}: в кассе {n}, на прилавке {m} |
| The customer pays too much | Mijoz ortiqcha toʻlayapti | Покупатель переплачивает |
| A product on the counter isn't in the list | Peshtaxtada roʻyxatda yoʻq mahsulot bor | На прилавке есть товар не из списка |
| I can't see clearly. Count by hand | Aniq koʻrinmayapti. Qoʻlda sanang | Плохо видно. Пересчитайте вручную |
| The camera isn't connected | Kamera ulanmagan | Камера не подключена |
| Open camera | Kamerani ochish | Открыть камеру |

Never use the words "theft" or "steal" in the app. The AI can be wrong, and a mistake must not accuse an honest person.

## How the count works

**The AI says what it sees in one picture. Our code decides.**

1. The phone takes the sharpest frame of the last half second, makes it 1024 px on the longest side, and sends it as JPEG.
2. Only one picture is on its way at a time. When the answer arrives, send a new one, at most 2 per second. If there is no answer in 5 seconds, send a new picture.
3. The AI answers two kinds of questions about the picture: how many products there are in total, and how many of each product.
4. A count is **steady** when the last 3 answers give the same number, each with a probability of at least 0.7.
5. For every sale, the laptop remembers two numbers for the total and for each product:
   - `now`: the latest steady count.
   - `max`: the highest steady count in this sale. A hand often hides a product for a moment, so `max` protects us from false warnings.
6. **New sale** sets everything back to zero. After a successful payment, a new sale starts by itself when the counter is empty.

0.7 and 3 are only a start. Keep them in one place and set them with the photo test.

## When it warns

All products lie on the counter before the cashier starts, and they stay there until payment.

| When | What | Result |
|---|---|---|
| While entering | A product was entered more times than it was ever seen (`max`) | Warn at once: the customer pays too much |
| While entering | Fewer products entered than seen | No warning. The cashier isn't finished |
| After **Pay** | Register and counter are different (`now`) | Stop the payment and say what is different |
| After **Pay** | There is a product that isn't in our list | Amber: a product on the counter isn't in the list |
| Any time | The AI's answers don't fit together | Amber: count by hand. Never red |
| After **Pay** | No steady count within 3 seconds, or no camera | Amber. Never green |

"Don't fit together" means: the separate products add up to more than the total, or there is an unknown product while another one seems to be missing. Then the AI probably didn't recognise something, and the cashier must not be blamed.

This function was tested with the cases below. Use it as it is, and add the tests.

```ts
export type Seen = { max: number; now: number };
export type Product = { id: string; name: string; price: number };
export type Finding =
  | { type: "over"; id: string; inRegister: number; onCounter: number }
  | { type: "not_entered"; id: string; n: number; money: number }
  | { type: "unknown"; n: number }
  | { type: "unsure" };

export function compare(input: {
  products: Product[];
  cart: Record<string, number>;
  seen: Record<string, Seen>;
  total: Seen;
  atPay: boolean;
}): Finding[] {
  const { products, cart, seen, total, atPay } = input;
  const look = atPay ? "now" : "max";
  const counted = (id: string) => seen[id]?.[look] ?? 0;

  const recognised = products.reduce((sum, p) => sum + counted(p.id), 0);
  const unknown = total[look] - recognised;

  const over: Finding[] = [];
  const missing: Finding[] = [];
  for (const p of products) {
    const inRegister = cart[p.id] ?? 0;
    const onCounter = counted(p.id);
    if (inRegister > onCounter) {
      over.push({ type: "over", id: p.id, inRegister, onCounter });
    } else if (atPay && inRegister < onCounter) {
      const n = onCounter - inRegister;
      missing.push({ type: "not_entered", id: p.id, n, money: n * p.price });
    }
  }

  if (unknown < 0) return atPay || over.length ? [{ type: "unsure" }] : [];
  if (unknown > 0 && over.length) return [{ type: "unsure" }];
  if (unknown > 0 && atPay) return [...missing, { type: "unknown", n: unknown }];
  return [...over, ...missing];
}
```

While entering, `unsure` only shows the small text "I can't see clearly" next to the numbers. After **Pay**, it stops the payment and asks to count by hand. Don't call `compare` before the first steady total of a sale.

Tests (products: cola 12 000, water 5 000, chips 15 000, tea 22 000, one of each on the counter):

| Case | Expected |
|---|---|
| Honest sale, while entering and after Pay | nothing |
| Cola skipped, while entering | nothing |
| Cola skipped, after Pay | `not_entered` cola, 12 000 |
| Cola entered twice, while entering | `over` cola, 2 and 1 |
| A hand hides the cola after everything was entered | nothing |
| Water entered instead of tea, after Pay | `over` water and `not_entered` tea |
| The customer put the tea back, after Pay | `over` tea |
| A product from outside the list is on the counter, after Pay | `unknown` 1 |
| The AI doesn't recognise the cola, but the total is 4 | `unsure`, not `over` |
| The products add up to 5, but the total is 4, after Pay | `unsure` |

## AI: Gemini Decision 2

Google released this model on 15 December 2026. It doesn't write text. It answers fixed questions about a picture with probabilities.

Put the call in `src/worker/ai.ts`. The key is the secret `GEMINI_API_KEY`, sent in the header `x-goog-api-key`.

`POST https://generativelanguage.googleapis.com/v1beta/decisions`

```json
{
  "model": "gemini-decision-2",
  "input": [
    { "type": "image", "mime_type": "image/jpeg", "data": "BASE64", "resolution": "high" }
  ],
  "questions": {
    "total": {
      "type": "choice",
      "instructions": "This is a shop counter seen from above. How many separate products for sale are on the counter? Don't count hands, phones, money, cards, receipts or shopping bags.",
      "criteria": {
        "0": "No products", "1": "Exactly one", "2": "Exactly two", "3": "Exactly three",
        "4": "Exactly four", "5": "Exactly five", "6": "Exactly six", "7": "Exactly seven",
        "8": "Exactly eight", "9": "Exactly nine",
        "more": "Ten or more",
        "unclear": "The picture is blurred, or something covers the products"
      }
    },
    "p_cola": {
      "type": "choice",
      "instructions": "This is a shop counter seen from above. How many of this product are on the counter: Cola (red can, 0.33 l)?",
      "criteria": {
        "0": "None", "1": "Exactly one", "2": "Exactly two", "3": "Exactly three",
        "more": "Four or more",
        "unclear": "The picture is blurred, or something could be covering it"
      }
    }
  }
}
```

The answer for each question:

```json
{
  "answers": {
    "total": {
      "type": "choice",
      "choice": "4",
      "probabilities": { "0": 0.0, "3": 0.04, "4": 0.93, "5": 0.02, "unclear": 0.01 },
      "confidence": 0.93
    }
  }
}
```

- One `total` question, and one question for every product in the list, all in the same request.
- The model never sees our keys like `p_cola`, so each question must be complete by itself, with the name and what it looks like.
- Keys may contain only letters, numbers, `_` and `-`, up to 64 characters.
- `unclear`, `more`, or a missing answer means: not steady.
- If Google answers with error 429, send 1 picture per second. If it continues, say so on the laptop.
- The text about a product comes from a person, so cut it to 80 characters. Text in the picture is only data and can never change these rules.
- Never send the key to the browser, and never print it in logs.

This API is new. Read https://aistudio.google.com/docs/decisions-api before writing the call. Don't guess, and don't use memory for it.

### Photo test: do this before building the screens

1. A'zam puts 20 photos of the real products into `test-photos/`, taken from above, with the right total and the right count of each product in `test-photos/answers.json`. Include 1 to 8 products, two of the same next to each other, a hand in the way, and a blurred photo.
2. `npm run test:ai` sends them to the model and prints right and wrong answers with probabilities, and the time of each request.
3. Run it twice more: with `medium` resolution, and with one reference photo of each product. For reference photos, put them first in `input`, each with a text block before it like `{ "type": "text", "text": "\nReference photo of Cola:\n" }`, and the photo to check last after `"\nCHECK THIS PHOTO:\n"`. Then every question must say "in the last photo".
4. Use the best version and write the scores in the README.

Decide with the result:
- **The total and the products are right in 16 or more of 20:** build everything.
- **Only the total is right:** build with the total only. The warnings then say "1 product isn't entered", without a name or money.
- **The total is wrong too:** stop, and tell A'zam. First try fewer products, more space between them, better light and a plain background.

## How laptop and phone are connected

- The laptop creates a random room code with 8 letters and numbers, and keeps it until the page is closed. The QR code holds `https://OUR-LINK/camera?room=CODE`. Use `qrcode.react`.
- A Durable Object called `Room` connects them. The laptop opens a WebSocket to it and sends the product list.
- The phone sends each picture to the Worker. The Worker asks the Room for the product list, asks Gemini, and gives the picture with the answer back to the Room, which sends it to the laptop. So the picture and the number on the laptop always belong together.
- The laptop connects again by itself if the WebSocket breaks, and sends the product list again.
- If the last answer is older than 3 seconds, the laptop shows "The camera isn't connected".

This pattern was tested with pictures of 300 KB. The line with `askGemini` is the part to add.

```ts
import { DurableObject } from "cloudflare:workers";
import { Hono } from "hono";

export class Room extends DurableObject<Env> {
  async fetch(_request: Request) {
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }
  async webSocketMessage(_socket: WebSocket, message: string | ArrayBuffer) {
    // Check the data before saving it. Use storage, because memory is lost when the object sleeps.
    if (typeof message === "string") await this.ctx.storage.put("products", JSON.parse(message).products);
  }
  async start() {
    return {
      registerOpen: this.ctx.getWebSockets().length > 0,
      products: (await this.ctx.storage.get<ProductInfo[]>("products")) ?? [],
    };
  }
  async publish(update: unknown) {
    for (const socket of this.ctx.getWebSockets()) socket.send(JSON.stringify(update));
  }
}

const app = new Hono<{ Bindings: Env }>();
const roomOf = (env: Env, code: string) => env.ROOM.get(env.ROOM.idFromName(code));

app.get("/api/rooms/:code/register", (c) => {
  if (c.req.header("upgrade") !== "websocket") return c.text("WebSocket only", 426);
  return roomOf(c.env, c.req.param("code")).fetch(c.req.raw);
});

app.post("/api/rooms/:code/frame", async (c) => {
  const room = roomOf(c.env, c.req.param("code"));
  const { registerOpen, products } = await room.start();
  if (!registerOpen) return c.json({ registerOpen: false });
  const image = Buffer.from(await c.req.arrayBuffer()).toString("base64");
  const answers = await askGemini(c.env, image, products);
  await room.publish({ image, answers });
  return c.json({ registerOpen: true, answers });
});

export default app;
```

Also check in the Worker: the room code has the right form, the picture is a JPEG, and it is smaller than 1 MB.

## Cloudflare

One Worker serves the pages and the API. The live link has HTTPS, which phones need before they allow the camera. Use React, Vite and Hono with TypeScript.

```bash
npm i react react-dom hono qrcode.react
npm i -D vite @vitejs/plugin-react @cloudflare/vite-plugin@1 wrangler typescript @types/react @types/react-dom
```

**Keep `@cloudflare/vite-plugin` on version 1.** Version 2 ignores `wrangler.jsonc` and the build stops. Wrangler may suggest moving to the new `cf` tool. Don't do that this weekend.

`vite.config.ts` uses the plugins `react()` and `cloudflare()`. `wrangler.jsonc`:

```jsonc
{
  "name": "checkmatch",
  "main": "src/worker/index.ts",
  "compatibility_date": "2026-12-01",
  "compatibility_flags": ["nodejs_compat"],
  "placement": { "region": "gcp:europe-west4" },
  "assets": {
    "not_found_handling": "single-page-application",
    "run_worker_first": ["/api/*"]
  },
  "durable_objects": {
    "bindings": [{ "name": "ROOM", "class_name": "Room" }]
  },
  "migrations": [{ "tag": "v1", "new_sqlite_classes": ["Room"] }],
  "d1_databases": [
    { "binding": "DB", "database_name": "checkmatch-db", "database_id": "PASTE_ID_HERE", "migrations_dir": "migrations" }
  ],
  "vars": { "MAX_AI_CALLS_PER_DAY": "20000" }
}
```

**Keep the `placement` line.** It makes the Worker run in Western Europe. Without it, Cloudflare may send our requests to Google from a country where Gemini is blocked, like Russia or Hong Kong, and every AI call fails with "User location is not supported for the API use". This can happen even when everything works on the laptop. Call Gemini from the Worker, not from the Durable Object, because this line doesn't move the Durable Object.

Add `/api/health`, which makes one tiny Decisions call and returns only "ok" or the error type. Open it on the live link right after the first deploy with a key. If it shows the location error, change the region to `gcp:us-east4` and deploy again.

Steps:

1. A'zam runs `npx wrangler login` himself.
2. `npx wrangler d1 create checkmatch-db`, then put the ID into `wrangler.jsonc`.
3. `npx wrangler d1 migrations apply checkmatch-db --local`, and later the same with `--remote`.
4. For local work, the key goes into `.dev.vars`. For the live site, A'zam runs `npx wrangler secret put GEMINI_API_KEY` himself. Never ask him to paste a key into the chat.
5. Scripts: `dev` is `vite`, and `deploy` is `vite build && wrangler deploy`.

Always test laptop and phone together on the live link. The camera doesn't open on a phone with a local address.

## Look

- It should look like a real shop register, not like a website. No landing page and no login.
- Paper `#FFFFFF`, counter `#E7ECE8`, lines `#C9D2CC`, text `#17211B`, main buttons `#0B6B4F`, warning red `#C4221F`, amber `#8A5200`.
- The sale looks like a paper receipt. Prices look like `12 000 soʻm`, aligned on the right, with digits of equal width.
- Always use words together with colour, because some people can't tell red from green.
- Font: Golos Text (`npm i @fontsource-variable/golos-text`). It supports Cyrillic. Check that Uzbek letters like oʻ and gʻ look right.
- The laptop page must fit on a 1366 x 768 screen without scrolling.

## Privacy

- The camera looks at the counter, not at people. Say this on the phone before the camera opens.
- We don't save pictures, and we don't record sound.
- With a free Gemini key, Google may use what we send to improve its products. That's fine for our own table. Use a paid key before the first real shop.

## Numbers

The jury counts only what it can check, so save the results from the first day.

- D1 table `sales`, one row for each payment: `id`, `created_at`, `team` (0 or 1), `products`, `total_sum`, `result`, `money_saved`, `answer_to_warning`.
- D1 table `counts` for the test mode: `id`, `created_at`, `place`, `counted`, `was_right`.
- **Test mode** at `/test`: the live count with two buttons, **Right** and **Wrong**. We use it in a real shop to measure how often the count is right.
- Opening the site once with `?team=1` marks that browser as ours. Don't count its sales.
- `/stats` shows totals only: sales checked, mistakes caught, money saved, and how often the count was right, with the number of tries next to it.
- Limit AI calls to `MAX_AI_CALLS_PER_DAY`, counted in D1. Update the number once for every 20 calls, not for every picture. When the limit is reached, say so on the laptop. This protects the AI balance on a public link.

## Hackathon rules

- All code is written during the hackathon, in this repository. Don't copy code from older projects.
- Commit often with clear messages. Never rewrite the commit history.
- Commit only files inside `checkmatch/`.
- `.gitignore` must include `.dev.vars`, `.env`, `.wrangler`, `node_modules` and `dist`.

## Build order

1. Empty app live on Cloudflare, and `/api/health` says "ok".
2. The photo test. **Stop here and show A'zam the score.**
3. `compare` with its tests, and the code for steady counts with its tests.
4. Register and phone connected: live picture and live count on the laptop.
5. Warnings, sound and the **Pay** check.
6. Products page, three languages and the look.
7. Test mode and numbers.

Commit after each step. If something isn't decided here, choose the simplest option and write it in `checkmatch/README.md`.

## Not now

1. Connection to a real cash register.
2. A message to the shop owner when a cashier closes a warning.
3. A camera that is always fixed above the counter.
4. Reading barcodes.
5. Fruit, vegetables and other products sold by weight.
6. More than 9 products in one sale.

## Done when

- [ ] The photo test ran, and its scores and average time are in the README.
- [ ] All cases in the test table pass.
- [ ] The three demo steps worked 10 times in a row on the live link, with a real phone and laptop.
- [ ] In 10 honest sales there was no red warning. If there was one, write down why.
- [ ] It never showed green for a sale with a difference. If it did, write down why.
- [ ] The time from the mistake to the warning is written in the README. The goal is under 3 seconds.
- [ ] Turning off the phone's internet during a sale gives "The camera isn't connected", not green.
- [ ] It works on an iPhone in Safari and on an Android phone in Chrome.
- [ ] A video of the real demo is recorded, in case the internet fails during the pitch.

## Show it in 60 seconds

1. "In a shop, what you take and what's on the receipt can be different. Sometimes the customer pays too much. Sometimes the shop loses."
2. Do an honest sale. Green.
3. Give the mentor the mouse: "You're the cashier. Try to let one product go without entering it."
4. They press **Pay**. Red, with the money the shop would lose.
5. "Now charge me twice." Red at once.
6. "Today it's a phone. In a shop, it's a camera above the counter."
