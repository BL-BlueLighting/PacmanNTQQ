import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket, WebSocketServer } from "ws";
import { OneBotCore } from "../../examples/plugins/onebotv11/src/onebot/core.js";
import { HttpApiTransport } from "../../examples/plugins/onebotv11/src/onebot/http-server.js";
import { WsServerTransport } from "../../examples/plugins/onebotv11/src/onebot/ws-server.js";
import { ReverseWsTransport } from "../../examples/plugins/onebotv11/src/onebot/reverse-ws.js";
import { ReverseHttpTransport } from "../../examples/plugins/onebotv11/src/onebot/reverse-http.js";
import type { OneBotEvent } from "../../examples/plugins/onebotv11/src/onebot/types.js";
import { getFreePort } from "../helpers.js";

const logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
};

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  for (const cleanup of cleanups.reverse()) {
    try { await cleanup(); } catch { /* ignore */ }
  }
  cleanups.length = 0;
});

function newCore(): OneBotCore {
  const core = new OneBotCore({ logger, version: "1.0.0-test" });
  core.registerAction("get_version_info", () => ({
    app_name: "PacmanNTQQ",
    app_version: "1.0.0-test",
    protocol_version: "v11",
  }));
  core.registerAction("echo_args", (params) => params);
  cleanups.push(() => core.close());
  return core;
}

