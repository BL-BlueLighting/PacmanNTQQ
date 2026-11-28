import http, { type Server } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import type { Logger } from "../types.js";
import { OneBotCore } from "./core.js";
import type { OneBotEvent, OneBotTransport, TransportStatus } from "./types.js";
import { authorizeRequest, handleHttpAction, jsonSend, logSafe } from "./transport-util.js";
import type { WebSocketServerConfig } from "../config.js";

interface ClientMeta {
  eventClient: boolean;
  remote: string;
}

export class WsServerTransport implements OneBotTransport {
  readonly name = "ws-server";
  readonly kind = "ws" as const;
  #server: Server | null = null;
  #wss: WebSocketServer | null = null;
  #clients = new Map<WebSocket, ClientMeta>();
  #active = false;
  #lastError: string | null = null;

  constructor(
    private readonly config: WebSocketServerConfig,
    private readonly token: string,
    private readonly core: OneBotCore,
    private readonly logger: Logger,
  ) {}

  async open(): Promise<void> {
    if (this.#active) return;
    const server = http.createServer((req, res) => {
      const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "127.0.0.1"}`);
      if (!authorizeRequest(req, url, this.token)) {
        jsonSend(res, 403, { status: "failed", retcode: 1403, data: null, message: "access token 验证失败" });
        return;
      }
      jsonSend(res, 200, {
        name: "PacmanNTQQ OneBot v11 WebSocket",
        status: this.core.getStatus(),
      });
    });
    const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024, perMessageDeflate: false });
    server.on("upgrade", (req, socket, head) => {
      const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "127.0.0.1"}`);
      if (!authorizeRequest(req, url, this.token)) {
        socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        const path = url.pathname.replace(/\/+$/, "") || "/";
        const eventClient = path !== "/api";
        this.#clients.set(ws, { eventClient, remote: req.socket.remoteAddress ?? "" });
        ws.on("message", (data) => void this.#onMessage(ws, data).catch((error) => {
          logSafe(this.logger, "[onebot][ws] message failed", error);
          try { ws.send(JSON.stringify({ status: "failed", retcode: 1400, data: null, message: String(error) })); } catch { /* gone */ }
        }));
        ws.on("close", () => this.#clients.delete(ws));
        ws.on("error", (error) => this.#lastError = error.message);
        if (this.core.online && eventClient) {
          try {
            ws.send(JSON.stringify(this.core.lifecycleEvent("connect")));
            ws.send(JSON.stringify(this.core.heartbeatEvent()));
          } catch {
            // Client disconnected during handshake.
          }
        }
      });
    });
    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error): void => {
        server.off("listening", onListening);
        this.#lastError = error.message;
        reject(error);
      };
      const onListening = (): void => {
        server.off("error", onError);
        resolve();
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(this.config.port, this.config.host);
    });
    this.#server = server;
    this.#wss = wss;
    this.#active = true;
    this.#lastError = null;
    this.logger.info(`[onebot][ws] listening on ws://${this.config.host}:${this.config.port}`);
  }

  async close(): Promise<void> {
    this.#active = false;
    for (const ws of this.#clients.keys()) {
      try { ws.close(1001, "server shutdown"); } catch { /* ignore */ }
    }
    this.#clients.clear();
    const wss = this.#wss;
    this.#wss = null;
    if (wss) await new Promise<void>((resolve) => wss.close(() => resolve()));
    const server = this.#server;
    this.#server = null;
    if (server) {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
    }
  }

  async sendEvent(event: OneBotEvent): Promise<void> {
    const body = JSON.stringify(event);
    for (const [ws, meta] of this.#clients) {
      if (!meta.eventClient || ws.readyState !== WebSocket.OPEN) continue;
      try { ws.send(body); } catch { /* ignore */ }
    }
  }

  status(): TransportStatus {
    return {
      name: this.name,
      kind: this.kind,
      enabled: this.config.enabled,
      active: this.#active,
      detail: this.#active ? `${this.config.host}:${this.config.port}` : (this.#lastError ?? "未启动"),
      clients: [...this.#clients.values()].filter((client) => client.eventClient).length,
      lastError: this.#lastError,
    };
  }

  async #onMessage(ws: WebSocket, data: import("ws").RawData): Promise<void> {
    let request: unknown;
    try {
      request = JSON.parse(data.toString());
    } catch {
      ws.send(JSON.stringify({ status: "failed", retcode: 1400, data: null, message: "JSON 解析失败" }));
      return;
    }
    const response = await handleHttpAction(this.core, request, this.name);
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(response));
  }
}
