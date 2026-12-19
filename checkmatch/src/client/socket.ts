import { PING, PONG } from "../shared/api.ts";

const PING_MS = 2000;
/** After this time without any message the connection is dead, even if the browser doesn't know it yet. */
const DEAD_MS = 5000;
const LONGEST_WAIT_MS = 4000;

/** A WebSocket that connects again by itself. `opened` runs each time, so tell the server everything there. */
export function connect<Message>(path: string, on: { message(message: Message): void; opened?(): void; lost?(): void }) {
  let socket: WebSocket | undefined;
  let closed = false;
  let wait = 250;
  let heardAt = 0;
  let retry: ReturnType<typeof setTimeout>;

  function open() {
    const mine = new WebSocket(`${location.origin.replace(/^http/, "ws")}${path}`);
    socket = mine;
    heardAt = performance.now();
    mine.onopen = () => {
      wait = 250;
      on.opened?.();
    };
    mine.onmessage = ({ data }) => {
      heardAt = performance.now();
      if (data !== PONG) on.message(JSON.parse(data) as Message);
    };
    mine.onclose = again;
  }

  function again() {
    if (closed || !socket) return;
    socket.onclose = socket.onmessage = socket.onopen = null;
    socket.close();
    socket = undefined;
    on.lost?.();
    wait = Math.min(wait * 2, LONGEST_WAIT_MS);
    retry = setTimeout(open, wait);
  }

  const timer = setInterval(() => {
    if (!socket) return;
    if (performance.now() - heardAt > DEAD_MS) again();
    else if (socket.readyState === WebSocket.OPEN) socket.send(PING);
  }, PING_MS);

  open();
  return {
    send(message: unknown) {
      if (socket?.readyState === WebSocket.OPEN) socket.send(typeof message === "string" ? message : JSON.stringify(message));
    },
    close() {
      closed = true;
      clearInterval(timer);
      clearTimeout(retry);
      socket?.close();
    },
  };
}
