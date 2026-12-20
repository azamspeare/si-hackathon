import { useEffect, useRef, useState } from "react";
import type { Box, Problem, ProductInfo, ToRegister } from "../shared/api.ts";
import { type Counter, RULES, sureOf } from "../shared/count.ts";
import { connect } from "./socket.ts";

export interface Camera {
  /** A phone is in the room. Its camera can still be closed. */
  phone: boolean;
  /** The phone's camera is open and online. */
  on: boolean;
  /** The last picture, as a data URL. */
  image: string | null;
  /** Where the products lie in it. */
  boxes: Box[];
  /** The live count, until somebody taps "Done". null when the AI isn't sure. */
  total: number | null;
  problem: Problem | null;
}

const TICK_MS = 200;
const NONE: Box[] = [];
const NOTHING = { on: false, image: null, boxes: NONE, total: null, problem: null };

/**
 * The laptop's side of the room: gets the live pictures, and the saved count after "Done". A new `check` asks for a new one.
 * `savedAt` is the `at` of the saved count. While there is one, its picture stays, and the phone may go away.
 */
export function useCamera(room: string, products: ProductInfo[], check: number, savedAt: number | null, onCounted: (check: number, counter: Counter | null) => void): Camera {
  const [camera, setCamera] = useState<Camera>({ phone: false, ...NOTHING });
  const socket = useRef<ReturnType<typeof connect>>(undefined);
  // The connection lives longer than one render, so the newest values are also kept here.
  const latest = useRef({ products, check, savedAt, onCounted });
  latest.current = { products, check, savedAt, onCounted };

  useEffect(() => {
    let aliveAt = Number.NEGATIVE_INFINITY;
    /** The picture on the screen, and when the newest one reached our server. */
    let image: string | null = null;
    let newest = 0;
    const change = (next: Partial<Camera>) =>
      setCamera((now) => ((Object.keys(next) as (keyof Camera)[]).every((key) => now[key] === next[key]) ? now : { ...now, ...next }));

    const connection = connect<ToRegister>(`/api/rooms/${room}/register`, {
      opened() {
        // The products open the register for the phone, so they come last.
        connection.send({ type: "check", check: latest.current.check });
        connection.send({ type: "products", products: withoutPrice(latest.current.products) });
      },
      message(message) {
        const { savedAt } = latest.current;
        if (message.type === "camera") {
          if (!message.on) aliveAt = Number.NEGATIVE_INFINITY;
          return change({ phone: message.on });
        }
        if (message.type === "problem") return savedAt === null ? change({ problem: message.problem }) : undefined;
        if (message.type === "counted") {
          if (message.counter) change({ problem: null });
          return latest.current.onCounted(message.check, message.counter);
        }
        if (message.type === "boxes") {
          // The phone can already be closed, or show something else. The saved picture keeps its own boxes.
          if (savedAt !== null && message.image !== image) return;
          if (!message.image) return change({ boxes: NONE });
          // After a reload the boxes can be the first message, so they also say that the phone is alive.
          aliveAt = performance.now();
          image = message.image;
          return change({ phone: true, boxes: message.boxes, image: dataUrl(image) });
        }
        aliveAt = performance.now();
        if (message.type === "alive") return change({ phone: true });
        // An older picture can come late, and the saved one must stay.
        const { at } = message.look;
        if (at < newest || (savedAt !== null && at !== savedAt)) return;
        newest = at;
        image = message.image;
        change({ image: dataUrl(image), total: sureOf(message.look.total), problem: null });
      },
    });
    socket.current = connection;

    const timer = setInterval(() => {
      const isOn = performance.now() - aliveAt < RULES.cameraMs;
      change(isOn ? { on: true } : latest.current.savedAt !== null ? { on: false } : NOTHING);
    }, TICK_MS);
    return () => {
      clearInterval(timer);
      connection.close();
    };
  }, [room]);

  useEffect(() => {
    socket.current?.send({ type: "check", check });
    setCamera((now) => ({ ...now, total: null, problem: null }));
  }, [check]);

  return camera;
}

const dataUrl = (image: string) => `data:image/jpeg;base64,${image}`;
const withoutPrice = (products: ProductInfo[]): ProductInfo[] => products.map(({ id, name, looks }) => ({ id, name, looks }));
