/**
 * Counts AI calls for the whole site, so a public link can't empty the AI balance.
 * It writes to the database once every 20 calls, because one write per picture would be slow.
 */
const SAVE_EVERY = 20;

let day = "";
let total = 0;
let unsaved = 0;

export async function hasBudget(env: Env): Promise<boolean> {
  const today = new Date().toISOString().slice(0, 10);
  const isNewDay = day !== today;
  if (isNewDay) [day, total, unsaved] = [today, 0, 0];
  total++;
  unsaved++;

  if (isNewDay || unsaved >= SAVE_EVERY) {
    const calls = unsaved;
    unsaved = 0;
    const row = await env.DB.prepare(
      "INSERT INTO ai_calls (day, calls) VALUES (?, ?) ON CONFLICT (day) DO UPDATE SET calls = calls + excluded.calls RETURNING calls",
    )
      .bind(today, calls)
      .first<{ calls: number }>();
    total = row?.calls ?? total;
  }
  return total <= Number(env.MAX_AI_CALLS_PER_DAY);
}
