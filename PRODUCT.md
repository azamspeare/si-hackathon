# Joyida (packing check)

Joyida checks a food order while it is being packed. Open the camera on a phone, pack the order in front of it, and close the package. The app notices that the package is closed, stops by itself, and says what is missing, or that everything is good and the order can go.

The name comes from "Hammasi joyida", which means everything is in order.

- **Users:** people who pack delivery orders in restaurants.
- **Who pays:** the restaurant. A forgotten item means a refund, a second delivery or an angry customer.
- **Hackathon task:** Delever, "AI vision in restaurants".
- **What makes it different:** it needs only a phone. No special camera and no installation.
- **Build folder:** this repository. Don't touch the other folders in `si-hackathon/`.

## How it works

It's a website, opened on a phone. Three screens, nothing else.

### 1. Order

- A list of items with quantities, for example: 1 burger, 1 fries, 1 cola, 1 sauce.
- Add, change and remove items. Keep the last order in the browser, so it's ready for the next demo.
- Each item has an optional **What it looks like** field, like "small plastic cup with white sauce". It helps the AI a lot.
- One big button: **Open camera**.

### 2. Camera

- The live picture from the back camera gets all the space the list doesn't need, more than half of the phone. Nothing covers it, and the AI gets exactly the part the person sees.
- Below it is a card with the order in two columns: a sign, a count like "2/4" and a progress bar. Each item gets a tick by itself when the app has seen it.
- When the AI sees something new, the item's circle turns and the sign says "Checking". When it's sure, the item turns green with a short click, and corners with the item's name appear around it on the picture.
- A hint on the picture says what to do now: show the open package, pack the order, then "All here. Close the package".
- The sign shows that it's working: "Watching". If the internet or the AI stops, it says "Not watching", and the hint says why.
- Tapping an item ticks it by hand, for things a camera can't see. Tapping again removes the tick.
- **When the package is closed, the check ends by itself** and the result appears. Nobody has to touch the phone.
- One big button: **Close camera**. It's the backup, for when the app doesn't notice that the package is closed.
- One package per order for now.

### 3. Result

It appears right after the package or the camera is closed and fills the whole screen. After a tap on **Close camera**, if the last answer is still on its way, wait for it for up to 1.5 seconds and show "Checking".

| Result | Screen | Text | What you can do |
|---|---|---|---|
| Everything was seen | Green, happy sound | **Everything is good. You can deliver.** | New order |
| Something is missing | Red, loud sound | **You missed this:** and a list of the items. An item that was seen but left outside the package says "still on the table" | Open camera again, or tap an item after adding it |
| The app isn't sure | Amber, short sound | **Check by hand:** and a list of the items | Tap each item to confirm, or open camera again |
| The app didn't see enough | Grey | **I couldn't see the order. Open the camera again.** | Open camera again |

- If some items are missing and others are unsure, show red, with the missing items first and the unsure ones below.
- **Open camera again** continues the same order. What was already packed stays ticked. An item left on the table loses its tick, so the list shows what is still to do. So when someone adds the sauce and shows it to the camera, the next result is green.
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

- Send pictures when they matter: every 0.35 seconds while something changes or waits for proof, and every 2 seconds while nothing does. Two requests may overlap, so the second picture is on its way before the first answer is back. An older answer that comes last is ignored.
- The phone compares the picture with the last two it sent, in 12 x 12 parts. A small shake changes every part a little, a new thing changes one part a lot.
- The phone is held in a hand, so some pictures are blurred. Of the frames since the last picture, send the sharpest one. A frame with something new always wins.
- Cut the picture to what the person sees, 512 px on the longest side, as JPEG. In our photo test 512 px saw food as well as 768 px, and the answer came 0.3 seconds earlier.
- The phone counts tokens itself and keeps a reserve for moments that wait for proof, so a free key is never used up before the package closes. `TOKENS_PER_MINUTE` in `src/client/watch.ts` is the only number to change after turning on billing.
- Use `facingMode: "environment"` and `playsinline` for the video, or the iPhone opens its own player. Keep the screen on with Wake Lock.
- The tap on **Open camera** allows the sound on iPhone, because the check usually ends without a tap. Vibrate only on Android, because websites can't vibrate an iPhone.
- Stop the camera completely when it closes, so the camera light goes off.

## How the result is decided

**The AI only says what it sees in one picture. Our code decides the result.** Put this in one small function with tests.

