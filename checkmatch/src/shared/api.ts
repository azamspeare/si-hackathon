import type { Look } from "./count.ts";

/** What the AI needs to know about a product. The price stays on the laptop. */
export interface ProductInfo {
  id: string;
  name: string;
  /** What it looks like, in the words of the shop. Can be empty. */
  looks: string;
}

/** Why there is no count. Each one has its own text in src/client/texts.ts. */
export type Problem = "busy" | "limit" | "key" | "location" | "ai" | "offline" | "camera";

/** From the room to the register. A picture and its count always come together. */
export type ToRegister =
  | { type: "camera"; on: boolean }
  | { type: "alive" }
  | { type: "picture"; image: string; look: Look }
  | { type: "problem"; problem: Problem };

/** From the room to the phone. A new `check` means: take fresh pictures now. */
export type ToCamera = { type: "register"; open: boolean; check: number };

/** From the register to the room. */
export type FromRegister = { type: "products"; products: ProductInfo[] } | { type: "check"; check: number };

/** The phone says this every second, so the laptop notices when its internet is gone. */
export const ALIVE = "alive";
export const PING = "ping";
export const PONG = "pong";

/** The answer to one picture from the phone. */
export type FrameAnswer = { registerOpen: false } | { registerOpen: true; look: Look };

export const ROOM_CODE = /^[A-HJ-NP-Z2-9]{8}$/;

/** One payment. Only finished payments are saved. */
export interface SaleReport {
  id: string;
  team: boolean;
  products: { name: string; qty: number }[];
  totalSum: number;
  /** What the register found first when something didn't match. */
  result: "match" | "not_entered" | "over" | "unsure";
  /** Money for products that were entered only after the warning. */
  moneySaved: number;
  answerToWarning: "fixed" | "again" | "kept" | null;
}

/** One answer in the test mode: was the count right? */
export interface CountReport {
  id: string;
  place: string;
  counted: number;
  wasRight: boolean;
}

export interface Stats {
  sales: number;
  caught: number;
  money: number;
  counts: number;
  right: number;
}
