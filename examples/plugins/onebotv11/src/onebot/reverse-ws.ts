import { WebSocket } from "ws";
import type { Logger } from "../types.js";
import { OneBotCore } from "./core.js";
import type { OneBotEvent, OneBotTransport, TransportStatus } from "./types.js";
import { handleHttpAction, logSafe } from "./transport-util.js";
import type { ReverseWebSocketConfig } from "../config.js";

export class ReverseWsTransport implements OneBotTransport {
  readonly name = "reverse-ws";
  readonly kind = "reverse-ws" as const;
  #socket: WebSocket | null = null;
  #timer: NodeJS.Timeout | null = null;
  #enabled = false;
  #active = false;
  #lastError: string | null = null;

  constructor(
    private readonly config: ReverseWebSocketConfig,
    private readonly token: string,
    private readonly core: OneBotCore,
    private readonly logger: Logger,
  ) {}

  async open(): Promise<void> {
    this.#enabled = true;
    this.#connect();
  }

  async close(): Promise<void> {
    this.#enabled = false;
    this.#active = false;
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    const socket = this.#socket;
    this.#socket = null;
    if (socket) {
      try { socket.close(1001, "server shutdown"); } catch { /* ignore */ }
    }
  }

  async sendEvent(event: OneBotEvent): Promise<void> {
    const socket = this.#socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    socket.send(JSON.stringify(event));
  }

  status(): TransportStatus {
    return {
      name: this.name,
      kind: this.kind,
      enabled: this.#enabled,
      active: this.#active,
      detail: this.#active ? this.config.url : (this.#lastError ?? "等待连接"),
      lastError: this.#lastError,
    };
  }

  #connect(): void {
    if (!this.#enabled || this.#socket) return;
    const headers: Record<string, string> = {
      "User-Agent": "PacmanNTQQ-OneBot/1.0",
      "X-Client-Role": "Universal",
    };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    if (this.core.self) headers["X-Self-ID"] = String(this.core.self.user_id);
    const socket = new WebSocket(this.config.url, {
      headers,
      handshakeTimeout: 10_000,
      perMessageDeflate: false,
      maxPayload: 16 * 1024 * 1024,
    });
    this.#socket = socket;
    socket.on("open", () => {
      this.#active = true;
      this.#lastError = null;
      this.logger.info(`[onebot][reverse-ws] connected to ${this.config.url}`);
      if (this.core.online) {
        void this.sendEvent(this.core.lifecycleEvent("connect"));
        void this.sendEvent(this.core.heartbeatEvent());
      }
    });
    socket.on("message", (data) => {
      void (async () => {
        let request: unknown;
        try {
          request = JSON.parse(data.toString());
        } catch {
          socket.send(JSON.stringify({ status: "failed", retcode: 1400, data: null, message: "JSON 解析失败" }));
          return;
        }
        const response = await handleHttpAction(this.core, request, this.name);
        if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(response));
      })().catch((error) => logSafe(this.logger, "[onebot][reverse-ws] message failed", error));
    });
    socket.on("error", (error) => {
      this.#lastError = error.message;
      logSafe(this.logger, "[onebot][reverse-ws] connection error", error);
    });
    socket.on("close", () => {
      const wasActive = this.#active;
      this.#active = false;
      if (this.#socket === socket) this.#socket = null;
      if (wasActive) this.logger.warn("[onebot][reverse-ws] connection closed");
      this.#scheduleReconnect();
    });
  }

  #scheduleReconnect(): void {
    if (!this.#enabled || this.#timer) return;
    this.#timer = setTimeout(() => {
      this.#timer = null;
      this.#connect();
    }, Math.max(1000, this.config.reconnectInterval));
    this.#timer.unref?.();
  }
}