1. For each item, the AI gives a probability for each count: 0, 1, 2, more, or can't tell. Our code adds them up to "at least 1", "at least 2" and so on. If the AI is 45% sure of one burger and 45% sure of two, it's 90% sure there is at least one.
2. "At least this many" is accepted when its probability is 0.8 or more in 3 of any 4 pictures in a row. With 2 of 3, an AI that is wrong in 3% of pictures would give a false tick in about 1 of 5 one-minute orders. With 3 of 4 it's about 1 in 100. There is also a fast way for food: 0.95 or more in 2 pictures in a row. In our photo test the AI was never that sure about food that wasn't there (0 of 426).
3. For each item, remember the highest accepted count. Things disappear into the package, so a later picture without the item changes nothing. Never add counts from different pictures together, because the same burger would be counted twice.
4. In every picture the AI also says if the package is open or closed. The same 3 of 4 rule applies, without the fast way, because a hand that folds the bag can look like a closed bag. A closed package ends the check only if it was seen open first, after the camera was opened.
5. **Seen isn't packed.** A closed package hides what is inside, so an ordered item that can still be seen at the end is outside. This needs no extra question to the AI.
6. When the check ends, the first line that fits decides:
   - Ticked by hand: **packed**. Tick removed by hand: **missing**.
   - The package is closed and the item can still be seen: **missing**, "still on the table".
   - The camera was closed with the button and the item can still be seen: **check by hand**. It may be on the table or in the open package.
   - Remembered count is enough: **packed**.
   - Seen, but fewer than ordered: **check by hand**. Two burgers that go into the package one after another look like one burger.
   - Never accepted, but 0.5 or more in 2 of 4 pictures at some moment: **check by hand**.
   - Otherwise: **missing**.
7. If fewer than 5 pictures were answered: "I couldn't see the order", unless everything was ticked by hand.
8. If watching stopped for more than 5 seconds because of the internet or the AI, everything not yet seen is **check by hand**, not missing.
9. Never show green unless every item is packed.

The numbers are only a start. They are in `RULES` in `src/shared/decide.ts`. Set them with the photo test below.

**Known limits. Say them openly to mentors:**

- Every item must be in view for about 1.5 seconds before it goes into the package. With a free key it can take longer when things move all the time. The camera can't see inside a closed package.
- If someone shows an item and then hides it away from the table, the app thinks it was packed.
- A package that looks the same open and closed is hard to read. Then use the button.
- It can't recognise what's inside a closed box. It needs to see the food, or a box that looks different.

## AI: Gemini Decision 2

Google released this model on 15 December 2026. It doesn't write text. It answers fixed questions about a picture with probabilities. Google's docs give no exact answer time, and say nothing about how well it counts. The photo test measures both.

Put the call in `src/worker/ai.ts`. The key is the secret `GEMINI_API_KEY`, sent in the header `x-goog-api-key`.

`POST https://generativelanguage.googleapis.com/v1beta/decisions`

```json
{
  "model": "gemini-decision-2",
  "input": [
    { "type": "image", "mime_type": "image/jpeg", "data": "BASE64", "resolution": "low" }
  ],
  "questions": {
    "item_1": {
      "type": "choice",
      "instructions": "How many separate servings of this can be seen on the table, in a hand or in an open bag: sauce (small plastic cup with white sauce)?",
      "criteria": {
        "0": "None",
        "1": "One serving, even if it has many pieces",
        "2": "2 separate servings",
        "more": "More than 2",
        "cant_tell": "Hidden or blurred"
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
- `more` means more than ordered, and counts as enough.
- The word "servings" matters. Without it the AI counted single fries, and 15 of 45 single portions looked like two. With it, 2 of 45.
- One question about the package: open, closed, not in the picture, or can't tell.
- The AI can't give exact positions. For an item that was just seen, one more question asks in which ninth of the picture it is. The chances of all nine give a place that is off by about 9% of the picture. It's only for the label, never for the result.
- Check every answer before using it. A missing answer for an item means `cant_tell`.
- If Google says we send too much (error 429), wait twice as long after each refusal, up to 4 seconds. If it continues, show "Not watching" with the reason. **Use a paid key for the demo.** A free key allows 200 requests and 50,000 tokens a minute. One picture with 4 items is about 785 tokens (measured), so a free key allows about 60 pictures a minute, for all phones together. With a paid key at full speed this costs about 1.5 cents for a one-minute order ($0.10 per million tokens).
- Never send the key to the browser, and never print it in logs.

The format comes from https://aistudio.google.com/docs/decisions-api. This API is new, so read that page before writing the call. Don't guess, and don't use memory for it.

### Photo test: do this before building the camera

1. A'zam puts about 20 photos of a real table into `test-photos/`, and the right answers for each photo into `test-photos/photos.json` (see `photos.example.json`). Include missing items, a hand in the way, the package open and closed, and a blurred photo. Use the same package as in the demo. No people in the photos.
2. `npm run test:ai` makes them as small as in the app, sends them to the model and prints right and wrong answers with probabilities, and the time of each request. It counts false "seen" answers separately, because they can lead to a wrong green.
3. Set 0.8 and 0.5 from these results. Compare the resolutions, and items with and without **What it looks like**.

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
  // Requests per minute from one address. One phone sends 120 pictures a minute.
  "ratelimits": [
    { "name": "LIMIT", "namespace_id": "2001", "simple": { "limit": 600, "period": 60 } }
  ],
  "vars": { "MAX_AI_CALLS_PER_DAY": "20000" }
}
```

