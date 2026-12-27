---
"agents": patch
---

Apps that use `useAgent` or `AgentClient` on the default transport no longer ship `capnweb` in their initial bundle; it loads only with `transport: "capnweb"`. See [Transport](https://github.com/cloudflare/agents/blob/main/docs/agents/client-sdk.md#transport).
