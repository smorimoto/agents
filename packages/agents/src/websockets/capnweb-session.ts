import { newWebSocketRpcSession, RpcTarget, type RpcStub } from "capnweb";
import type {
  TransportClientEvents,
  TransportHostPipe,
  TransportMessage
} from "./transport-protocol";

/** Local root the host calls to deliver frames. */
class Inbox extends RpcTarget implements TransportClientEvents {
  constructor(private readonly onMessage: (value: TransportMessage) => void) {
    super();
  }

  message(value: TransportMessage): void {
    this.onMessage(value);
  }
}

/**
 * Start the Cap'n Web session on `socket` and return the host's root.
 *
 * The only client module that imports `capnweb` at runtime. Load it with
 * `import()` so apps on the default transport do not ship the library.
 */
export function openCapnWebSession(
  socket: WebSocket,
  onMessage: (value: TransportMessage) => void
): RpcStub<TransportHostPipe> {
  return newWebSocketRpcSession<TransportHostPipe>(
    socket,
    new Inbox(onMessage)
  );
}
