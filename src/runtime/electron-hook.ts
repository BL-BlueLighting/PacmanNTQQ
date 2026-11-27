import { createRequire } from "node:module";
import path from "node:path";
import { BrowserWindow, app, session, type Session, type WebContents } from "electron";
import type { RuntimeConfig } from "../shared/types.js";
import type { RendererBootConfig } from "./api-types.js";
import { buildRendererBootConfig } from "./boot-config.js";
import { createLogger } from "./logger.js";
import { installProtocolForSession, loaderRendererUrl } from "./protocol.js";

const nodeRequire = createRequire(__filename);
const logger = createLogger("electron-hook");
const installedSessions = new WeakSet<Session>();
const installedContents = new WeakSet<WebContents>();
const loggedInContents = new WeakSet<WebContents>();

export interface ElectronHookOptions {
  runtime: RuntimeConfig;
  preloadPath: string;
  onWindowCreating(options: unknown): void;
  onWindowCreated(window: BrowserWindow): void;
  onLogin(uid: unknown): void;
}

interface SessionLike extends Session {
  getPreloads?: () => string[];
  setPreloads?: (preloads: string[]) => void;
  getPreloadScripts?: () => Array<{ id?: string; filePath: string; type?: string }>;
  registerPreloadScript?: (script: { id?: string; filePath: string; type?: string }) => string;
}

function addSessionPreload(target: SessionLike, preloadPath: string): void {
  if (installedSessions.has(target)) return;
  installedSessions.add(target);

  // Electron 35+ exposes the modern registration API. Using it avoids the
  // deprecated setPreloads path and the noisy warnings it emits.
  if (typeof target.registerPreloadScript === "function") {
    try {
      const scripts = target.getPreloadScripts?.() ?? [];
      if (!scripts.some((script) => script.filePath === preloadPath)) {
        target.registerPreloadScript({
          id: "pacntqq-loader",
          filePath: preloadPath,
          type: "frame",
        });
      }
      return;
    } catch (error) {
      logger.warn("Unable to register preload script with the modern API:", error);
    }
  }

  try {
    if (typeof target.getPreloads === "function" && typeof target.setPreloads === "function") {
      const current = target.getPreloads() ?? [];
      if (!current.includes(preloadPath)) {
        target.setPreloads([preloadPath, ...current]);
      }
    } else if (typeof target.setPreloads === "function") {
      target.setPreloads([preloadPath]);
    }
  } catch (error) {
    logger.warn("Unable to register session preload:", error);
  }

  try {
    const original = target.getPreloadScripts?.bind(target);
    if (original) {
      target.getPreloadScripts = () => {
        const scripts = original();
        if (scripts.some((script) => script.filePath === preloadPath)) return scripts;
        return [{ filePath: preloadPath, type: "frame" }, ...scripts];
      };
    }
  } catch (error) {
    logger.warn("Unable to patch session.getPreloadScripts:", error);
  }
}

function patchPreloadPaths(contents: WebContents, preloadPath: string): void {
  try {
    const original = contents._getPreloadPaths;
    if (typeof original === "function") {
      contents._getPreloadPaths = () => {
        const paths = original.call(contents);
        return paths.includes(preloadPath) ? paths : [preloadPath, ...paths];
      };
    }
  } catch (error) {
    logger.warn("Unable to patch webContents._getPreloadPaths:", error);
  }
}

function findLoginUid(args: unknown[]): unknown | null {
  for (const value of args) {
    if (!value || typeof value !== "object") continue;
    const record = value as Record<string, unknown>;
    if (record.cmdName === "nodeIKernelSessionListener/onSessionInitComplete") {
      const payload = record.payload as Record<string, unknown> | undefined;
      if (payload && "uid" in payload) return payload.uid;
    }
  }
  return null;
}

function patchLoginProxy(contents: WebContents, onLogin: (uid: unknown) => void): void {
  if (loggedInContents.has(contents)) return;
  loggedInContents.add(contents);
  const original = contents.send.bind(contents);
  const wrapped = (channel: string, ...args: unknown[]): void => {
    try {
      if (typeof channel === "string" && channel.includes("RM_IPCFROM_")) {
        const uid = findLoginUid(args);
        if (uid !== null) onLogin(uid);
      }
    } catch {
      // Never let the observer break QQ's own IPC.
    }
    original(channel, ...args);
  };
  try {
    contents.send = wrapped;
  } catch (error) {
    logger.warn("Unable to patch webContents.send for login hook:", error);
  }
}

