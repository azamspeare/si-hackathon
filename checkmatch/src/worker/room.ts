import { DurableObject } from "cloudflare:workers";
import { z } from "zod";
import { ALIVE, type FromCamera, type FromRegister, PING, PONG, type ProductInfo, type ToCamera, type ToRegister } from "../shared/api.ts";

export type Role = "register" | "camera";

/** The AI gets these texts, so they are short and have no line breaks. */
const text = (longest: number) => z.string().transform((value) => value.replace(/\s+/g, " ").trim().slice(0, longest));
const Message = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("products"),
    products: z.array(z.object({ id: z.string().min(1).max(40), name: text(40).pipe(z.string().min(1)), looks: text(80) })).min(1).max(8),
  }),
  z.object({ type: z.literal("check"), check: z.int().min(0) }),
]) satisfies z.ZodType<FromRegister, unknown>;

const part = z.number().min(0).max(1);
const PhoneMessage = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("boxes"),
    boxes: z.array(z.object({ name: text(40), at: z.tuple([part, part, part, part]) })).max(20),
    image: z.base64().max(500_000).nullable(),
  }),
  z.object({
    type: z.literal("counted"),
    check: z.int().min(0),
    counter: z
      .object({ total: z.int().min(1).max(99), products: z.record(z.string().max(40), z.int().min(0).max(9).nullable()), others: z.boolean(), at: z.int().min(0) })
      .nullable(),
  }),
]) satisfies z.ZodType<FromCamera, unknown>;

/** Connects one laptop with one phone. It sleeps between messages, so everything it must know is in its storage. */
export class Room extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
  }

  override async fetch(request: Request) {
    const role: Role = new URL(request.url).pathname.endsWith("/camera") ? "camera" : "register";
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, [role]);
    if (role === "camera") {
      this.send(server, await this.state());
      this.tell("register", { type: "camera", on: true });
    } else {
      this.send(server, { type: "camera", on: this.count("camera") > 0 });
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(socket: WebSocket, data: string | ArrayBuffer) {
    if (typeof data !== "string") return;
    if (this.ctx.getTags(socket).includes("camera")) {
      if (data === ALIVE) return this.tell("register", { type: "alive" });
      const message = PhoneMessage.safeParse(parseJson(data)).data;
      if (message) this.tell("register", message);
      return;
    }
    const message = Message.safeParse(parseJson(data)).data;
    if (!message) return;
    if (message.type === "products") await this.ctx.storage.put("products", message.products);
    else await this.ctx.storage.put("check", message.check);
    this.tell("camera", await this.state());
  }

  override async webSocketClose(socket: WebSocket) {
    if (this.ctx.getTags(socket).includes("camera")) return this.tell("register", { type: "camera", on: this.count("camera", socket) > 0 });
    if (this.count("register", socket) > 0) return;
    await this.ctx.storage.deleteAll();
    this.tell("camera", { type: "register", open: false, check: 0 });
  }

  override webSocketError(socket: WebSocket) {
    return this.webSocketClose(socket);
  }

  /** null means that no register is open, so nobody needs a picture. */
  async products(): Promise<ProductInfo[] | null> {
    return this.count("register") > 0 ? ((await this.ctx.storage.get<ProductInfo[]>("products")) ?? null) : null;
  }

  async publish(message: ToRegister) {
    this.tell("register", message);
  }

  private async state(): Promise<ToCamera> {
    return { type: "register", open: (await this.products()) !== null, check: (await this.ctx.storage.get<number>("check")) ?? 0 };
  }

  private count(role: Role, without?: WebSocket) {
    return this.ctx.getWebSockets(role).filter((socket) => socket !== without && socket.readyState === WebSocket.OPEN).length;
  }

  private tell(role: "register", message: ToRegister): void;
  private tell(role: "camera", message: ToCamera): void;
  private tell(role: Role, message: ToRegister | ToCamera) {
    for (const socket of this.ctx.getWebSockets(role)) this.send(socket, message);
  }

  private send(socket: WebSocket, message: ToRegister | ToCamera) {
    try {
      socket.send(JSON.stringify(message));
    } catch {
      // This one is already closed.
    }
  }
}

function parseJson(data: string): unknown {
  try {
    return JSON.parse(data);
  } catch {
    return null;
  }
}
