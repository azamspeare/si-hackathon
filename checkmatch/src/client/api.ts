import type { Box, CountReport, FrameAnswer, Problem, SaleReport, Stats } from "../shared/api.ts";

const TIMEOUT_MS = 4500;
/** Long enough for the first model and the backup. */
const BOXES_TIMEOUT_MS = 11_000;

export class WatchError extends Error {
  readonly problem: Problem;
  constructor(problem: Problem) {
    super(problem);
    this.problem = problem;
  }
}

/** Sends one picture. The laptop gets it with its count, and the phone gets the count too. */
export async function sendFrame(room: string, check: number, picture: Blob): Promise<FrameAnswer> {
  const response = await fetch(`/api/rooms/${room}/frame`, {
    method: "POST",
    headers: { "x-check": String(check) },
    body: picture,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(() => {
    throw new WatchError("offline");
  });
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw new WatchError(answer.problem ?? "ai");
  return answer;
}

/** Asks where the products lie in this picture (base64). */
export async function findBoxes(room: string, image: string): Promise<Box[]> {
  const body = await (await fetch(`data:image/jpeg;base64,${image}`)).blob();
  const response = await fetch(`/api/rooms/${room}/boxes`, { method: "POST", body, signal: AbortSignal.timeout(BOXES_TIMEOUT_MS) });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

/** Nobody has to wait for this, and the cashier can't fix it if it fails. */
function save(path: string, body: unknown) {
  fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), keepalive: true }).catch(() => {});
}
export const saveSale = (sale: SaleReport) => save("/api/sales", sale);
export const saveCount = (count: CountReport) => save("/api/counts", count);

export async function stats(): Promise<Stats> {
  const response = await fetch("/api/stats");
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}
