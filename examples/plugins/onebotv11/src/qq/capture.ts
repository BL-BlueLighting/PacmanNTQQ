import type { Logger } from "../types.js";
import type { QQLoginService, QQSession, SelfInfo, WrapperNodeApi } from "./types.js";

export type CapturePhase =
  | "waiting-wrapper"
  | "waiting-login"
  | "starting"
  | "ready"
  | "offline"
  | "error"
  | "stopped";

export interface CaptureStatus {
  phase: CapturePhase;
  message: string;
  self: SelfInfo | null;
  wrapperPath: string | null;
  sessionCaptured: boolean;
  updatedAt: number;
}

export interface CaptureCallbacks {
  onSession(session: QQSession, self: SelfInfo): void | Promise<void>;
  onOffline(reason: string): void;
  onStatus(status: CaptureStatus): void;
}

interface LoginResult {
  uin?: string;
  uid?: string;
  nickName?: string;
  [key: string]: unknown;
}

export class QQSessionCapture {
  #logger: Logger;
  #callbacks: CaptureCallbacks;
  #originalDlopen: typeof process.dlopen | null = null;
  #installed = false;
  #captured = false;
  #loginService: QQLoginService | null = null;
  #loginListenerId: number | string | null = null;
  #session: QQSession | null = null;
  #wrapperPath: string | null = null;
  #self: SelfInfo | null = null;
  #phase: CapturePhase = "waiting-wrapper";
  #message = "等待 QQ wrapper.node 加载";
  #started = false;
  #startTimer: NodeJS.Timeout | null = null;
  #disposed = false;

  constructor(logger: Logger, callbacks: CaptureCallbacks) {
    this.#logger = logger;
    this.#callbacks = callbacks;
  }

