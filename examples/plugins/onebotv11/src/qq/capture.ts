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

function looksLikeSession(value: unknown): value is QQSession {
  if (!value || (typeof value !== "object" && typeof value !== "function")) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.getMsgService === "function"
    || typeof candidate.getGroupService === "function"
    || typeof candidate.getUixConvertService === "function"
    || (typeof candidate.init === "function" && typeof candidate.startNT === "function");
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
  #sessionWaitTimer: NodeJS.Timeout | null = null;
  #disposed = false;
  #sessionProxies = new WeakMap<object, QQSession>();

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
    if (this.#sessionWaitTimer) clearTimeout(this.#sessionWaitTimer);
    this.#sessionWaitTimer = null;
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

    const raw = wrapper as unknown as Record<string, unknown>;
    const sessionService = raw.NodeIQQNTWrapperSession;
    const startupService = raw.NodeIQQNTStartupSessionWrapper;
    this.#describeService("NodeIQQNTWrapperSession", sessionService);
    this.#describeService("NodeIQQNTStartupSessionWrapper", startupService);

    // QQ versions differ here. Older builds expose NodeIQQNTWrapperSession.create();
    // newer builds create/reuse the session through getNTWrapperSession,
    // StartupSessionWrapper or an engine. Never call a factory ourselves: proxy
    // the services and capture whatever QQ asks them to create.
    const sessionProxy = this.#proxyService(sessionService);
    const startupProxy = this.#proxyService(startupService);
    const loginProxy = wrapper.NodeIKernelLoginService
      ? this.#proxyService(wrapper.NodeIKernelLoginService, new Map<PropertyKey, unknown>([
        ["get", () => this.#loginService],
      ]))
      : wrapper.NodeIKernelLoginService;

    this.#pendingReplacement = { wrapper, sessionProxy, startupProxy, loginProxy };
    this.#sessionWaitTimer = setTimeout(() => {
      if (!this.#session) {
        this.#logger.warn("[onebot] QQ wrapper loaded but no session was captured yet; OneBot stays in waiting-login state");
      }
    }, 15_000);
    this.#sessionWaitTimer.unref?.();
    this.#update("waiting-login", "wrapper 已加载，等待聊天界面登录 QQ");
  }

  #describeService(name: string, service: unknown): void {
    if (!service) {
      this.#logger.warn(`[onebot] wrapper 未导出 ${name}`);
      return;
    }
    try {
      const keys = Object.getOwnPropertyNames(service as object);
      this.#logger.info(`[onebot] ${name} members: ${keys.slice(0, 40).join(", ")}`);
    } catch {
      // Diagnostics are optional.
    }
  }

  #proxyService(
    service: unknown,
    overrides: Map<PropertyKey, unknown> = new Map(),
  ): unknown {
    if (!service) return service;
    const capture = this;
    const serviceObject = service as object;
    const methods = new Map<PropertyKey, (...args: unknown[]) => unknown>();
    const callable = typeof service === "function";
    // Use a facade so exposing native non-configurable properties through a
    // Proxy cannot violate JS proxy invariants.
    const facade: object = callable ? function () {} : {};
    let proxy: unknown;
    const handler: ProxyHandler<object> = {
      get(_target, property) {
        if (overrides.has(property)) return overrides.get(property);
        const value = Reflect.get(serviceObject, property, serviceObject);
        if (typeof value !== "function" || property === "constructor") return value;
        if (!methods.has(property)) {
          methods.set(property, (...args: unknown[]) => {
            const result = Reflect.apply(value, serviceObject, args);
            return capture.#captureServiceResult(result);
          });
        }
        return methods.get(property);
      },
      has(_target, property) {
        return Reflect.has(serviceObject, property);
      },
      ownKeys() {
        return Reflect.ownKeys(serviceObject);
      },
      getOwnPropertyDescriptor(_target, property) {
        const descriptor = Reflect.getOwnPropertyDescriptor(serviceObject, property);
        return descriptor ? { ...descriptor, configurable: true } : undefined;
      },
      getPrototypeOf() {
        return Reflect.getPrototypeOf(serviceObject);
      },
      set(_target, property, value) {
        return Reflect.set(serviceObject, property, value, serviceObject);
      },
    };
    if (callable) {
      handler.construct = (_target, args, newTarget) => {
        const instance = Reflect.construct(service as Function, args, newTarget === proxy ? (service as Function) : newTarget as Function);
        return capture.#captureServiceResult(instance) as object;
      };
      handler.apply = (_target, thisArg, args) => {
        const result = Reflect.apply(service as Function, thisArg, args);
        return capture.#captureServiceResult(result);
      };
    }
    proxy = new Proxy(facade, handler);
    return proxy;
  }

  #captureServiceResult(result: unknown): unknown {
    if (looksLikeSession(result)) return this.#captureSession(result);
    if (result && typeof (result as { then?: unknown }).then === "function") {
      try {
        void (result as Promise<unknown>).then((value) => {
          if (looksLikeSession(value)) this.#captureSession(value);
        }).catch(() => {});
      } catch {
        // Ignore non-native thenables.
      }
    }
    return result;
  }

  #captureSession(session: QQSession): QQSession {
    if (!looksLikeSession(session)) return session;
    if (!this.#session) {
      this.#session = session;
      this.#logger.info("[onebot] captured QQ wrapper session");
      this.#maybeStart();
    }
    const cached = this.#sessionProxies.get(session as object);
    if (cached) return cached;
    const proxy = this.#wrapSessionForQQ(session);
    this.#sessionProxies.set(session as object, proxy);
    return proxy;
  }

  #pendingReplacement: {
    wrapper: WrapperNodeApi;
    sessionProxy: unknown;
    startupProxy: unknown;
    loginProxy: unknown;
  } | null = null;

  /** Called by the dlopen hook after wrapper parsing, to replace module.exports. */
  replacementExports(): unknown {
    if (!this.#pendingReplacement) return undefined;
    const { wrapper, sessionProxy, startupProxy, loginProxy } = this.#pendingReplacement;
    const overrides = new Map<PropertyKey, unknown>();
    if (sessionProxy) overrides.set("NodeIQQNTWrapperSession", sessionProxy);
    if (startupProxy) overrides.set("NodeIQQNTStartupSessionWrapper", startupProxy);
    if (loginProxy) overrides.set("NodeIKernelLoginService", loginProxy);
    const wrapperObject = wrapper as unknown as object;
    // Use a facade for the same reason as service proxies: wrapper.node is a
    // native object and its properties may be non-configurable.
    const facade: any = typeof wrapper === "function" ? function () {} : {};
    return new Proxy(facade, {
      get(_target, property) {
        if (overrides.has(property)) return overrides.get(property);
        const value = Reflect.get(wrapperObject, property, wrapperObject);
        return typeof value === "function" && property !== "constructor" ? value.bind(wrapperObject) : value;
      },
      has(_target, property) {
        return overrides.has(property) || Reflect.has(wrapperObject, property);
      },
      ownKeys() {
        return [...new Set([...Reflect.ownKeys(wrapperObject), ...overrides.keys()])]
          .filter((key): key is string | symbol => typeof key === "string" || typeof key === "symbol");
      },
      getOwnPropertyDescriptor(_target, property) {
        if (overrides.has(property)) {
          return { value: overrides.get(property), writable: true, enumerable: true, configurable: true };
        }
        const descriptor = Reflect.getOwnPropertyDescriptor(wrapperObject, property);
        return descriptor ? { ...descriptor, configurable: true } : undefined;
      },
      getPrototypeOf() {
        return Reflect.getPrototypeOf(wrapperObject);
      },
      set(_target, property, value) {
        if (overrides.has(property)) {
          overrides.set(property, value);
          return true;
        }
        return Reflect.set(wrapperObject, property, value, wrapperObject);
      },
    });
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
