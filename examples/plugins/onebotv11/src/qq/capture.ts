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
    || typeof candidate.getUixConvertService === "function";
}

/**
 * Find QQ's already-created session without replacing any wrapper exports.
 *
 * The wrapper in current QQNT exposes NodeIQQNTWrapperSession.getNTWrapperSession
 * and QQ creates/initializes the session under "nt_1". Older versions exposed a
 * create() factory, but calling that from a plugin can create a second,
 * uninitialized session and break the login window. We therefore only read the
 * session after QQ has logged in, and never proxy wrapper.node.
 */
export class QQSessionCapture {
  readonly #logger: Logger;
  readonly #callbacks: CaptureCallbacks;
  #originalDlopen: typeof process.dlopen | null = null;
  #installed = false;
  #captured = false;
  #wrapper: WrapperNodeApi | null = null;
  #wrapperPath: string | null = null;
  #loginService: QQLoginService | null = null;
  #loginListenerId: number | string | null = null;
  #session: QQSession | null = null;
  #self: SelfInfo | null = null;
  #phase: CapturePhase = "waiting-wrapper";
  #message = "等待 QQ wrapper.node 加载";
  #started = false;
  #acquireTimer: NodeJS.Timeout | null = null;
  #acquireAttempts = 0;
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
        } catch (error) {
          capture.#logger.error("[onebot] wrapper inspection failed", error);
          capture.#update("error", `初始化 wrapper 失败: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      return result;
    } as typeof process.dlopen;
    this.#update("waiting-wrapper", this.#message);
  }

  stop(): void {
    this.#disposed = true;
    if (this.#acquireTimer) clearTimeout(this.#acquireTimer);
    this.#acquireTimer = null;
    if (this.#loginService && this.#loginListenerId !== null) {
      try { this.#loginService.removeKernelLoginListener?.(this.#loginListenerId); } catch { /* ignore */ }
    }
    if (this.#originalDlopen && process.dlopen !== this.#originalDlopen) {
      process.dlopen = this.#originalDlopen;
    }
    this.#update("stopped", "已停止");
  }

  #installWrapper(wrapper: WrapperNodeApi): void {
    this.#wrapper = wrapper;
    const raw = wrapper as unknown as Record<string, unknown>;
    this.#logger.info(`[onebot] wrapper exports: ${Object.getOwnPropertyNames(raw).slice(0, 40).join(", ")}`);
    this.#describeService("NodeIQQNTWrapperSession", raw.NodeIQQNTWrapperSession);
    this.#describeService("NodeIQQNTStartupSessionWrapper", raw.NodeIQQNTStartupSessionWrapper);

    const loginService = wrapper.NodeIKernelLoginService?.get?.();
    if (loginService) {
      this.#loginService = loginService;
      this.#attachLoginListener(loginService);
    } else {
      this.#logger.warn("[onebot] NodeIKernelLoginService.get() unavailable");
    }
    this.#update("waiting-login", "wrapper 已加载，等待聊天界面登录 QQ");
  }

  #describeService(name: string, service: unknown): void {
    if (!service) {
      this.#logger.warn(`[onebot] wrapper 未导出 ${name}`);
      return;
    }
    try {
      this.#logger.info(`[onebot] ${name} members: ${Object.getOwnPropertyNames(service as object).slice(0, 40).join(", ")}`);
    } catch {
      // Diagnostics only.
    }
  }

  #attachLoginListener(service: QQLoginService): void {
    const capture = this;
    const listener = {
      onQRCodeLoginSucceed(result: LoginResult) {
        const uin = String(result?.uin ?? "");
        const uid = String(result?.uid ?? "");
        capture.#logger.info(`[onebot] QQ login succeeded: ${uin || "unknown"}`);
        if (uin) capture.#setSelf({ uin, uid, nick: String(result.nickName ?? "") });
        capture.#scheduleAcquire(800);
      },
      onUserLoggedIn(userid: string) {
        capture.#logger.info(`[onebot] QQ already logged in: ${userid || "unknown"}`);
        if (userid) {
          capture.#setSelf({
            uin: String(userid),
            uid: capture.#self?.uid ?? "",
            nick: capture.#self?.nick ?? "",
          });
        }
        capture.#scheduleAcquire(800);
      },
      onLoginConnected() {
        capture.#logger.debug("[onebot] login service connected");
      },
      onLoginDisConnected() {
        capture.#backOffline("QQ 登录服务已断开");
      },
      onLogoutSucceed() {
        capture.#backOffline("QQ 已退出登录");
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
    this.#update("starting", "已登录，正在连接 QQ 会话");
    this.#scheduleAcquire(800);
  }

  #scheduleAcquire(delay = 1000): void {
    if (this.#disposed || this.#started) return;
    if (this.#acquireTimer) clearTimeout(this.#acquireTimer);
    this.#acquireTimer = setTimeout(() => {
      this.#acquireTimer = null;
      void this.#acquireSession();
    }, delay);
    this.#acquireTimer.unref?.();
  }

  async #acquireSession(): Promise<void> {
    if (this.#disposed || this.#started) return;
    if (!this.#wrapper || !this.#self?.uin) return;
    const raw = this.#wrapper as unknown as Record<string, unknown>;
    const service = raw.NodeIQQNTWrapperSession as Record<string, unknown> | undefined;
    let session: QQSession | undefined;
    try {
      const getter = service?.getNTWrapperSession;
      if (typeof getter === "function") {
        const candidate = (getter as (...args: unknown[]) => unknown).call(service, "nt_1");
        const resolved = candidate && typeof (candidate as Promise<unknown>).then === "function"
          ? await candidate
          : candidate;
        if (looksLikeSession(resolved)) session = resolved;
      }
    } catch (error) {
      this.#logger.warn("[onebot] unable to acquire QQ wrapper session", error);
    }
    if (session) {
      this.#session = session;
      this.#logger.info("[onebot] acquired QQ wrapper session");
      this.#start();
      return;
    }

    this.#acquireAttempts += 1;
    if (this.#acquireAttempts % 5 === 0) {
      this.#logger.warn(
        `[onebot] waiting for QQ wrapper session (attempt ${this.#acquireAttempts}); ` +
        "if this persists, QQ's current wrapper may use another session API",
      );
    }
    if (this.#acquireAttempts < 60) this.#scheduleAcquire(1000);
    else this.#update("error", "无法获取 QQ wrapper 会话");
  }

  #start(): void {
    if (this.#disposed || this.#started || !this.#session || !this.#self?.uin) return;
    this.#started = true;
    this.#update("starting", "正在连接 QQ 消息服务");
    void Promise.resolve(this.#callbacks.onSession(this.#session, this.#self))
      .then(() => this.#update("ready", "OneBot 已就绪"))
      .catch((error) => {
        this.#started = false;
        this.#logger.error("[onebot] session callback failed", error);
        this.#update("error", error instanceof Error ? error.message : String(error));
        this.#scheduleAcquire(3000);
      });
  }

  #backOffline(reason: string): void {
    this.#logger.warn(`[onebot] QQ offline: ${reason}`);
    this.#update("offline", reason);
    try { this.#callbacks.onOffline(reason); } catch (error) {
      this.#logger.warn("[onebot] offline callback failed", error);
    }
    this.#started = false;
    this.#session = null;
    this.#self = null;
    this.#acquireAttempts = 0;
  }

  #update(phase: CapturePhase, message: string): void {
    this.#phase = phase;
    this.#message = message;
    try { this.#callbacks.onStatus(this.status); } catch (error) {
      this.#logger.warn("[onebot] status callback failed", error);
    }
  }
}
