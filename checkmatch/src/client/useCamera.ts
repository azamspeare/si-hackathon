import { useEffect, useRef, useState } from "react";
import type { Box, Problem, ProductInfo, ToRegister } from "../shared/api.ts";
import { type Look, RULES } from "../shared/count.ts";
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
  problem: Problem | null;
}

const TICK_MS = 200;
const NONE: Box[] = [];

/** The laptop's side of the room: gets every picture with its count, and can ask for fresh pictures. */
export function useCamera(room: string, products: ProductInfo[], check: number, on: { look(look: Look): void; tick(camera: boolean): void }): Camera {
  const [camera, setCamera] = useState<Camera>({ phone: false, on: false, image: null, boxes: NONE, problem: null });
  const socket = useRef<ReturnType<typeof connect>>(undefined);
  // The connection lives longer than one render, so the newest values are also kept here.
  const latest = useRef({ products, check, on });
  latest.current = { products, check, on };

  useEffect(() => {
    let aliveAt = Number.NEGATIVE_INFINITY;
    const change = (next: Partial<Camera>) =>
      setCamera((now) => ((Object.keys(next) as (keyof Camera)[]).every((key) => now[key] === next[key]) ? now : { ...now, ...next }));

    const connection = connect<ToRegister>(`/api/rooms/${room}/register`, {
      opened() {
        connection.send({ type: "products", products: withoutPrice(latest.current.products) });
        connection.send({ type: "check", check: latest.current.check });
      },
      message(message) {
        if (message.type === "camera") {
          if (!message.on) aliveAt = Number.NEGATIVE_INFINITY;
          return change({ phone: message.on });
        }
        if (message.type === "problem") return change({ problem: message.problem });
        if (message.type === "boxes") {
          if (!message.image) return change({ boxes: NONE });
          // After a reload the boxes can be the first message, so they also say that the phone is alive.
          aliveAt = performance.now();
          return change({ phone: true, boxes: message.boxes, image: dataUrl(message.image) });
        }
        aliveAt = performance.now();
        if (message.type === "alive") return change({ phone: true });
        change({ image: dataUrl(message.image), problem: null });
        latest.current.on.look(message.look);
      },
    });
    socket.current = connection;

    const timer = setInterval(() => {
      const isOn = performance.now() - aliveAt < RULES.cameraMs;
      change(isOn ? { on: true } : { on: false, image: null, boxes: NONE, problem: null });
      latest.current.on.tick(isOn);
    }, TICK_MS);
    return () => {
      clearInterval(timer);
      connection.close();
    };
  }, [room]);

  useEffect(() => {
    socket.current?.send({ type: "check", check });
  }, [check]);

  return camera;
}

const dataUrl = (image: string) => `data:image/jpeg;base64,${image}`;
const withoutPrice = (products: ProductInfo[]): ProductInfo[] => products.map(({ id, name, looks }) => ({ id, name, looks }));
