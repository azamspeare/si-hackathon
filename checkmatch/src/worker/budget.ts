/**
 * Counts AI calls for the whole site, so a public link can't empty the AI balance.
 * Each Worker takes 20 calls from the day at once and uses them up, so the database is asked only once for 20 pictures.
 */
const STEP = 20;
let day = "";
let left = 0;

export async function hasBudget(env: Env): Promise<boolean> {
  const today = new Date().toISOString().slice(0, 10);
  if (day !== today) [day, left] = [today, 0];
  if (left > 0) {
    left--;
    return true;
  }
  const row = await env.DB.prepare("INSERT INTO ai_calls (day, calls) VALUES (?1, ?2) ON CONFLICT (day) DO UPDATE SET calls = calls + ?2 WHERE calls + ?2 <= ?3 RETURNING calls")
    .bind(today, STEP, Number(env.MAX_AI_CALLS_PER_DAY))
    .first();
  if (!row || STEP > Number(env.MAX_AI_CALLS_PER_DAY)) return false;
  left += STEP - 1;
  return true;
}
