# CheckMatch

Checks the cash register in a shop. A phone takes a picture of the counter, and the AI counts the products in it. If the cashier enters more or fewer products, the register warns before the customer pays. The full description is in [PRODUCT.md](../PRODUCT.md).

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

1. The customer puts the products down. Point the phone at them and tap **Done**. The AI counts the products from the list in exactly this picture, and the phone says "Saved. Put the phone down". Other things, like a cup, don't count.
2. The cashier enters the products. Nothing is said about the register yet.
3. **Pay** compares the register with the saved count at once. Green: everything matches. Red: not entered, or entered too often.

A warning has a way **Back**: the register and the saved count stay, so the cashier can correct something and **Pay** compares again at once.

**New sale** brings the phone back to its live picture. **Count again** does the same without emptying the register.

For the third demo step, enter all products and then one of them again. If the cashier enters Cola twice **instead of** Tea, the total is right, so the warning is only amber.

## Where things are

| File | Job |
|---|---|
| `src/shared/compare.ts` | Compares the register with the counter. Word for word from PRODUCT.md |
| `src/shared/count.ts` | Decides which numbers of the AI count. All limits are in `RULES` |
| `src/shared/sale.ts` | One sale from the first product to the payment, and every warning |
| `src/worker/ai.ts` | The questions to Gemini Decision 2 |
| `src/worker/boxes.ts`, `src/client/boxes.ts` | The frames with names around the products. Only for the eye |
| `src/worker/room.ts` | Connects the laptop with the phone |
| `src/client/watch.ts` | Decides when the phone sends a picture, and which one "Done" keeps. `TOKENS_PER_MINUTE` sets the speed |
| `src/client/texts.ts` | All texts in Uzbek, Russian and English |

## Our numbers

Measured on 19 and 20 December 2026 with a free Gemini key. The photos are from a research dataset of checkout counters, seen from above, with 3 to 9 products. They aren't in this repository. Of our own products only Cola, Mars and Orbit are tested, with one photo from a dark room.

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

**A cup and an open candy next to Cola, Mars and Orbit**, with the picture of a real table as a shaking phone camera and the real AI:

| What counts | Saved 3 | Saved 4 | "Try again" |
|---|---|---|---|
| Everything on the table (before) | 0 of 4 | 2 | 2 |
| **Only products from the list (the app)** | **10 of 10** | 0 | 0 |

The AI was 94 to 99 % sure about each of the three products, but could never decide if the cup and the candy are products. Its total jumped between 4 and 5.

**Is one picture enough?** Measured when everything on the table still counted. One real answer for each of the 30 photos, compared with an honest sale, with every product left out once, and with every product entered once too often:

| Sale | Right result | Amber | "Try again" on the phone | Wrong result |
|---|---|---|---|---|
| Honest, 30 | 23 green | 6 | 1 | 0 |
| One product left out, 104 | 74 red | 26 | 4 | 0 |
| One product too often, 104 | 78 red | 22 | 4 | 0 |

- It was never green for a sale with a difference, and never red for an honest sale. Before, the app waited for three pictures that agree. That isn't needed.
- 9 whole sales in the app with the real AI and a shaking phone were all right: 6 with a photo of our own products (candies and labels in it were covered), 3 with a test photo. The count was saved 0.7 to 1.3 s after **Done**, and the result came at once after **Pay**. One time "Done" had to be tapped twice.
- With one reference photo of each product, 4 of 6 photos were completely right instead of 1 of 6. But the total was right in 5 instead of 6, and an answer took 1.6 s instead of 0.8 s. The app doesn't use them yet. Decide with `npm run test:ai -- --compare` and our own products.
- With 8 products the AI couldn't decide between 7 and 8. So the demo should have 4 to 6 products with space between them.
- A picture with 6 products costs about 2,050 tokens. Every other product in the list adds about 130, so the 7 examples cost about 2,200. A free key allows 50,000 a minute, so about 22 pictures. A sale needs about 2 to 4.
- In a simulation with a free key, 5 sales in half a minute were right on a stand, in a normal hand and while walking, and no picture was refused. But all phones share the limit. For a shop, or a demo where many people try it, turn on billing.

## Decisions that differ from PRODUCT.md, or that it left open

**Warnings**

