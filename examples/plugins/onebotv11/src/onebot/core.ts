import type {
  ActionHandler,
  CoreOptions,
  CoreSelfInfo,
  CoreStatus,
  OneBotApiResponse,
  OneBotEvent,
  OneBotTransport,
} from "./types.js";

export class OneBotCore {
  #logger: CoreOptions["logger"];
  #version: string;
  #startedAt = Date.now();
  #self: CoreSelfInfo | null = null;
  #actions = new Map<string, ActionHandler>();
  #transports: OneBotTransport[] = [];
  #lastEventAt: number | null = null;
  #lastEventType: string | null = null;
  #heartbeat: NodeJS.Timeout | null = null;
  #heartbeatInterval = 30_000;

  constructor(options: CoreOptions) {
    this.#logger = options.logger;
    this.#version = options.version;
  }

  get self(): CoreSelfInfo | null {
    return this.#self;
  }

  get online(): boolean {
    return Boolean(this.#self);
  }

  get version(): string {
    return this.#version;
  }

  registerAction(name: string, handler: ActionHandler): void {
    this.#actions.set(name, handler);
  }

  setHeartbeatInterval(ms: number): void {
    this.#heartbeatInterval = Math.max(1000, Math.floor(ms));
    if (this.#self) {
      this.#restartHeartbeat();
    }
  }

  setSelf(self: CoreSelfInfo | null): void {
    const wasOnline = Boolean(this.#self);
    this.#self = self;
    if (self && !wasOnline) {
      this.#restartHeartbeat();
      void this.emitEvent(this.lifecycleEvent("enable"));
    } else if (!self && wasOnline) {
      this.#stopHeartbeat();
      void this.emitEvent(this.lifecycleEvent("disable"));
    }
  }

  async replaceTransports(transports: OneBotTransport[]): Promise<void> {
    const old = this.#transports;
    this.#transports = [];
    for (const transport of old) {
      try {
        await transport.close();
      } catch (error) {
        this.#logger.warn(`[onebot] close transport ${transport.name} failed`, error);
      }
    }
    this.#transports = transports;
    for (const transport of transports) {
      try {
        await transport.open();
      } catch (error) {
        this.#logger.error(`[onebot] open transport ${transport.name} failed`, error);
      }
    }
    if (this.#self) {
      await this.emitEvent(this.lifecycleEvent("enable"));
    }
  }

  async close(): Promise<void> {
    this.#stopHeartbeat();
    this.setSelf(null);
    const transports = this.#transports;
    this.#transports = [];
    for (const transport of transports) {
      try {
        await transport.close();
      } catch (error) {
        this.#logger.warn(`[onebot] close transport ${transport.name} failed`, error);
      }
    }
  }

  lifecycleEvent(subType: "enable" | "disable" | "connect"): OneBotEvent {
    return {
      time: Math.floor(Date.now() / 1000),
      self_id: this.#self?.user_id ?? 0,
      post_type: "meta_event",
      meta_event_type: "lifecycle",
      sub_type: subType,
    };
  }

  heartbeatEvent(): OneBotEvent {
    return {
      time: Math.floor(Date.now() / 1000),
      self_id: this.#self?.user_id ?? 0,
      post_type: "meta_event",
      meta_event_type: "heartbeat",
      status: {
        online: Boolean(this.#self),
        good: Boolean(this.#self),
      },
      interval: this.#heartbeatInterval,
    };
  }

  async emitEvent(event: OneBotEvent): Promise<void> {
    this.#lastEventAt = Date.now();
    this.#lastEventType = `${event.post_type}/${String(event.message_type ?? event.notice_type ?? event.meta_event_type ?? "")}`;
    const transports = [...this.#transports];
    await Promise.allSettled(transports.map((transport) => transport.sendEvent(event)));
  }

  async dispatchAction(
    action: string,
    params: Record<string, unknown>,
    echo: unknown,
    transport: string,
  ): Promise<OneBotApiResponse> {
    const handler = this.#actions.get(action);
    if (!handler) {
      return this.#failed(1404, `不支持的 API: ${action}`, echo);
    }
    try {
      const data = await handler(params, { transport, echo });
      return { status: "ok", retcode: 0, data: data ?? null, message: "", wording: "", echo };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.#logger.warn(`[onebot] action ${action} failed: ${message}`);
      return this.#failed(200, message, echo);
    }
  }

  getStatus(): CoreStatus {
    return {
      startedAt: this.#startedAt,
      uptime: Math.floor((Date.now() - this.#startedAt) / 1000),
      online: Boolean(this.#self),
      self: this.#self,
      actions: this.#actions.size,
      transports: this.#transports.map((transport) => transport.status()),
      lastEventAt: this.#lastEventAt,
      lastEventType: this.#lastEventType,
    };
  }

  #failed(retcode: number, message: string, echo: unknown): OneBotApiResponse {
    return { status: "failed", retcode, data: null, message, wording: message, echo };
  }

  #restartHeartbeat(): void {
    this.#stopHeartbeat();
    if (this.#heartbeatInterval <= 0) return;
    this.#heartbeat = setInterval(() => {
      void this.emitEvent(this.heartbeatEvent());
    }, this.#heartbeatInterval);
    this.#heartbeat.unref?.();
  }

  #stopHeartbeat(): void {
    if (this.#heartbeat) clearInterval(this.#heartbeat);
    this.#heartbeat = null;
  }
}
