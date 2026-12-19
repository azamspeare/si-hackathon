import type { Item, Result, State } from "./decide.ts";

/** Why the app isn't watching. Each one has its own text in src/client/texts.ts. */
export type Problem = "busy" | "limit" | "key" | "location" | "ai" | "offline" | "camera";

/** One finished check. Sent again with wasRight when the person answers "Was this right?". */
export interface OrderReport {
  id: string;
  visitor: string;
  team: boolean;
  items: (Pick<Item, "name" | "qty"> & { state: State })[];
  result: Result;
  wasRight: boolean | null;
  pictures: number;
  averageAnswerMs: number;
}

export interface Stats {
  orders: number;
  missing: number;
  answered: number;
  right: number;
}