- PRODUCT.md compares while the phone keeps watching. Then somebody must hold the phone all the time, and every small movement changes the count. So now it works like taking a photo: **Done** saves the count, and **Pay** compares with it. After that the phone can be put down, locked or closed.
- The price for this: what is added or taken away after **Done** isn't noticed, until somebody counts again.
- The laptop gives every sale a number, and the phone sends it back with its count. So a late count can never land in the next sale.
- **Pay** before **Done** is amber: "The count isn't saved yet". The result comes by itself after **Done**.
- If the total is right but one product looks like another, the warning is amber: "Check by hand: Tea or Water?". The AI can mix them up, and a mistake must not accuse an honest person.
- PRODUCT.md counts everything on the counter, and warns about a product that isn't in the list. Now only products from the list count, and other things get no frame and no warning. Before, a cup on the table was enough for "I can't see clearly" or a wrong total.
- The price for this: when the AI doesn't recognise a product from the list, and the cashier doesn't enter it either, nobody notices. So the descriptions in the list must be good.
- The AI is still asked how many things there are. When there are more than products from the list, "entered too often" is only amber and blames nobody, because the AI maybe didn't recognise one. When there are fewer, the AI saw one product as two.
- PRODUCT.md has one text, "I can't see clearly", when there is no result. Now the phone says that at once after **Done**, so one more tap helps. It only says it when a product from the list isn't clear.
- Every warning has a **Back** button. A correction by hand after a red warning counts as a caught mistake, but only the button "Add ..." also counts the saved money.
- If the entered products alone make up the total, the AI only imagined any other product, and it is ignored. The total was right much more often than the names.
- PRODUCT.md warns before **Pay** when a product was entered too often. Now every warning comes after **Pay**. The cashier can correct a wrong click in peace, and the payment still stops in time.
- The products can also be entered before **Done**. So a slow AI never blocks the register.

**Camera**

- The question about the total has other words than in PRODUCT.md. With "a shop counter seen from above" the AI was only 47 to 84 % sure about two empty bottles on a dark table, seen from the front. With the new words it's 99 % sure. On the 30 photos from above both were right and sure 29 times, and never sure about a wrong number.
- Pictures are 512 px, not 1024. On 30 photos they were counted equally well, and the answer came faster.
- Before **Done** there is one picture for every new scene, for the live count on both screens. While nothing changes there is one every 2 seconds, but with a free key fewer, so there is always enough for **Done**.
- **Done** takes the sharpest picture of the last 0.3 seconds. Without an answer the phone asks again after 1.5 and 3.5 seconds, and the first answer counts.
- The phone says "alive" every second. If that stops for 3 seconds, the laptop says "The camera isn't connected". Waiting for an answer of the AI would be wrong, because it sometimes takes longer than 3 seconds.
- Every question about a product also names the other products. Without them the AI took one product for another more than twice as often.
- The phone has a **Flashlight** button for a dark counter. It isn't in PRODUCT.md. It's only there when the browser says that it can switch the light: iPhones can since about iOS 17.5, and Chrome on Android can too. When another app comes to the front, the light goes off, and one tap turns it on again. Shiny packs can reflect it, so leave it off when there is enough light. **Not tested on a real phone yet.**

**Frames with names**

- PRODUCT.md only has Gemini Decision 2, but that one can't say where something is. So a second Gemini model draws the frames. It has its own limit, and a backup model when it's busy.
- The count and the warnings never use the frames. So a frame can have a wrong name while the count is right, and the other way round.
- Google keeps pictures for this model by default. The app always sends `store: false`, and a test checks it.
- The frames and their picture come to the laptop together. Before **Done** they follow a moving phone, and disappear as soon as something in the scene changes. After it they stay on the saved picture. So they are never around the wrong thing. `src/client/scene.ts` does that on the phone, without any AI.
- If Google has no time, there are no frames for a while, and no error message.

**Other**

- There are 7 example products instead of 6. The seventh is Orbit, a chewing gum. The descriptions of Cola, Chocolate and Orbit fit the products that we bought.
- `/stats` counts a mistake as caught only when the cashier fixed it after a red warning.
- In Uzbek texts, o‘ and g‘ are written with ‘ because the font doesn't have ʻ.
- The app before this one, Joyida, is in the Git history under the tag `joyida-v1`. The camera, the AI call and the sounds come from there.
