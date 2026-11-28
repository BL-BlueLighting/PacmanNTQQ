import http, { type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Logger } from "../types.js";
import { OneBotCore } from "./core.js";
import type { OneBotEvent, OneBotTransport, TransportStatus } from "./types.js";
import {
  authorizeRequest,
  handleHttpAction,
  jsonSend,
  logSafe,
  parseRequestBody,
  readBody,
  writeCors,
} from "./transport-util.js";
import type { HttpServerConfig } from "../config.js";

export class HttpApiTransport implements OneBotTransport {
  readonly name = "http-server";
  readonly kind = "http" as const;
  #server: Server | null = null;
  #active = false;
  #lastError: string | null = null;

  constructor(
    private readonly config: HttpServerConfig,
    private readonly token: string,
    private readonly core: OneBotCore,
    private readonly logger: Logger,
    private readonly version: string,
  ) {}

  async open(): Promise<void> {
    if (this.#active) return;
    const server = http.createServer((req, res) => {
      void this.#handle(req, res).catch((error) => {
        this.#lastError = error instanceof Error ? error.message : String(error);
        logSafe(this.logger, "[onebot][http] request failed", error);
        try {
          if (!res.headersSent) jsonSend(res, 500, { status: "failed", retcode: 500, data: null, message: this.#lastError });
        } catch {
          // Client may have gone away.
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
    this.#active = true;
    this.#lastError = null;
    this.logger.info(`[onebot][http] listening on http://${this.config.host}:${this.config.port}`);
  }

  async close(): Promise<void> {
    const server = this.#server;
    this.#server = null;
    this.#active = false;
    if (!server) return;
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
  }

  async sendEvent(_event: OneBotEvent): Promise<void> {
    // Forward HTTP transport is request/response only; events are delivered to
    // reverse webhooks or websocket clients.
  }

  status(): TransportStatus {
    return {
      name: this.name,
      kind: this.kind,
      enabled: this.config.enabled,
      active: this.#active,
      detail: this.#active ? `${this.config.host}:${this.config.port}` : (this.#lastError ?? "未启动"),
      lastError: this.#lastError,
    };
  }

  async #handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    writeCors(res);
    if (req.method === "OPTIONS") {
      res.statusCode = 204;
      res.end();
      return;
    }
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "127.0.0.1"}`);
    if (!authorizeRequest(req, url, this.token)) {
      jsonSend(res, 403, { status: "failed", retcode: 1403, data: null, message: "access token 验证失败" });
      return;
    }

    if (req.method === "GET" && !url.searchParams.has("action")) {
      jsonSend(res, 200, {
        name: "PacmanNTQQ OneBot v11",
        version: this.version,
        protocol: "OneBot v11",
        status: this.core.getStatus(),
      });
      return;
    }

    let request: unknown;
    if (req.method === "GET") {
      const params: Record<string, string> = {};
      for (const [key, value] of url.searchParams) {
        if (key !== "action" && key !== "echo" && key !== "access_token") params[key] = value;
      }
      request = {
        action: url.searchParams.get("action"),
        params,
        echo: url.searchParams.get("echo") ?? undefined,
      };
    } else if (req.method === "POST") {
      const text = await readBody(req);
      const parsed = parseRequestBody(text, req.headers["content-type"]);
      const pathAction = decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() ?? "");
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        if (!record.action && pathAction) record.action = pathAction;
      } else if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item === "object" && !(item as Record<string, unknown>).action && pathAction) {
            (item as Record<string, unknown>).action = pathAction;
          }
        }
      }
      request = parsed;
    } else {
      jsonSend(res, 405, { status: "failed", retcode: 1405, data: null, message: "Method not allowed" });
      return;
    }

    const response = await handleHttpAction(this.core, request, this.name);
    jsonSend(res, 200, response);
  }
}
