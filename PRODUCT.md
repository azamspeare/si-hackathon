# Joyida (packing check)

Joyida checks a food order while it is being packed. Open the camera on a phone, pack the order in front of it, and close the camera. The screen then says what is missing, or that everything is good and the order can go.

The name comes from "Hammasi joyida", which means everything is in order.

- **Users:** people who pack delivery orders in restaurants.
- **Who pays:** the restaurant. A forgotten item means a refund, a second delivery or an angry customer.
- **Hackathon task:** Delever, "AI vision in restaurants".
- **What makes it different:** it needs only a phone. No special camera and no installation.
- **Build folder:** `packing-check/` in this repository. Don't touch the other folders.

## How it works

It's a website, opened on a phone. Three screens, nothing else.

### 1. Order

- A list of items with quantities, for example: 1 burger, 1 fries, 1 cola, 1 sauce.
- Add, change and remove items. Keep the last order in the browser, so it's ready for the next demo.
- Each item has an optional **What it looks like** field, like "small plastic cup with white sauce". It helps the AI a lot.
- One big button: **Open camera**.

### 2. Camera

- The live picture from the back camera fills the screen.
- The order list lies on top of the picture, at the bottom. Each item gets a tick by itself when the app has seen it, with a count like "1 of 2".
- A small sign shows that it's working: "Watching". If the internet or the AI stops, it says "Not watching" and why.
- Tapping an item ticks it by hand, for things a camera can't see.
- One big button: **Close camera**. This means: I'm finished, tell me the result.

### 3. Result

It appears right after the camera closes and fills the whole screen. If the last answer is still on its way, wait for it for up to 1.5 seconds and show "Checking".

| Result | Screen | Text | What you can do |
|---|---|---|---|
| Everything was seen | Green, happy sound | **Everything is good. You can deliver.** | New order |
| Something is missing | Red, loud sound | **You missed this:** and a list of the items | Open camera again |
| The app isn't sure | Amber, short sound | **Check by hand:** and a list of the items | Tap each item to confirm, or open camera again |
| The app didn't see enough | Grey | **I couldn't see the order. Open the camera again.** | Open camera again |

- If some items are missing and others are unsure, show red, with the missing items first and the unsure ones below.
- **Open camera again** continues the same order. What was already seen stays ticked. So when someone adds the sauce and shows it to the camera, the next result is green.
- The result must be readable from 2 metres away.
- Below the result, ask **Was this right?** with Yes and No.

Main texts:

| English | Uzbek | Russian |
|---|---|---|
| Everything is good. You can deliver. | Hammasi joyida. Yetkazib bersangiz boʻladi. | Всё на месте. Можно отправлять. |
| You missed this: | Bular yetishmayapti: | Не хватает: |
| Check by hand: | Qoʻlda tekshiring: | Проверьте вручную: |
| Open camera | Kamerani ochish | Открыть камеру |
| Close camera | Kamerani yopish | Закрыть камеру |

Put all texts in one file, so A'zam can correct them. A small language switch is on the Order screen.

## Live checking

It should feel like video, but the phone sends single pictures. The AI service answers one picture at a time and remembers nothing, so our code does the remembering.

- While the camera is open, send about 2 pictures per second. Only one request runs at a time. When an answer arrives, send a new picture, never an old one.
- The phone is held in a hand, so some pictures are blurred. From the last half second, choose the sharpest frame and send that one.
- Make the picture 768 px on the longest side, as JPEG, before sending.
- Use `facingMode: "environment"` and `playsinline` for the video, or the iPhone opens its own player. Keep the screen on with Wake Lock.
- The tap on **Close camera** allows the sound on iPhone. Vibrate only on Android, because websites can't vibrate an iPhone.
- Stop the camera completely when it closes, so the camera light goes off.

## How the result is decided

**The AI only says what it sees in one picture. Our code decides the result.** Put this in one small function with tests.

1. For each item, the AI gives a probability for each count: 0, 1, 2, more, or can't tell.
2. A count is accepted when its probability is at least 0.8 in 2 of any 3 pictures in a row.
3. For each item, remember the highest accepted count. Things disappear into the bag, so a later picture without the item changes nothing. Never add counts from different pictures together, because the same burger would be counted twice.
4. When the camera closes:
   - Remembered count is enough, or ticked by hand: **packed**.
   - Seen, but fewer than ordered: **check by hand**. Two burgers that go into the bag one after another look like one burger.
   - Never accepted, but the AI gave it at least 0.5 at some moment: **check by hand**.
   - Otherwise: **missing**.
