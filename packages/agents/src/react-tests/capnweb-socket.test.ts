/**
 * CapnWebSocket loads capnweb before it constructs its native WebSocket.
 * These tests cover what a caller sees when that never becomes a connection.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CapnWebSocket } from "../websockets/capnweb-socket";
import { getTestWorkerHost } from "./test-config";

function agentUrl(): string {
  const { host, protocol } = getTestWorkerHost();
  return `${protocol}://${host}/agents/test-state-agent/${crypto.randomUUID()}`;
}

type Ending = { type: string; readyState: number; code?: number };

/** Records `error` and `close` events, and resolves with them on `close`. */
function ending(socket: CapnWebSocket): Promise<Ending[]> {
  const events: Ending[] = [];
  return new Promise((resolve) => {
    socket.addEventListener("error", () => {
      events.push({ type: "error", readyState: socket.readyState });
    });
    socket.addEventListener("close", (event) => {
      const { code, wasClean } = event as CloseEvent;
      expect(wasClean).toBe(false);
      events.push({ type: "close", readyState: socket.readyState, code });
      resolve(events);
    });
  });
}

const FAILED_HANDSHAKE: Ending[] = [
  { type: "error", readyState: CapnWebSocket.CLOSED },
  { type: "close", readyState: CapnWebSocket.CLOSED, code: 1006 }
];

describe("CapnWebSocket", () => {
  const constructed: string[] = [];
  const unhandled: unknown[] = [];
  const onUnhandled = (event: PromiseRejectionEvent) => {
    unhandled.push(event.reason);
  };

  beforeEach(() => {
    constructed.length = 0;
    unhandled.length = 0;
    window.addEventListener("unhandledrejection", onUnhandled);
    vi.stubGlobal(
      "WebSocket",
      class extends WebSocket {
        constructor(url: string | URL, protocols?: string | string[]) {
          super(url, protocols);
          constructed.push(this.url);
        }
      }
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    window.removeEventListener("unhandledrejection", onUnhandled);
  });

  it("opens one native WebSocket and delivers the host's frames", async () => {
    const socket = new CapnWebSocket(agentUrl());
    expect(socket.readyState).toBe(CapnWebSocket.CONNECTING);

    const frame = await new Promise((resolve) => {
      socket.addEventListener("message", (event) => {
        resolve((event as MessageEvent).data);
      });
    });

    expect(frame).toContain("cf_agent_identity");
    expect(socket.readyState).toBe(CapnWebSocket.OPEN);
    expect(constructed).toEqual([socket.url]);
    socket.close();
  });

  it("constructs no native WebSocket when closed right after construction", async () => {
    const socket = new CapnWebSocket(agentUrl());
    const ended = ending(socket);
    socket.close();
    expect(socket.readyState).toBe(CapnWebSocket.CLOSING);

    expect(await ended).toEqual(FAILED_HANDSHAKE);
    expect(constructed).toEqual([]);
  });

  it("reports an invalid subprotocol as a failed handshake", async () => {
    const socket = new CapnWebSocket(agentUrl(), "bad protocol");

    expect(await ending(socket)).toEqual(FAILED_HANDSHAKE);
    // The browser reports unhandled rejections in a later task.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(unhandled).toEqual([]);
  });
});