function injectRendererFallback(
  contents: WebContents,
  runtime: RuntimeConfig,
  bootConfig: RendererBootConfig,
): void {
  const url = loaderRendererUrl(runtime);
  const code = `(() => {
    try {
      // Always import: the renderer boot() is idempotent, and this retry path
      // also covers a preload injection that failed to reach the main world.
      globalThis.__PACNTQQ_RENDERER_BOOT__ = true;
      import(${JSON.stringify(url)})
        .then((module) => module.boot(${JSON.stringify(bootConfig)}))
        .catch((error) => console.error("[PacmanNTQQ] renderer boot failed", error));
    } catch (error) {
      console.error("[PacmanNTQQ] renderer injection failed", error);
    }
  })()`;
  const install = (): void => {
    if (contents.isDestroyed()) return;
    contents.executeJavaScript(code, false).catch((error) => {
      logger.warn("Renderer fallback injection failed:", error);
    });
  };
  try {
    contents.on("dom-ready", install);
    if (contents.getURL()) install();
  } catch (error) {
    logger.warn("Unable to attach renderer fallback:", error);
  }
}

function installForContents(
  contents: WebContents,
  options: ElectronHookOptions,
  bootConfig: RendererBootConfig,
): void {
  if (installedContents.has(contents)) return;
  installedContents.add(contents);
  try {
    installProtocolForSession(contents.session, options.runtime);
    addSessionPreload(contents.session as SessionLike, options.preloadPath);
    patchPreloadPaths(contents, options.preloadPath);
    patchLoginProxy(contents, options.onLogin);
    injectRendererFallback(contents, options.runtime, bootConfig);
  } catch (error) {
    logger.warn("Unable to prepare webContents:", error);
  }
}

export function installElectronHook(options: ElectronHookOptions): void {
  const bootConfig = buildRendererBootConfig(options.runtime);
  const electronExports = nodeRequire("electron") as Record<string, unknown>;
  const OriginalBrowserWindow = electronExports.BrowserWindow as typeof BrowserWindow;

  const browserWindowProxy = new Proxy(OriginalBrowserWindow, {
    construct(target, args, newTarget) {
      if (!args[0] || typeof args[0] !== "object") args[0] = {};
      try {
        options.onWindowCreating(args[0]);
      } catch (error) {
        logger.error("onBrowserWindowCreating hook failed:", error);
      }

      // Best effort: register session infrastructure before the webContents is
      // created. This works for default/partition sessions once the app is ready.
      try {
        const preferences = (args[0] as Record<string, unknown>).webPreferences as
          | Record<string, unknown>
          | undefined;
        const partition = typeof preferences?.partition === "string"
          ? preferences.partition
          : undefined;
        const targetSession = partition ? session.fromPartition(partition) : session.defaultSession;
        if (targetSession) {
          installProtocolForSession(targetSession, options.runtime);
          addSessionPreload(targetSession as SessionLike, options.preloadPath);
        }
      } catch {
        // Sessions are often unavailable before app ready; fallback below.
      }

      const window = Reflect.construct(target, args, newTarget) as BrowserWindow;
      try {
        const targetSession = window.webContents.session;
        installProtocolForSession(targetSession, options.runtime);
        addSessionPreload(targetSession as SessionLike, options.preloadPath);
        patchPreloadPaths(window.webContents, options.preloadPath);
        patchLoginProxy(window.webContents, options.onLogin);
        installForContents(window.webContents, options, bootConfig);
        options.onWindowCreated(window);
      } catch (error) {
        logger.error("Failed to initialize BrowserWindow:", error);
      }
      return window;
    },
  });

  const wrappedExports = new Proxy(electronExports, {
    get(target, property, receiver) {
      if (property === "BrowserWindow") return browserWindowProxy;
      return Reflect.get(target, property, receiver);
    },
  });

  const moduleCtor = nodeRequire("node:module") as unknown as {
    _load: (request: string, parent: unknown, isMain: boolean) => unknown;
  };
  const originalLoad = moduleCtor._load;
  moduleCtor._load = function patchedLoad(
    this: unknown,
    request: string,
    parent: unknown,
    isMain: boolean,
  ): unknown {
    if (request === "electron") return wrappedExports;
    return originalLoad.call(this, request, parent, isMain);
  };

  app.whenReady().then(() => {
    try {
      installProtocolForSession(session.defaultSession, options.runtime);
      addSessionPreload(session.defaultSession as SessionLike, options.preloadPath);
    } catch (error) {
      logger.warn("Unable to initialize the default session:", error);
    }
  }).catch((error) => logger.error("app.whenReady failed in loader hook:", error));
}

export function setupSchemeCommandLine(scheme: string): void {
  try {
    const existing = app.commandLine.getSwitchValue("fetch-schemes");
    const values = [existing, scheme].filter(Boolean).join(",");
    app.commandLine.appendSwitch("fetch-schemes", values);
  } catch (error) {
    logger.warn("Unable to register fetch scheme:", error);
  }
}

export function preloadPathFor(runtime: RuntimeConfig): string {
  return path.join(runtime.loaderRoot, "preload.cjs");
}
