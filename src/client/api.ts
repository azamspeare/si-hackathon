import type { OrderReport, Problem, Stats } from "../shared/api.ts";
import type { Look } from "../shared/decide.ts";

const TIMEOUT_MS = 4500;

export class WatchError extends Error {
  readonly problem: Problem;
  constructor(problem: Problem) {
    super(problem);
    this.problem = problem;
  }
}

/** Sends one picture and returns what the AI saw in it. For the items in `find` it also says where they are. */
export async function look(items: string, find: number[], picture: Blob): Promise<Look> {
  const body = new FormData();
  body.set("items", items);
  body.set("find", JSON.stringify(find));
  body.set("picture", picture, "picture.jpg");
  const response = await fetch("/api/look", { method: "POST", body, signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => {
    throw new WatchError("offline");
  });
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw new WatchError(answer.problem ?? "ai");
  return answer;
}

/** Nobody has to wait for this, and the person packing can't fix it if it fails. */
export function report(order: OrderReport) {
  fetch("/api/orders", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(order),
    keepalive: true,
  }).catch(() => {});
}

export async function stats(): Promise<Stats> {
  const response = await fetch("/api/stats");
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}
