import type { Logger } from "../types.js";

export interface OneBotEvent {
  time: number;
  self_id: number;
  post_type: string;
  [key: string]: unknown;
}

export interface OneBotApiRequest {
  action?: string;
  params?: Record<string, unknown>;
  echo?: unknown;
}

export interface OneBotApiResponse<T = unknown> {
  status: "ok" | "failed";
  retcode: number;
  data: T;
  message?: string;
  wording?: string;
  echo?: unknown;
}

export interface TransportStatus {
  name: string;
  kind: "http" | "ws" | "reverse-ws" | "reverse-http";
  enabled: boolean;
  active: boolean;
  detail: string;
  clients?: number;
  lastError?: string | null;
}

export interface OneBotTransport {
  readonly name: string;
  readonly kind: TransportStatus["kind"];
  open(): Promise<void>;
  close(): Promise<void>;
  sendEvent(event: OneBotEvent): Promise<void>;
  status(): TransportStatus;
}

export interface CoreSelfInfo {
  user_id: number;
  nickname: string;
}

export interface CoreStatus {
  startedAt: number;
  uptime: number;
  online: boolean;
  self: CoreSelfInfo | null;
  actions: number;
  transports: TransportStatus[];
  lastEventAt: number | null;
  lastEventType: string | null;
}

export type ActionHandler = (
  params: Record<string, unknown>,
  meta: { transport: string; echo?: unknown },
) => Promise<unknown> | unknown;

export interface CoreOptions {
  logger: Logger;
  version: string;
}

export type { Logger };
