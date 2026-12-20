# CheckMatch

Checks the cash register in a shop. A phone above the counter counts the products. If the cashier enters more or fewer products, the register warns before the customer pays. The full description is in [PRODUCT.md](../PRODUCT.md).

## Start

```bash
cd checkmatch
npm install
cp .dev.vars.example .dev.vars   # put your Gemini key into it
npm run dev
```

Open the link in Chrome. To try it without a phone, click the QR code and put the new page into its own window next to the register. It uses the camera of the laptop. A real phone opens its camera only on the live link, because it needs HTTPS.

| Command | What it does |
|---|---|
| `npm run dev` | Starts the app and a local database |
| `npm test` | Runs all tests. They never call Google |
| `npm run check` | Checks the types |
| `npm run test:ai` | The photo test with the real AI. Add `-- --compare` to compare settings |
| `npm run deploy` | Puts the app online |
| `npm run db:remote` | Updates the live database after a new file in `migrations/` |

The first time online: `npm run db:remote`, `npm run deploy`, `npx wrangler secret put GEMINI_API_KEY`. Then open `/api/health`. It must say `ok`.

| Page | For |
|---|---|
| `/` | The register |
| `/camera?room=CODE` | The phone. The QR code opens it |
| `/products` | Names, prices, and what each product looks like |
| `/test` | Test mode: is the count right? |
| `/stats` | The totals. Open the site once with `?team=1` on our laptop, so our own sales don't count |

## One sale

1. The customer puts the products down. The camera counts them, and the laptop says "Counted: 4. Now enter the products".
2. The cashier enters them. Nothing is said about the register yet.
3. **Pay** takes a fresh picture and compares. Green: everything matches. Red: not entered, or entered too often.

For the third demo step, enter all products and then one of them again. If the cashier enters Cola twice **instead of** Tea, the total is right, so the warning is only amber.

## Where things are

| File | Job |
|---|---|
| `src/shared/compare.ts` | Compares the register with the counter. Word for word from PRODUCT.md |
| `src/shared/count.ts` | Decides when a count is steady. All limits are in `RULES` |
| `src/shared/sale.ts` | One sale from the first product to the payment, and every warning |
| `src/worker/ai.ts` | The questions to Gemini Decision 2 |
| `src/worker/boxes.ts`, `src/client/boxes.ts` | The frames with names around the products. Only for the eye |
| `src/worker/room.ts` | Connects the laptop with the phone |
| `src/client/watch.ts` | Decides when the phone sends a picture. `TOKENS_PER_MINUTE` sets the speed |
| `src/client/texts.ts` | All texts in Uzbek, Russian and English |

## Our numbers

Measured on 19 December 2026 with a free Gemini key. The photos are from a research dataset of checkout counters, seen from above, with 3 to 9 products. They aren't in this repository. **Our own products aren't tested yet.**

**How well the AI counts all products, 30 photos**

| Picture | Right | Sure, but wrong |
|---|---|---|
| 1024 px, `high` | 29 | 0 |
| **512 px, `high` (the app)** | **29** | **0** |
| 768 px, `medium` | 27 | 2 |
| 512 px, `low` | 26 | 4 |

**How well it counts each product, 30 photos with 7 products in the list**

| On the counter | None | One | Two | Three |
|---|---|---|---|---|
| Right | 102 of 106 | 49 of 49 | 15 of 19 | 36 of 36 |

The wrong "two" is mostly one product that lies once on its front and once on its back.

**Frames around the products, 30 photos with 195 products**

| What draws the frames | Found | Too many | Right name | Time, middle |
|---|---|---|---|---|
| **Gemini 3.5 Flash-Lite (the app)** | **194** | **0** | **186** | 2.9 s |
| Gemini 3.1 Flash-Lite (the backup) | 194 | 0 | 186 | 2.5 s |
| OWLv2 on the device, 163 MB | 171 | 9 | not measured | not measured |
| D-FINE small on the device, 42 MB | 120 | 15 | has no names | not measured |

In the app the frames came 1.6 to 3.4 seconds after the products were put down. When the phone shakes in a hand, the frames follow the products. In a test with up to 4 % of the picture to each side they never disappeared, and were 1 to 4 px from the right place. A stand is still better, because the pictures are sharper.

**Whole sales in the real app with the real AI: 8 photos, 3 sales with each**

| Sale | Right result | No clear result | Wrong result | Time, middle | Time, slowest |
|---|---|---|---|---|---|
| Honest | 5 green | 3 amber | 0 | 1.4 s after **Pay** | 2.1 s |
| One product skipped | 5 red | 3 amber | 0 | 1.6 s after **Pay** | 3.0 s |
| One product entered too often | 5 red | 3 without a warning | 0 | 2.9 s after the click | 3.9 s |

