/**
 * Counts AI calls for the whole site, so a public link can't empty the AI balance.
 * The count is saved while the AI is already working, so nobody waits for the database.
 */
let day = "";
let total = 0;

export async function hasBudget(env: Env, ctx: Pick<ExecutionContext, "waitUntil">): Promise<boolean> {
  const today = new Date().toISOString().slice(0, 10);
  const isNewDay = day !== today;
  if (isNewDay) [day, total] = [today, 0];

  const saved = env.DB.prepare("INSERT INTO ai_calls (day, calls) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET calls = calls + 1 RETURNING calls")
    .bind(today)
    .first<{ calls: number }>()
    .then((row) => {
      total = row?.calls ?? total;
    });
  // The first call doesn't know the total yet, so only that one waits.
  if (isNewDay) await saved;
  else ctx.waitUntil(saved);
  return total <= Number(env.MAX_AI_CALLS_PER_DAY);
}
