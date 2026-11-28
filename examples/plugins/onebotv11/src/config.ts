export interface HttpServerConfig {
  enabled: boolean;
  host: string;
  port: number;
}

export interface WebSocketServerConfig {
  enabled: boolean;
  host: string;
  port: number;
}

export interface ReverseWebSocketConfig {
  enabled: boolean;
  url: string;
  reconnectInterval: number;
}

export interface ReverseHttpConfig {
  enabled: boolean;
  url: string;
  secret: string;
}

export interface OneBotPluginConfig {
  accessToken: string;
  http: HttpServerConfig;
  ws: WebSocketServerConfig;
  reverseWs: ReverseWebSocketConfig;
  reverseHttp: ReverseHttpConfig;
  heartbeatInterval: number;
  reportSelfMessage: boolean;
  messageFormat: "array" | "string";
  /** Emit a qq_raw event containing the unmodified RawMessage for every message. */
  emitRawEvents: boolean;
  debug: boolean;
}

export const DEFAULT_CONFIG: OneBotPluginConfig = {
  accessToken: "",
  http: { enabled: true, host: "127.0.0.1", port: 3000 },
  ws: { enabled: true, host: "127.0.0.1", port: 3001 },
  reverseWs: { enabled: false, url: "ws://127.0.0.1:8080/onebot/v11/ws", reconnectInterval: 5000 },
  reverseHttp: { enabled: false, url: "http://127.0.0.1:8080/onebot/v11", secret: "" },
  heartbeatInterval: 30000,
  reportSelfMessage: false,
  messageFormat: "array",
  emitRawEvents: false,
  debug: false,
};

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function str(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function port(value: unknown, fallback: number): number {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isInteger(number) && number > 0 && number <= 65535 ? number : fallback;
}

function positive(value: unknown, fallback: number): number {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : fallback;
}

function httpUrl(value: unknown, fallback: string): string {
  const candidate = str(value, fallback);
  try {
    const url = new URL(candidate);
    if (url.protocol === "http:" || url.protocol === "https:") return url.toString();
  } catch {
    // Fall back below.
  }
  return fallback;
}

function wsUrl(value: unknown, fallback: string): string {
  const candidate = str(value, fallback);
  try {
    const url = new URL(candidate);
    if (url.protocol === "ws:" || url.protocol === "wss:") return url.toString();
  } catch {
    // Fall back below.
  }
  return fallback;
}

export function normalizeConfig(raw: unknown): OneBotPluginConfig {
  const root = obj(raw);
  const http = obj(root.http);
  const ws = obj(root.ws);
  const reverseWs = obj(root.reverseWs);
  const reverseHttp = obj(root.reverseHttp);
  return {
    accessToken: str(root.accessToken, DEFAULT_CONFIG.accessToken),
    http: {
      enabled: bool(http.enabled, DEFAULT_CONFIG.http.enabled),
      host: str(http.host, DEFAULT_CONFIG.http.host) || "127.0.0.1",
      port: port(http.port, DEFAULT_CONFIG.http.port),
    },
    ws: {
      enabled: bool(ws.enabled, DEFAULT_CONFIG.ws.enabled),
      host: str(ws.host, DEFAULT_CONFIG.ws.host) || "127.0.0.1",
      port: port(ws.port, DEFAULT_CONFIG.ws.port),
    },
    reverseWs: {
      enabled: bool(reverseWs.enabled, DEFAULT_CONFIG.reverseWs.enabled),
      url: wsUrl(reverseWs.url, DEFAULT_CONFIG.reverseWs.url),
      reconnectInterval: positive(reverseWs.reconnectInterval, DEFAULT_CONFIG.reverseWs.reconnectInterval),
    },
    reverseHttp: {
      enabled: bool(reverseHttp.enabled, DEFAULT_CONFIG.reverseHttp.enabled),
      url: httpUrl(reverseHttp.url, DEFAULT_CONFIG.reverseHttp.url),
      secret: str(reverseHttp.secret, DEFAULT_CONFIG.reverseHttp.secret),
    },
    heartbeatInterval: positive(root.heartbeatInterval, DEFAULT_CONFIG.heartbeatInterval),
    reportSelfMessage: bool(root.reportSelfMessage, DEFAULT_CONFIG.reportSelfMessage),
    messageFormat: root.messageFormat === "string" ? "string" : "array",
    emitRawEvents: bool(root.emitRawEvents, DEFAULT_CONFIG.emitRawEvents),
    debug: bool(root.debug, DEFAULT_CONFIG.debug),
  };
}

export function publicConfig(config: OneBotPluginConfig): OneBotPluginConfig {
  return JSON.parse(JSON.stringify(config)) as OneBotPluginConfig;
}
