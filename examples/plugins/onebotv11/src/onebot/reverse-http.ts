import { createHmac } from "node:crypto";
import type { Logger } from "../types.js";
import { OneBotCore } from "./core.js";
import type { OneBotEvent, OneBotTransport, TransportStatus } from "./types.js";
import type { ReverseHttpConfig } from "../config.js";

export class ReverseHttpTransport implements OneBotTransport {
  readonly name = "reverse-http";
  readonly kind = "reverse-http" as const;
  #enabled = false;
  #lastError: string | null = null;
  #lastSentAt: number | null = null;

  constructor(
    private readonly config: ReverseHttpConfig,
    private readonly token: string,
    private readonly core: OneBotCore,
    private readonly logger: Logger,
  ) {}

  async open(): Promise<void> {
    this.#enabled = true;
    this.#lastError = null;
  }

  async close(): Promise<void> {
    this.#enabled = false;
  }

  async sendEvent(event: OneBotEvent): Promise<void> {
    if (!this.#enabled) return;
    const body = JSON.stringify(event);
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "User-Agent": "PacmanNTQQ-OneBot/1.0",
    };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    if (this.core.self) headers["X-Self-ID"] = String(this.core.self.user_id);
    if (this.config.secret) {
      headers["X-Signature"] = `sha1=${createHmac("sha1", this.config.secret).update(body).digest("hex")}`;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    timeout.unref?.();
    try {
      const response = await fetch(this.config.url, {
        method: "POST",
        headers,
        body,
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
      this.#lastSentAt = Date.now();
      this.#lastError = null;
    } catch (error) {
      this.#lastError = error instanceof Error ? error.message : String(error);
      this.logger.warn("[onebot][reverse-http] POST failed:", this.#lastError);
    } finally {
      clearTimeout(timeout);
    }
  }

  status(): TransportStatus {
    return {
      name: this.name,
      kind: this.kind,
      enabled: this.#enabled,
      active: this.#enabled,
      detail: this.#lastError
        ? `${this.config.url} (${this.#lastError})`
        : this.#lastSentAt
          ? `${this.config.url} (last ${new Date(this.#lastSentAt).toLocaleTimeString()})`
          : this.config.url,
      lastError: this.#lastError,
    };
  }
}
