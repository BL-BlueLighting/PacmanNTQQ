import fs from "node:fs";
import path from "node:path";
import type { MainContext } from "./types.js";
import { normalizeConfig, publicConfig, type OneBotPluginConfig } from "./config.js";
import { QQAdapter } from "./qq/adapter.js";
import { QQSessionCapture, type CaptureStatus } from "./qq/capture.js";
import { OneBotCore } from "./onebot/core.js";
import { registerActions } from "./onebot/actions.js";
import { HttpApiTransport } from "./onebot/http-server.js";
import { WsServerTransport } from "./onebot/ws-server.js";
import { ReverseWsTransport } from "./onebot/reverse-ws.js";
import { ReverseHttpTransport } from "./onebot/reverse-http.js";
import type { CoreSelfInfo, OneBotTransport } from "./onebot/types.js";
import type { QQSession, SelfInfo } from "./qq/types.js";

function readHostInfo(ctx: MainContext): Record<string, unknown> {
  try {
    return JSON.parse(fs.readFileSync(path.join(ctx.paths.app, "pacntqq", "host.json"), "utf8")) as Record<string, unknown>;
  } catch {
    return {};
  }
}

class OneBotPlugin {
  readonly #ctx: MainContext;
  #config: OneBotPluginConfig;
  readonly #core: OneBotCore;
  readonly #capture: QQSessionCapture;
  #adapter: QQAdapter | null = null;
  #captureStatus: CaptureStatus;
  #lastError: string | null = null;
  #applyQueue: Promise<unknown> = Promise.resolve();
  #closed = false;