  get status(): CaptureStatus {
    return {
      phase: this.#phase,
      message: this.#message,
      self: this.#self,
      wrapperPath: this.#wrapperPath,
      sessionCaptured: Boolean(this.#session),
      updatedAt: Date.now(),
    };
  }

  start(): void {
    if (this.#installed) return;
    this.#installed = true;
    const original = process.dlopen;
    this.#originalDlopen = original;
    const capture = this;
    process.dlopen = function patchedDlopen(this: NodeJS.Process, ...args: unknown[]) {
      // Electron/Node call this with either 2 or 3 arguments. Preserve the
      // exact arity and `this`: passing an explicit undefined flags value can
      // make Electron reject the call with "invalid dlopen mode".
      const result = Reflect.apply(original, this, args);
      const module = args[0] as NodeModule | undefined;
      const filename = String(args[1] ?? "");
      if (!capture.#captured && module && /wrapper\.node$/i.test(filename)) {
        capture.#captured = true;
        capture.#wrapperPath = filename;
        process.dlopen = original;
        capture.#logger.info(`[onebot] captured QQ wrapper: ${filename}`);
        try {
          capture.#installWrapper(module.exports as WrapperNodeApi);
          const replacement = capture.replacementExports();
          if (replacement) module.exports = replacement;
        } catch (error) {
          capture.#update("error", `初始化 wrapper 失败: ${error instanceof Error ? error.message : String(error)}`);
          capture.#logger.error("[onebot] wrapper initialization failed", error);
        }
      }
      return result;
    } as typeof process.dlopen;
    this.#update("waiting-wrapper", this.#message);
  }

  stop(): void {
    this.#disposed = true;
    if (this.#startTimer) clearTimeout(this.#startTimer);
    this.#startTimer = null;
    if (this.#loginService && this.#loginListenerId !== null) {
      try {
        this.#loginService.removeKernelLoginListener?.(this.#loginListenerId);
      } catch {
        // Best effort.
      }
    }
    if (this.#originalDlopen && process.dlopen !== this.#originalDlopen) {
      process.dlopen = this.#originalDlopen;
    }
    this.#update("stopped", "已停止");
  }

  #installWrapper(wrapper: WrapperNodeApi): void {
    const loginService = wrapper.NodeIKernelLoginService?.get?.();
    if (loginService) {
      this.#loginService = loginService;
      this.#attachLoginListener(loginService);
    } else {
      this.#logger.warn("[onebot] NodeIKernelLoginService.get() unavailable");
    }

    const sessionFactory = wrapper.NodeIQQNTWrapperSession;
    if (!sessionFactory?.create) {
      throw new Error("wrapper 缺少 NodeIQQNTWrapperSession.create");
    }
    const originalCreate = sessionFactory.create.bind(sessionFactory);
    const capture = this;
    const sessionProxy = new Proxy(sessionFactory, {
      get(target, property, receiver) {
        if (property === "create") {
          return (...args: unknown[]) => {
            const session = originalCreate(...args);
            capture.#captureSession(session);
            return capture.#wrapSessionForQQ(session);
          };
        }
        const value = Reflect.get(target, property, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const loginProxy = wrapper.NodeIKernelLoginService
      ? new Proxy(wrapper.NodeIKernelLoginService, {
        get(target, property, receiver) {
          if (property === "get" && capture.#loginService) return () => capture.#loginService;
          const value = Reflect.get(target, property, receiver);
          return typeof value === "function" ? value.bind(target) : value;
        },
      })
      : wrapper.NodeIKernelLoginService;

    this.#pendingReplacement = { wrapper, sessionProxy, loginProxy };
    this.#update("waiting-login", "wrapper 已加载，等待聊天界面登录 QQ");
  }

  #pendingReplacement: {
    wrapper: WrapperNodeApi;
    sessionProxy: unknown;
    loginProxy: unknown;
  } | null = null;

  /** Called by the dlopen hook after wrapper parsing, to replace module.exports. */
  replacementExports(): unknown {
    if (!this.#pendingReplacement) return undefined;
    const { wrapper, sessionProxy, loginProxy } = this.#pendingReplacement;
    return new Proxy(wrapper, {
      get(target, property, receiver) {
        if (property === "NodeIQQNTWrapperSession") return sessionProxy;
        if (property === "NodeIKernelLoginService") return loginProxy;
        return Reflect.get(target, property, receiver);
      },
    });
  }

  #captureSession(session: QQSession): void {
    if (this.#session) return;
    this.#session = session;
    this.#logger.info("[onebot] captured QQ wrapper session");
    this.#maybeStart();
  }

  #wrapSessionForQQ(session: QQSession): QQSession {
    const capture = this;
    return new Proxy(session, {
      get(target, property, receiver) {
        if (property === "init") {
          return (...args: unknown[]) => {
            const config = args[0] && typeof args[0] === "object" ? args[0] as Record<string, unknown> : {};
            capture.#captureSelfFromConfig(config);
            capture.#instrumentSessionListener(args[3]);
            const method = Reflect.get(target, property, receiver);
            return typeof method === "function" ? Reflect.apply(method, target, args) : undefined;
          };
        }
        if (property === "startNT") {
          return (...args: unknown[]) => {
            const method = Reflect.get(target, property, receiver);
            const result = typeof method === "function" ? Reflect.apply(method, target, args) : undefined;
            capture.#scheduleFallbackStart();
            return result;
          };
        }
        const value = Reflect.get(target, property, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      },
    }) as QQSession;
  }

  #instrumentSessionListener(listener: unknown): void {
    if (!listener || typeof listener !== "object") return;
    const target = listener as Record<string, unknown>;
    for (const method of ["onSessionInitComplete", "onNTSessionCreate", "onOpentelemetryInit"]) {
      const original = target[method];
      if (typeof original === "function") {
        try {
          target[method] = (...args: unknown[]) => {
            try {
              (original as (...args: unknown[]) => unknown).apply(listener, args);
            } finally {
              this.#scheduleFallbackStart();
            }
          };
        } catch {
          // Some native listener objects are read-only.
        }
      }
    }
  }

  #captureSelfFromConfig(config: Record<string, unknown>): void {
    const uin = String(config.selfUin ?? config.uin ?? "");
    const uid = String(config.selfUid ?? config.uid ?? "");
    if (!uin || this.#self) return;
    this.#self = { uin, uid, nick: "" };
    this.#update("waiting-login", "已获取账号，等待登录完成");
  }

  #attachLoginListener(service: QQLoginService): void {
    const capture = this;
    const listener = {
      onQRCodeLoginSucceed(result: LoginResult) {
        const uin = String(result?.uin ?? "");
        const uid = String(result?.uid ?? "");
        if (uin) capture.#setSelf({ uin, uid, nick: String(result.nickName ?? "") });
        capture.#scheduleFallbackStart(1000);
      },
      onUserLoggedIn(userid: string) {
        if (userid && !capture.#self?.uin) {
          capture.#setSelf({ uin: String(userid), uid: "", nick: "" });
        }
        capture.#scheduleFallbackStart(1000);
      },
      onLoginConnected() {
        capture.#logger.debug("[onebot] login service connected");
      },
      onLoginDisConnected() {
        capture.#backOnline(false, "QQ 登录服务已断开");
      },
      onLogoutSucceed() {
        capture.#backOnline(false, "QQ 已退出登录");
      },
      onQRCodeSessionFailed(errType: number, errCode: number) {
        capture.#logger.warn(`[onebot] QQ 登录失败 (${errType}/${errCode})`);
      },
      onLoginFailed(...args: unknown[]) {
        capture.#logger.warn("[onebot] QQ 登录失败", args);
      },
    };
    try {
      if (service.addKernelLoginListener) {
        this.#loginListenerId = service.addKernelLoginListener(listener);
      }
    } catch (error) {
      this.#logger.warn("[onebot] unable to attach login listener", error);
    }
  }

  #setSelf(self: SelfInfo): void {
    this.#self = {
      uin: self.uin,
      uid: self.uid || this.#self?.uid || "",
      nick: self.nick || this.#self?.nick || "",
    };
    this.#update("starting", "已登录，正在启动 OneBot");
    this.#scheduleFallbackStart(600);
  }

  #scheduleFallbackStart(delay = 2500): void {
    if (this.#disposed || this.#started) return;
    if (this.#startTimer) clearTimeout(this.#startTimer);
    this.#startTimer = setTimeout(() => {
      this.#startTimer = null;
      this.#maybeStart();
    }, delay);
    this.#startTimer.unref?.();
  }

  #maybeStart(): void {
    if (this.#disposed || this.#started) return;
    if (!this.#session || !this.#self?.uin) return;
    this.#started = true;
    this.#update("starting", "正在连接 QQ 消息服务");
    void Promise.resolve(this.#callbacks.onSession(this.#session, this.#self))
      .then(() => this.#update("ready", "OneBot 已就绪"))
      .catch((error) => {
        this.#started = false;
        this.#logger.error("[onebot] session callback failed", error);
        this.#update("error", error instanceof Error ? error.message : String(error));
      });
  }

  #backOnline(online: boolean, reason: string): void {
    if (!online) {
      this.#logger.warn(`[onebot] QQ offline: ${reason}`);
      this.#update("offline", reason);
      try {
        this.#callbacks.onOffline(reason);
      } catch (error) {
        this.#logger.warn("[onebot] offline callback failed", error);
      }
      this.#started = false;
      this.#self = null;
      this.#scheduleFallbackStart(5000);
    }
  }

  #update(phase: CapturePhase, message: string): void {
    this.#phase = phase;
    this.#message = message;
    try {
      this.#callbacks.onStatus(this.status);
    } catch (error) {
      this.#logger.warn("[onebot] status callback failed", error);
    }
  }
}
