# Joyida

Checks a food order while it is being packed. Open the camera on a phone, pack the order in front of it and close the package. The app says what is missing, or that everything is good. The full description is in [PRODUCT.md](PRODUCT.md).

Live: https://joyida.docflare.workers.dev

## Start

```bash
npm install
cp .dev.vars.example .dev.vars   # put your Gemini key into it
npm run dev
```

The camera works on `localhost` and on HTTPS. To test on a phone, use the live link.

| Command | What it does |
|---|---|
| `npm run dev` | Starts the app and a local database |
| `npm test` | Runs all tests. They never call Google |
| `npm run check` | Checks the types |
| `npm run test:ai` | The photo test with the real AI. Add `-- --compare` to compare settings |
| `npm run deploy` | Puts the app online |
| `npm run db:remote` | Updates the live database after a new file in `migrations/` |

The first time online: `npx wrangler secret put GEMINI_API_KEY`, then open `/api/health`. It must say `ok`.

## Where things are

| File | Job |
|---|---|
| `src/shared/decide.ts` | Remembers what was seen and decides the result. All limits are in `RULES` |
| `src/worker/ai.ts` | The questions to Gemini Decision 2 |
| `src/worker/budget.ts` | Daily limit of AI calls |
| `src/client/watch.ts` | Takes the sharpest picture and sends it, twice per second |
| `src/client/texts.ts` | All texts in Uzbek, Russian and English |

## Our numbers

| Test | Result |
|---|---|
| Photo test: photos right, false "seen", average time | not done yet |
| 10 real orders: right results, wrong greens | not done yet |

`/stats` shows the totals. Open the site once with `?team=1` on our own phones, so our tests don't count.

## Decisions that PRODUCT.md left open

- The check ends only after the package was seen open first. After **Open camera again** the package is still closed, and that must not end the new check.
- If the camera is closed with the button, an item that is still in view becomes "check by hand", because it may lie in the open package.
- On the red and amber screens, tapping an item confirms it by hand. The saved result is always the first one, before any tap.
- Pictures go to our server as plain JPEG, not base64. This is a third less to upload on mobile internet.
- `/stats` doesn't count checks where the order wasn't seen.
