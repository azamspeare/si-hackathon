import type { Counter, Look } from "./count.ts";

/** What the AI needs to know about a product. The price stays on the laptop. */
export interface ProductInfo {
  id: string;
  name: string;
  /** What it looks like, in the words of the shop. Can be empty. */
  looks: string;
}

/** Why there is no count. Each one has its own text in src/client/texts.ts. */
export type Problem = "busy" | "limit" | "key" | "location" | "ai" | "offline" | "camera";

/** Where one product lies in the picture: its top, left, bottom and right, each from 0 to 1. Only for the eye. */
export interface Box {
  /** null when the product isn't in the list. */
  name: string | null;
  at: [top: number, left: number, bottom: number, right: number];
}

/** From the room to the register. A picture and its count always come together, and so do boxes and their picture. */
export type ToRegister =
  | { type: "camera"; on: boolean }
  | { type: "alive" }
  | { type: "picture"; image: string; look: Look }
  | FromCamera
  | { type: "problem"; problem: Problem };

/** From the room to the phone. A new `check` means: forget the saved count and count again. */
export type ToCamera = { type: "register"; open: boolean; check: number };

/** From the phone to the room. */
export type FromCamera =
  /** No image means that there is nothing to show any more. */
  | { type: "boxes"; boxes: Box[]; image: string | null }
  /** "Done" was tapped. No counter means that somebody is counting again. */
  | { type: "counted"; check: number; counter: Counter | null };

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
