import type { RpcStub } from "capnweb";
import {
  CAPNWEB_TRANSPORT_SEND,
  capnWebTransportUrl,
  type TransportHostPipe,
  type TransportMessage
} from "./transport-protocol";

/**
 * A WebSocket-shaped client for the Cap'n Web connection transport.
 *
 * It has the constructor, `readyState`, `send()`, `close()`, and events of
 * a `WebSocket`, so PartySocket (and therefore `useAgent` and
 * `AgentClient`) can drive it as a drop-in socket implementation and keep
 * owning reconnection, buffering, and backoff. Frames sent here travel
 * through the host's pipe method; frames from the host arrive as
 * `message` events.
 *
 * @experimental The transport is experimental.
 */
export class CapnWebSocket extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSING = 2;
  readonly CLOSED = 3;

  readonly url: string;
  readyState = CapnWebSocket.CONNECTING;
  binaryType: BinaryType = "arraybuffer";
  bufferedAmount = 0;
  extensions = "";
  protocol = "";
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;

  /** Null until `capnweb` has loaded and the inner socket is constructed. */
  #session: { socket: WebSocket; root: RpcStub<TransportHostPipe> } | null =
    null;

  constructor(url: string | URL, protocols?: string | string[]) {
    super();
    this.url = capnWebTransportUrl(url);
    void this.#connect(protocols);
  }

  async #connect(protocols?: string | string[]): Promise<void> {
    let socket: WebSocket;
    try {
      const { openCapnWebSession } = await import("./capnweb-session");
      // `close()` ran while capnweb was loading.
      if (this.readyState !== CapnWebSocket.CONNECTING) {
        throw new Error("Closed while connecting");
      }
      socket = protocols
        ? new WebSocket(this.url, protocols)
        : new WebSocket(this.url);
      const root = openCapnWebSession(socket, (data) => {
        this.dispatchEvent(new MessageEvent("message", { data }));
      });
      this.#session = { socket, root };
    } catch {
      this.#failToOpen();
      return;
    }
    socket.addEventListener("open", () => {
      this.readyState = CapnWebSocket.OPEN;
      this.protocol = socket.protocol;
      this.dispatchEvent(new Event("open"));
    });
    socket.addEventListener("close", (event) => {
      this.readyState = CapnWebSocket.CLOSED;
      this.dispatchEvent(
        new CloseEvent("close", {
          code: event.code,
          reason: event.reason,
          wasClean: event.wasClean
        })
      );
    });
    socket.addEventListener("error", () => {
      this.dispatchEvent(new Event("error"));
    });
  }

  /** End as a native socket does when its handshake fails. */
  #failToOpen(): void {
    this.readyState = CapnWebSocket.CLOSED;
    this.dispatchEvent(new Event("error"));
    this.dispatchEvent(new CloseEvent("close", { code: 1006 }));
  }

  override dispatchEvent(event: Event): boolean {
    const handler = Reflect.get(this, `on${event.type}`) as unknown;
    if (typeof handler === "function") Reflect.apply(handler, this, [event]);
    return super.dispatchEvent(event);
  }

  /**
   * Invoke one of the host's native callables on the session root. The
   * result keeps Cap'n Web semantics: an `RpcTarget` arrives as a live
   * stub, a `ReadableStream` streams, and chained calls pipeline.
   */
  invoke(method: string, args: unknown[]): Promise<unknown> {
    if (this.readyState !== CapnWebSocket.OPEN || !this.#session) {
      return Promise.reject(new Error("Connection closed"));
    }
    // The root stub answers every property with a callable, so an unknown
    // method is only detected by the host, which rejects the call. The
    // result is an RpcPromise; resolve through a plain Promise so callers
    // hold nothing exotic.
    const root = this.#session.root as unknown as Record<
      string,
      (...a: unknown[]) => unknown
    >;
    return Promise.resolve(root[method](...args));
  }

  send(data: TransportMessage): void {
    if (this.readyState !== CapnWebSocket.OPEN || !this.#session) {
      throw new DOMException("WebSocket is not open", "InvalidStateError");
    }
    void this.#session.root[CAPNWEB_TRANSPORT_SEND](data).catch(() => {
      this.dispatchEvent(new Event("error"));
    });
  }

  close(code?: number, reason?: string): void {
    if (this.readyState >= CapnWebSocket.CLOSING) return;
    this.readyState = CapnWebSocket.CLOSING;
    if (!this.#session) return;
    try {
      this.#session.root[Symbol.dispose]();
    } catch {
      // The session is already gone; closing the socket is enough.
    }
    this.#session.socket.close(code, reason);
  }
}

/**
 * A `CapnWebSocket` subclass that reports each instance it constructs.
 * PartySocket instantiates the class it is given; this is how a client
 * gets hold of the live socket to call `invoke()` without reaching into
 * PartySocket internals.
 */
export function boundCapnWebSocket(
  onCreate: (socket: CapnWebSocket) => void
): typeof CapnWebSocket {
  return class BoundCapnWebSocket extends CapnWebSocket {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols);
      onCreate(this);
    }
  };
}