  constructor(ctx: MainContext) {
    this.#ctx = ctx;
    const raw = ctx.config.get<Record<string, unknown>>();
    this.#config = normalizeConfig(raw);
    if (!raw || Object.keys(raw).length === 0) ctx.config.set(this.#config as unknown as Record<string, unknown>);
    this.#core = new OneBotCore({ logger: ctx.log, version: String(ctx.manifest.version ?? "1.0.0") });
    this.#core.setHeartbeatInterval(this.#config.heartbeatInterval);
    registerActions(this.#core, {
      getAdapter: () => this.#adapter,
      getSelf: () => this.#core.self,
      version: String(ctx.manifest.version ?? "1.0.0"),
    }, ctx.log);

    this.#captureStatus = {
      phase: "waiting-wrapper",
      message: "等待 QQ wrapper.node 加载",
      self: null,
      wrapperPath: null,
      sessionCaptured: false,
      updatedAt: Date.now(),
    };
    this.#capture = new QQSessionCapture(ctx.log, {
      onSession: (session, self) => this.#onSession(session, self),
      onOffline: (reason) => this.#onOffline(reason),
      onStatus: (status) => {
        this.#captureStatus = status;
        this.#pushStatus();
      },
    });
  }

  start(): void {
    this.#registerIpc();
    void this.#startTransports();
    this.#capture.start();
    this.#ctx.log.info("[onebot] plugin loaded; waiting for QQ login");
    this.#pushStatus();
  }

  async stop(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    try { this.#capture.stop(); } catch { /* ignore */ }
    if (this.#adapter) {
      try { await this.#adapter.stop(); } catch { /* ignore */ }
      this.#adapter = null;
    }
    await this.#core.close();
  }

  #registerIpc(): void {
    this.#ctx.ipc.handle("status", () => this.#snapshot());
    this.#ctx.ipc.handle("config.get", () => publicConfig(this.#config));
    this.#ctx.ipc.handle("config.apply", async (_event, raw: unknown) => {
      this.#applyQueue = this.#applyQueue.catch(() => undefined).then(() => this.#applyConfig(raw));
      return this.#applyQueue;
    });
    this.#ctx.ipc.handle("transports.reload", async () => {
      this.#applyQueue = this.#applyQueue.catch(() => undefined).then(async () => {
        await this.#startTransports();
        return this.#snapshot();
      });
      return this.#applyQueue;
    });
  }

  async #applyConfig(raw: unknown): Promise<Record<string, unknown>> {
    const next = normalizeConfig(raw);
    this.#config = next;
    this.#ctx.config.set(next as unknown as Record<string, unknown>);
    this.#core.setHeartbeatInterval(next.heartbeatInterval);
    this.#adapter?.setRuntimeOptions({
      reportSelfMessage: next.reportSelfMessage,
      messageFormat: next.messageFormat,
      emitRawEvents: next.emitRawEvents,
    });
    await this.#startTransports();
    this.#ctx.log.info("[onebot] configuration saved and transports reloaded");
    this.#pushStatus();
    return { ok: true, config: publicConfig(next), status: this.#snapshot() };
  }

  async #startTransports(): Promise<void> {
    if (this.#closed) return;
    if (!this.#config.accessToken) {
      const publicHosts = [this.#config.http.host, this.#config.ws.host]
        .filter((host) => host && !["127.0.0.1", "localhost", "::1", "[::1]"].includes(host));
      if (publicHosts.length) {
        this.#ctx.log.warn(`[onebot] no access token configured while binding non-loopback host(s): ${publicHosts.join(", ")}`);
      }
    }
    const transports: OneBotTransport[] = [];
    if (this.#config.http.enabled) {
      transports.push(new HttpApiTransport(this.#config.http, this.#config.accessToken, this.#core, this.#ctx.log, String(this.#ctx.manifest.version ?? "1.0.0")));
    }
    if (this.#config.ws.enabled) {
      transports.push(new WsServerTransport(this.#config.ws, this.#config.accessToken, this.#core, this.#ctx.log));
    }
    if (this.#config.reverseWs.enabled) {
      transports.push(new ReverseWsTransport(this.#config.reverseWs, this.#config.accessToken, this.#core, this.#ctx.log));
    }
    if (this.#config.reverseHttp.enabled) {
      transports.push(new ReverseHttpTransport(this.#config.reverseHttp, this.#config.accessToken, this.#core, this.#ctx.log));
    }
    try {
      await this.#core.replaceTransports(transports);
      this.#lastError = null;
    } catch (error) {
      this.#lastError = error instanceof Error ? error.message : String(error);
      this.#ctx.log.error("[onebot] transports reload failed", error);
    }
  }

  async #onSession(session: QQSession, self: SelfInfo): Promise<void> {
    if (this.#closed) return;
    if (this.#adapter) {
      try { await this.#adapter.stop(); } catch { /* ignore */ }
      this.#adapter = null;
    }
    this.#core.setSelf(null);
    const adapter = new QQAdapter(session, self, this.#ctx.log, {
      reportSelfMessage: this.#config.reportSelfMessage,
      messageFormat: this.#config.messageFormat,
      emitRawEvents: this.#config.emitRawEvents,
      tempDir: path.join(this.#ctx.paths.data, "tmp"),
      onEvent: (event) => { void this.#core.emitEvent(event); },
      onOffline: (reason) => this.#onOffline(reason),
    });
    try {
      await adapter.start();
      if (this.#closed) {
        await adapter.stop();
        return;
      }
      this.#adapter = adapter;
      const selfInfo: CoreSelfInfo = {
        user_id: Number(self.uin) || 0,
        nickname: adapter.self.nick || self.nick || "",
      };
      this.#core.setSelf(selfInfo);
      this.#lastError = null;
      this.#ctx.log.info(`[onebot] ready as ${selfInfo.user_id}; OneBot transports active`);
      this.#pushStatus();
    } catch (error) {
      this.#lastError = error instanceof Error ? error.message : String(error);
      this.#ctx.log.error("[onebot] unable to attach QQ message service", error);
      try { await adapter.stop(); } catch { /* ignore */ }
      throw error;
    }
  }

  #onOffline(reason: string): void {
    this.#core.setSelf(null);
    this.#lastError = reason;
    const adapter = this.#adapter;
    this.#adapter = null;
    if (adapter) void adapter.stop();
    this.#ctx.log.warn(`[onebot] QQ offline: ${reason}`);
    this.#pushStatus();
  }

  #snapshot(): Record<string, unknown> {
    const host = readHostInfo(this.#ctx);
    const self = this.#adapter?.self ?? this.#captureStatus.self;
    return {
      pacman: {
        running: true,
        name: "PacmanNTQQ",
        apiVersion: this.#ctx.apiVersion,
        plugin: {
          slug: this.#ctx.slug,
          version: String(this.#ctx.manifest.version ?? "0.0.0"),
          description: String(this.#ctx.manifest.description ?? ""),
        },
        loaderVersion: String(host.loaderVersion ?? ""),
        qqVersion: String(host.qqVersion ?? this.#ctx.electron.app.getVersion?.() ?? ""),
        dataRoot: this.#ctx.paths.root,
        pluginData: this.#ctx.paths.data,
        versions: {
          electron: process.versions.electron ?? "",
          chrome: process.versions.chrome ?? "",
          node: process.versions.node,
        },
      },
      qq: {
        ...this.#captureStatus,
        self: self ? { uin: self.uin, uid: self.uid, nick: self.nick } : null,
        adapterReady: Boolean(this.#adapter),
      },
      onebot: {
        ...this.#core.getStatus(),
        self: this.#core.self,
      },
      configPath: this.#ctx.config.path,
      lastError: this.#lastError,
      uptime: process.uptime(),
    };
  }

  #pushStatus(): void {
    try {
      this.#ctx.ipc.broadcast("onebot:status", this.#snapshot());
    } catch {
      // Renderer may not be loaded yet.
    }
  }
}

let plugin: OneBotPlugin | null = null;

export async function onLoad(ctx: MainContext): Promise<void> {
  plugin = new OneBotPlugin(ctx);
  plugin.start();
  ctx.onCleanup(() => {
    const instance = plugin;
    plugin = null;
    void instance?.stop();
  });
  ctx.hooks.on("onBeforeQuit", () => {
    void plugin?.stop();
  });
}

export async function onUnload(): Promise<void> {
  await plugin?.stop();
  plugin = null;
}