- It was never green for a sale with a difference, and never red for an honest sale.
- These 24 sales were before the new words of the total question, and "entered too often" still came before **Pay**. With today's app we only tried one sale of each kind, with one photo and a shaking phone. All 3 were right, 0.8 to 1.3 s after **Pay**, and the count was ready 1.6 to 2.3 s after the products were put down.
- Our goal is a warning in under 3 seconds. After 3 seconds without a clear picture the warning is amber.
- With one reference photo of each product, 4 of 6 photos were completely right instead of 1 of 6. But the total was right in 5 instead of 6, and an answer took 1.6 s instead of 0.8 s. The app doesn't use them yet. Decide with `npm run test:ai -- --compare` and our own products.
- With 8 products the AI couldn't decide between 7 and 8. So the demo should have 4 to 6 products with space between them.
- A picture with 6 products costs about 2,050 tokens. Every other product in the list adds about 130, so the 7 examples cost about 2,200. A free key allows 50,000 a minute, so about 22 pictures. A sale needs about 4 to 7 pictures when new products are put down, and 2 to 4 when the same products stay on the counter.
- With the real AI and a free key, 4 sales without a break were right. Then the limit was empty, and the next 2 were amber. A person is slower than this test, but for a shop, or a demo where many people try it, turn on billing.

## Decisions that differ from PRODUCT.md, or that it left open

**Warnings**

- `compare` is unchanged, but by itself it showed green when the cashier left out a product and bagged it before **Pay**. So `sale.ts` looks first if the counter has fewer products than before. Then it says "4 were on the counter, now 3", in amber.
- **Pay** needs a picture that was taken after the click. When nothing moved, one that agrees with the last two is enough. **New sale** works the same way. If the answer takes longer than a second, the phone sends another one. The laptop sends a number to the phone, and the phone sends it back with every new picture. So no clocks have to agree.
- If the total is right but one product looks like another, the warning is amber: "Check by hand: Tea or Water?". The AI can mix them up, and a mistake must not accuse an honest person.
- PRODUCT.md has one text, "I can't see clearly", when there is no result. Now there are three, because each needs another answer: "I can't see clearly" (the picture), "I don't recognise some products" (the product list) and "The AI hasn't answered yet" (the limit or the internet).
- If the entered products alone make up the total, the AI only imagined any other product, and it is ignored. The total was right much more often than the names.
- PRODUCT.md warns before **Pay** when a product was entered too often. Now every warning comes after **Pay**: first the camera counts, then the cashier enters, then one comparison. The cashier can correct a wrong click in peace, and the payment still stops in time.
- The products can be entered before the count is ready. So a slow AI never blocks the register.

**Camera**

- The question about the total has other words than in PRODUCT.md. With "a shop counter seen from above" the AI was only 47 to 84 % sure about two empty bottles on a dark table, seen from the front. With the new words it's 99 % sure. On the 30 photos from above both were right and sure 29 times, and never sure about a wrong number.
- When the AI isn't sure, the phone sends 3 more pictures of the same scene and then one every 2 seconds. Before, it used up the free limit, and the next change had to wait for 5 seconds.
- Pictures are 512 px, not 1024. On 30 photos they were counted equally well, and the answer came faster.
- Up to 3 pictures are on the way together, because a steady count needs 3. While a hand moves the phone waits. While nothing changes there is one every 2 seconds, but with a free key only about 3 a minute, so the limit is there when a sale needs it.
- The phone adds up what it used in the last 60 seconds. Failed pictures don't count. When half of the limit is used, a new scene gets one picture instead of three, and a quarter is always kept for **Pay** and **New sale**.
- A phone in a hand makes many new scenes. In a simulation with a free key, 4 sales in 40 seconds were all right with a normal hand, and 3 of 4 while walking. A stand is still better.
- The phone says "alive" every second. If that stops for 3 seconds, the laptop says "The camera isn't connected". Waiting for an answer of the AI would be wrong, because it sometimes takes longer than 3 seconds.
- Every question about a product also names the other products. Without them the AI took one product for another more than twice as often.

- The phone has a **Flashlight** button for a dark counter. It isn't in PRODUCT.md. It's only there when the browser says that it can switch the light: iPhones can since about iOS 17.5, and Chrome on Android can too. When another app comes to the front, the light goes off, and one tap turns it on again. Shiny packs can reflect it, so leave it off when there is enough light. **Not tested on a real phone yet.**

**Frames with names**

- PRODUCT.md only has Gemini Decision 2, but that one can't say where something is. So a second Gemini model draws the frames. It has its own limit, and a backup model when it's busy.
- The count and the warnings never use the frames. So a frame can have a wrong name while the count is right, and the other way round.
- Google keeps pictures for this model by default. The app always sends `store: false`, and a test checks it.
- The frames and their picture come to the laptop together. They follow a moving phone, and disappear as soon as something in the scene changes. So they are never around the wrong thing. `src/client/scene.ts` does that on the phone, without any AI.
- If Google has no time, there are no frames for a while, and no error message.

**Other**

- There are 7 example products instead of 6. The seventh is Orbit, a chewing gum.
- If a customer leaves before anything was entered, the counter starts from zero again. Nobody is told about it yet.
- `/stats` counts a mistake as caught only when the cashier fixed it after a red warning.
- In Uzbek texts, o‘ and g‘ are written with ‘ because the font doesn't have ʻ.
- The app before this one, Joyida, is in the Git history under the tag `joyida-v1`. The camera, the AI call and the sounds come from there.