**Keep the `placement` line.** It makes the Worker run in Western Europe. Without it, Cloudflare may send our requests to Google from a country where Gemini is blocked, like Russia or Hong Kong, and every AI call fails with "User location is not supported for the API use". This can happen even when everything works on the laptop.

Add `/api/health`, which makes one tiny Decisions call and returns only "ok" or the error type. Open it on the live link right after the first deploy with a key. If it shows the location error, change the region to `gcp:us-east4` and deploy again.

Steps:

1. A'zam runs `npx wrangler login` himself.
2. `npx wrangler d1 create joyida-db --location weur`, then put the ID into `wrangler.jsonc`.
3. `npx wrangler d1 migrations apply joyida-db --local`, and later the same with `--remote`.
4. For local work, the key goes into `.dev.vars`. For the live site, A'zam runs `npx wrangler secret put GEMINI_API_KEY` himself. Never ask him to paste a key into the chat.
5. Scripts: `npm run dev`, `npm test`, `npm run check`, and `npm run deploy`.

Test the camera on the live link with a real phone, not only on the laptop.

## Look

- Made for one phone held upright in one hand. All buttons are at the bottom, at least 56 px high.
- The camera screen follows the same pattern as Aldente Verify: a card with the order, a sign, corners and a name on the food. Only the pattern: the code, colours, texts and pictures are our own.
- It must fit the space that Safari leaves on an iPhone (390 x 664), on a small iPhone (375 x 548), and on a phone on its side.
- Red `#C22438`, green `#14714A`, amber `#8F5400`, blue for "Checking" `#2C4FC4`, text `#1C2333`, background `#E4EAF1`, paper `#FFFFFF`.
- The order looks like a paper receipt. The result screen is one solid colour with very large text.
- Always use words together with colour, because some people can't tell red from green.
- Font: Golos Text (`npm i @fontsource-variable/golos-text`). It supports Cyrillic. Check that Uzbek letters like oʻ and gʻ look right.
- No landing page, no menu, no login.

## Privacy

- Before the camera opens for the first time, show: "Point the camera at the food, not at people. We don't save the video and we don't record sound."
- We don't save any pictures.
- With a free Gemini key, Google may use what we send to improve its products. That's fine for our own demo table. Use a paid key for the demo and for every real restaurant.

## Real usage numbers

The jury only counts traction that can be checked, so record it from the first day.

- D1 table `orders`, one row for each result: `id`, `created_at`, `visitor` (a random ID from the browser), `team` (0 or 1), `items`, `result`, `was_right`, `pictures`, `average_answer_ms`.
- Opening the site once with `?team=1` marks that browser as ours. Don't count it in the numbers.
- `/stats` shows totals only: orders checked, orders with something missing, and how often it was right.
- The server counts every AI call itself, and saves the count while the AI is working, so it costs no time. At `MAX_AI_CALLS_PER_DAY`, it stops and says so. This protects the AI balance on a public link.

## Hackathon rules

- All code is written during the hackathon, in this repository. Don't copy code from older projects.
- Commit often with clear messages. Never rewrite the commit history.
- `.gitignore` must include `.dev.vars`, `.env`, `.wrangler`, `node_modules` and `dist`.

## Build order

1. Empty app live on Cloudflare, and `/api/health` says "ok".
2. The photo test.
3. The function that decides the result, with tests.
4. The three screens with the live camera.
5. Sounds, the three languages and the look.
6. Usage numbers.

Commit after each step. If something isn't decided here, choose the simplest option and write it in `README.md`.

## Not now

Don't build these until the idea is chosen. The first one comes first.

1. Show food that isn't in the order, like a salad nobody asked for.
2. Read the order from a receipt photo.
3. Get orders from Delever.
4. Send the manager a Telegram message.
5. Count things that go straight into the bag one by one.

## Done when

- [ ] The photo test ran, and its score and average time are in the README.
- [ ] Tests cover: everything seen, one item never seen, two ordered but one seen, an item seen earlier that is now in the package, an item still on the table when the package closes, a package that was never seen open, an unclear item, a break in the internet, fewer than 5 pictures, one strange answer, and ticking by hand.
- [ ] 10 real orders were packed in front of the phone, and at least 5 had something missing. The score is in the README, also if it's bad.
- [ ] It never said "You can deliver" when something was missing. If it did, write down why.
- [ ] The result appears within 3 seconds after the package is closed, and within 2 seconds after **Close camera**.
- [ ] After a missing item, opening the camera again and showing it gives green.
- [ ] If the camera permission is refused, the app explains how to allow it.
- [ ] It works on an iPhone in Safari and on an Android phone in Chrome.

## Show it to mentors in 60 seconds

1. Put 4 or 5 things that look very different on the mentor's table, next to a bag.
2. Say: "Pack this order, but secretly leave one thing out."
3. Hold the phone a bit above the table, looking down, with the open package in view. Ticks appear while they pack.
4. They close the package. The phone says by itself what they left out.
5. You open the camera again, they open the package, add it and close it. The phone says: "Everything is good. You can deliver."
6. Ask: "Which restaurant would let us try this today?"