function createMessageReader(ws: WebSocket): (predicate: (value: any) => boolean, timeout?: number) => Promise<any> {
  const messages: any[] = [];
  const waiters = new Set<() => void>();
  ws.on("message", (data) => {
    try { messages.push(JSON.parse(data.toString())); } catch { return; }
    for (const wake of [...waiters]) wake();
    waiters.clear();
  });
  return async (predicate, timeout = 3000) => {
    const deadline = Date.now() + timeout;
    for (;;) {
      const index = messages.findIndex(predicate);
      if (index >= 0) return messages.splice(index, 1)[0];
      if (Date.now() >= deadline) throw new Error("no matching websocket message");
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, Math.max(1, deadline - Date.now()));
        waiters.add(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  };
}

describe("OneBot v11 transports", () => {
  it("serves authenticated HTTP API requests", async () => {
    const core = newCore();
    const port = await getFreePort();
    const transport = new HttpApiTransport(
      { enabled: true, host: "127.0.0.1", port },
      "secret-key",
      core,
      logger,
      "1.0.0-test",
    );
    await core.replaceTransports([transport]);

    const unauthorized = await fetch(`http://127.0.0.1:${port}/`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "get_version_info", echo: 1 }),
    });
    expect(unauthorized.status).toBe(403);

    const response = await fetch(`http://127.0.0.1:${port}/`, {
      method: "POST",
      headers: {
        authorization: "Bearer secret-key",
        "content-type": "application/json",
      },
      body: JSON.stringify({ action: "get_version_info", params: {}, echo: "abc" }),
    });
    expect(response.status).toBe(200);
    const value = await response.json() as any;
    expect(value.status).toBe("ok");
    expect(value.echo).toBe("abc");
    expect(value.data.protocol_version).toBe("v11");

    const getInfo = await fetch(`http://127.0.0.1:${port}/?access_token=secret-key`);
    expect(getInfo.status).toBe(200);
    expect((await getInfo.json() as any).protocol).toBe("OneBot v11");
  });

  it("serves forward websocket actions, events and auth", async () => {
    const core = newCore();
    const port = await getFreePort();
    const transport = new WsServerTransport(
      { enabled: true, host: "127.0.0.1", port },
      "ws-key",
      core,
      logger,
    );
    await core.replaceTransports([transport]);

    const ws = new WebSocket(`ws://127.0.0.1:${port}/`, {
      headers: { authorization: "Bearer ws-key" },
    });
    cleanups.push(() => ws.close());
    const nextJson = createMessageReader(ws);
    await once(ws, "open");

    ws.send(JSON.stringify({ action: "echo_args", params: { hello: "world" }, echo: 9 }));
    const action = await nextJson((value) => value.echo === 9);
    expect(action.status).toBe("ok");
    expect(action.data).toEqual({ hello: "world" });

    core.setSelf({ user_id: 10001, nickname: "bot" });
    const event: OneBotEvent = {
      time: 1,
      self_id: 10001,
      post_type: "message",
      message_type: "private",
      user_id: 20002,
      message_id: 1,
      raw_message: "hi",
      message: [{ type: "text", data: { text: "hi" } }],
    };
    const received = nextJson((value) => value.post_type === "message");
    await core.emitEvent(event);
    expect(await received).toMatchObject({ post_type: "message", user_id: 20002 });

    ws.close();
    await once(ws, "close");
  });

  it("connects as a reverse websocket client and handles actions and events", async () => {
    const core = newCore();
    const port = await getFreePort();
    const challenge = new WebSocketServer({ host: "127.0.0.1", port });
    cleanups.push(() => new Promise<void>((resolve) => challenge.close(() => resolve())));
    const accepted = new Promise<WebSocket>((resolve) => challenge.once("connection", resolve));
    await once(challenge, "listening");

    const transport = new ReverseWsTransport(
      { enabled: true, url: `ws://127.0.0.1:${port}/onebot/v11/ws`, reconnectInterval: 1000 },
      "reverse-key",
      core,
      logger,
    );
    await core.replaceTransports([transport]);
    const serverSocket = await accepted;
    cleanups.push(() => serverSocket.close());
    expect(serverSocket.readyState).toBe(WebSocket.OPEN);

    serverSocket.send(JSON.stringify({ action: "get_version_info", params: {}, echo: "r1" }));
    const response = await new Promise<any>((resolve) => {
      serverSocket.once("message", (data) => resolve(JSON.parse(data.toString())));
    });
    expect(response.status).toBe("ok");
    expect(response.echo).toBe("r1");

    core.setSelf({ user_id: 10001, nickname: "bot" });
    const event = {
      time: 2,
      self_id: 10001,
      post_type: "meta_event",
      meta_event_type: "lifecycle",
      sub_type: "enable",
    };
    const received = new Promise<any>((resolve) => {
      serverSocket.on("message", (data) => {
        const value = JSON.parse(data.toString());
        if (value.post_type === "meta_event" && value.sub_type === "enable") resolve(value);
      });
    });
    await core.emitEvent(event);
    expect(await received).toMatchObject({ post_type: "meta_event", sub_type: "enable" });
  });

  it("posts reverse HTTP events with bearer auth and a signature", async () => {
    const core = newCore();
    const received: Array<{ headers: Record<string, string | string[] | undefined>; body: string }> = [];
    const server: Server = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => body += chunk);
      req.on("end", () => {
        received.push({ headers: req.headers, body });
        res.statusCode = 204;
        res.end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;

    const transport = new ReverseHttpTransport(
      { enabled: true, url: `http://127.0.0.1:${port}/onebot/v11`, secret: "sign-me" },
      "http-key",
      core,
      logger,
    );
    await core.replaceTransports([transport]);
    core.setSelf({ user_id: 12345, nickname: "bot" });
    await core.emitEvent({
      time: 3,
      self_id: 12345,
      post_type: "message",
      message_type: "group",
      group_id: 1,
      user_id: 2,
      message_id: 3,
      raw_message: "x",
      message: [{ type: "text", data: { text: "x" } }],
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const messagePost = received
      .map((entry) => ({ entry, body: JSON.parse(entry.body) }))
      .find((item) => item.body.post_type === "message");
    expect(messagePost).toBeTruthy();
    expect(messagePost!.entry.headers.authorization).toBe("Bearer http-key");
    expect(messagePost!.entry.headers["x-self-id"]).toBe("12345");
    expect(String(messagePost!.entry.headers["x-signature"])).toMatch(/^sha1=[0-9a-f]{40}$/);
    expect(messagePost!.body.message_type).toBe("group");
  });
});