5. If fewer than 5 pictures were answered: "I couldn't see the order".
6. If watching stopped for more than 5 seconds because of the internet or the AI, everything not yet seen is **check by hand**, not missing.
7. Never show green unless every item is packed.

The numbers 0.8 and 0.5 are only a start. Keep them in one place and set them with the photo test below.

**Known limits. Say them openly to mentors:**

- Put the food on the table first, then into the bag. The camera can't see inside a closed bag.
- It can't recognise what's inside a closed box. It needs to see the food, or a box that looks different.

## AI: Gemini Decision 2

Google released this model on 15 December 2026. It doesn't write text. It answers fixed questions about a picture with probabilities. Google reports 120 to 170 ms per request, before internet time.

Put the call in `src/worker/ai.ts`. The key is the secret `GEMINI_API_KEY`, sent in the header `x-goog-api-key`.

`POST https://generativelanguage.googleapis.com/v1beta/decisions`

```json
{
  "model": "gemini-decision-2",
  "input": [
    { "type": "image", "mime_type": "image/jpeg", "data": "BASE64", "resolution": "medium" }
  ],
  "questions": {
    "item_1": {
      "type": "choice",
      "instructions": "Someone is packing a food order. How many of this item can be seen in the picture, on the table, in a hand or in the open bag: sauce (small plastic cup with white sauce)?",
      "criteria": {
        "0": "None can be seen, and the view is clear",
        "1": "Exactly one",
        "2": "Exactly two",
        "more": "Three or more",
        "cant_tell": "Something could be hiding it, or the picture is blurred"
      }
    }
  }
}
```

The answer:

```json
{
  "answers": {
    "item_1": {
      "type": "choice",
      "choice": "1",
      "probabilities": { "0": 0.03, "1": 0.93, "2": 0.01, "more": 0.0, "cant_tell": 0.03 },
      "confidence": 0.93
    }
  }
}
```

- One question for each item in the order. The options go from 0 to the ordered number, plus `more` and `cant_tell`.
- The model never sees our keys like `item_1`, so each question must be complete by itself, with the name and what it looks like.
- `more` counts as enough.
- Check every answer before using it. A missing answer for an item means `cant_tell`.
- If Google says we send too much (error 429), send 1 picture per second. If it continues, show "Not watching" with the reason. Two pictures per second are 120 requests a minute, so check the limit of our key in Google AI Studio before the demo.
- Never send the key to the browser, and never print it in logs.

The format comes from https://aistudio.google.com/docs/decisions-api. This API is new, so read that page before writing the call. Don't guess, and don't use memory for it.

### Photo test: do this before building the camera

1. A'zam puts about 20 photos of a real table into `test-photos/`, with the right counts for each photo in one JSON file. Include missing items, a hand in the way, an open bag and a blurred photo. No people in the photos.
2. `npm run test:ai` sends them to the model and prints right and wrong answers with probabilities, and the time of each request.
3. Set 0.8 and 0.5 from these results. Compare `medium` with `high` resolution, and items with and without **What it looks like**.

If fewer than 16 of 20 photos are right, improve the descriptions, the light or the camera angle before writing more code.

## Cloudflare

One Worker serves both the page and the API. The live link has HTTPS, which phones need before they allow the camera. Use React, Vite and Hono with TypeScript.

```bash
npm i react react-dom hono zod
npm i -D vite @vitejs/plugin-react @cloudflare/vite-plugin@1 wrangler typescript @types/react @types/react-dom
```

**Keep `@cloudflare/vite-plugin` on version 1.** Version 2 ignores `wrangler.jsonc` and the build stops. Wrangler may suggest moving to the new `cf` tool. Don't do that this weekend.

`vite.config.ts` uses the plugins `react()` and `cloudflare()`. `wrangler.jsonc`:

```jsonc
{
  "name": "joyida",
  "main": "src/worker/index.ts",
  "compatibility_date": "2026-12-01",
  "compatibility_flags": ["nodejs_compat"],
  "placement": { "region": "gcp:europe-west4" },
  "assets": {
    "not_found_handling": "single-page-application",
    "run_worker_first": ["/api/*"]
  },
  "d1_databases": [
    { "binding": "DB", "database_name": "joyida-db", "database_id": "PASTE_ID_HERE", "migrations_dir": "migrations" }
  ],
  "vars": { "MAX_AI_CALLS_PER_DAY": "20000" }
}
```

**Keep the `placement` line.** It makes the Worker run in Western Europe. Without it, Cloudflare may send our requests to Google from a country where Gemini is blocked, like Russia or Hong Kong, and every AI call fails with "User location is not supported for the API use". This can happen even when everything works on the laptop.

Add `/api/health`, which makes one tiny Decisions call and returns only "ok" or the error type. Open it on the live link right after the first deploy with a key. If it shows the location error, change the region to `gcp:us-east4` and deploy again.

Steps:

1. A'zam runs `npx wrangler login` himself.
2. `npx wrangler d1 create joyida-db`, then put the ID into `wrangler.jsonc`.
3. `npx wrangler d1 migrations apply joyida-db --local`, and later the same with `--remote`.
4. For local work, the key goes into `.dev.vars`. For the live site, A'zam runs `npx wrangler secret put GEMINI_API_KEY` himself. Never ask him to paste a key into the chat.
5. Scripts: `dev` is `vite`, and `deploy` is `vite build && wrangler deploy`.

Test the camera on the live link with a real phone, not only on the laptop.

## Look

- Made for one phone held upright in one hand. All buttons are at the bottom, at least 56 px high.
- Red `#C22438`, green `#14714A`, amber `#8F5400`, text `#1C2333`, background `#E4EAF1`, paper `#FFFFFF`.
- The order looks like a paper receipt. The result screen is one solid colour with very large text.
- Always use words together with colour, because some people can't tell red from green.
- Font: Golos Text (`npm i @fontsource-variable/golos-text`). It supports Cyrillic. Check that Uzbek letters like oʻ and gʻ look right.
- No landing page, no menu, no login.

## Privacy

- Before the camera opens for the first time, show: "Point the camera at the food, not at people. We don't save the video and we don't record sound."
- We don't save any pictures.
- With a free Gemini key, Google may use what we send to improve its products. That's fine for our own demo table. Use a paid key before the first real restaurant.

## Real usage numbers

The jury only counts traction that can be checked, so record it from the first day.

- D1 table `orders`, one row for each result: `id`, `created_at`, `visitor` (a random ID from the browser), `team` (0 or 1), `items`, `result`, `was_right`, `pictures_sent`, `average_answer_ms`.
- Opening the site once with `?team=1` marks that browser as ours. Don't count it in the numbers.
- `/stats` shows totals only: orders checked, orders with something missing, and how often it was right.
- Add the pictures to the daily total once per order, not with one database write per picture. At `MAX_AI_CALLS_PER_DAY`, stop and say so. This protects the AI balance on a public link.

## Hackathon rules

- All code is written during the hackathon, in this repository. Don't copy code from older projects.
- Commit often with clear messages. Never rewrite the commit history.
- Commit only files inside `packing-check/`.
- `.gitignore` must include `.dev.vars`, `.env`, `.wrangler`, `node_modules` and `dist`.

## Build order

1. Empty app live on Cloudflare, and `/api/health` says "ok".
2. The photo test.
3. The function that decides the result, with tests.
4. The three screens with the live camera.
5. Sounds, the three languages and the look.
6. Usage numbers.

Commit after each step. If something isn't decided here, choose the simplest option and write it in `packing-check/README.md`.

## Not now

Don't build these until the idea is chosen. The first one comes first.

1. Show food that isn't in the order, like a salad nobody asked for.
2. Read the order from a receipt photo.
3. Get orders from Delever.
4. Send the manager a Telegram message.
5. Count things that go straight into the bag one by one.

## Done when

- [ ] The photo test ran, and its score and average time are in the README.
- [ ] Tests cover: everything seen, one item never seen, two ordered but one seen, an item seen earlier that is now in the bag, an unclear item, a break in the internet, fewer than 5 pictures, one strange answer, and ticking by hand.
- [ ] 10 real orders were packed in front of the phone, and at least 5 had something missing. The score is in the README, also if it's bad.
- [ ] It never said "You can deliver" when something was missing. If it did, write down why.
- [ ] The result appears within 2 seconds after **Close camera**.
- [ ] After a missing item, opening the camera again and showing it gives green.
- [ ] If the camera permission is refused, the app explains how to allow it.
- [ ] It works on an iPhone in Safari and on an Android phone in Chrome.

## Show it to mentors in 60 seconds

1. Put 4 or 5 things that look very different on the mentor's table, next to a bag.
2. Say: "Pack this order, but secretly leave one thing out."
3. Hold the phone a bit above the table, looking down. Ticks appear while they pack.
4. Close the camera. The phone says what they left out.
5. They add it, you open the camera again, and it says: "Everything is good. You can deliver."
6. Ask: "Which restaurant would let us try this today?"
