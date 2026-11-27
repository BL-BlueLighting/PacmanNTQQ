import { contextBridge, ipcRenderer, webFrame } from "electron";
import type {
  JsonConfigStore,
  PreloadBootstrapConfig,
  PreloadBootstrapPlugin,
} from "../shared/types.js";
import type { PreloadPluginContext, PreloadPluginModule } from "./api-types.js";
import { API_VERSION, BRIDGE_KEY, IPC_BOOTSTRAP, IPC_CHANNEL, IPC_EVENT } from "../shared/constants.js";
import { createLogger } from "./logger.js";

type EventCallback = (source: string, ...args: unknown[]) => void;

interface EventPayload {
  source: string;
  channel: string;
  args: unknown[];
}

interface BridgeApi {
  version: string;
  invoke(plugin: string, channel: string, ...args: unknown[]): Promise<unknown>;
  send(plugin: string, channel: string, ...args: unknown[]): void;
  on(channel: string, listener: EventCallback): () => void;
  off(channel: string, listener: EventCallback): void;
}

const log = createLogger("preload");
const isMainFrame = (process as unknown as { isMainFrame?: boolean }).isMainFrame;

function readBootstrap(): PreloadBootstrapConfig | null {
  try {
    const value = ipcRenderer.sendSync(IPC_BOOTSTRAP) as PreloadBootstrapConfig | undefined;
    if (!value || typeof value !== "object" || !Array.isArray(value.plugins)) return null;
    return value;
  } catch (error) {
    log.error("Unable to obtain loader bootstrap data:", error);
    return null;
  }
}

function normalizePreloadModule(value: unknown): PreloadPluginModule {
  if (!value || (typeof value !== "object" && typeof value !== "function")) {
    throw new Error("Plugin preload entry must export an object.");
  }
  if (typeof value === "function") return { onLoad: value as PreloadPluginModule["onLoad"] };
  const object = value as Record<string, unknown>;
  if (typeof object.default === "function") {
    return { onLoad: object.default as PreloadPluginModule["onLoad"] };
  }
  if (object.default && typeof object.default === "object") {
    return object.default as PreloadPluginModule;
  }
  return object as PreloadPluginModule;
}

function createLazyFsConfig(dataDir: string): JsonConfigStore {
  const file = `${dataDir}/config.json`;
  const getFs = () => {
    try {
      return require("node:fs") as typeof import("node:fs");
    } catch {
      throw new Error("The Node filesystem API is unavailable in this preload context.");
    }
  };
  const read = (): Record<string, unknown> => {
    try {
      const fs = getFs();
      const value = JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
      if (value && typeof value === "object" && !Array.isArray(value)) {
        return value as Record<string, unknown>;
      }
    } catch {
      // Missing/invalid config is empty.
    }
    return {};
  };
  const write = (value: Record<string, unknown>): void => {
    const fs = getFs();
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    const temp = `${file}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
    fs.renameSync(temp, file);
  };
  return {
    path: file,
    get: () => read(),
    set: (value: Record<string, unknown>) => write(value),
    patch: (value: Record<string, unknown>) => {
      const next = { ...read(), ...value };
      write(next);
      return next;
    },
  } as JsonConfigStore;
}

function exposeBridge(bootstrap: PreloadBootstrapConfig): void {
  const listeners = new Map<string, Set<EventCallback>>();
  if (!(globalThis as unknown as Record<string, unknown>).__PACNTQQ_EVENT_LISTENER__) {
    (globalThis as unknown as Record<string, unknown>).__PACNTQQ_EVENT_LISTENER__ = true;
    ipcRenderer.on(IPC_EVENT, (_event, raw: unknown) => {
      if (!raw || typeof raw !== "object") return;
      const payload = raw as EventPayload;
      if (typeof payload.channel !== "string" || !Array.isArray(payload.args)) return;
      const callbacks = listeners.get(payload.channel);
      if (!callbacks) return;
      for (const callback of [...callbacks]) {
        try {
          callback(payload.source, ...payload.args);
        } catch (error) {
          log.error(`Renderer event handler for "${payload.channel}" failed:`, error);
        }
      }
    });
  }

  const bridge: BridgeApi = {
    version: bootstrap.loaderVersion,
    invoke: (plugin, channel, ...args) =>
      ipcRenderer.invoke(IPC_CHANNEL, { kind: "invoke", plugin, channel, args }),
    send: (plugin, channel, ...args) => {
      ipcRenderer.send(`${IPC_CHANNEL}:send`, { kind: "event", plugin, channel, args });
    },
    on: (channel, listener) => {
      const callbacks = listeners.get(channel) ?? new Set<EventCallback>();
      callbacks.add(listener);
      listeners.set(channel, callbacks);
      return () => {
        callbacks.delete(listener);
        if (!callbacks.size) listeners.delete(channel);
      };
    },
    off: (channel, listener) => {
      const callbacks = listeners.get(channel);
      callbacks?.delete(listener);
      if (callbacks && !callbacks.size) listeners.delete(channel);
    },
  };

  try {
    contextBridge.exposeInMainWorld(BRIDGE_KEY, bridge);
  } catch (error) {
    log.error(`Unable to expose ${BRIDGE_KEY} in the main world:`, error);
  }
}

function bootRenderer(bootstrap: PreloadBootstrapConfig): void {
  const func = (url: string, config: unknown): unknown => {
    const scope = globalThis as unknown as Record<string, unknown>;
    if (scope.__PACNTQQ_RENDERER_BOOT__) return scope.__PACNTQQ_RENDERER_BOOT__;
    scope.__PACNTQQ_RENDERER_BOOT__ = import(url)
      .then((module: { boot?: (cfg: unknown) => unknown }) => {
        if (typeof module.boot !== "function") {
          throw new Error("Renderer bundle does not export boot().");
        }
        return module.boot(config);
      })
      .catch((error: unknown) => {
        console.error("[PacmanNTQQ] renderer boot failed", error);
        throw error;
      });
    return scope.__PACNTQQ_RENDERER_BOOT__;
  };

  try {
    if (typeof contextBridge.executeInMainWorld === "function") {
      contextBridge.executeInMainWorld({
        func,
        args: [bootstrap.rendererUrl, bootstrap.rendererConfig],
      });
      return;
    }
  } catch (error) {
    log.warn("executeInMainWorld failed; using webFrame fallback:", error);
  }

  const code = `(() => {
    try {
      const scope = globalThis;
      if (scope.__PACNTQQ_RENDERER_BOOT__) return;
      scope.__PACNTQQ_RENDERER_BOOT__ = import(${JSON.stringify(bootstrap.rendererUrl)})
        .then((module) => module.boot(${JSON.stringify(bootstrap.rendererConfig)}))
        .catch((error) => { console.error("[PacmanNTQQ] renderer boot failed", error); throw error; });
    } catch (error) { console.error("[PacmanNTQQ] renderer injection failed", error); }
  })()`;
  webFrame.executeJavaScript(code).catch((error) => {
    log.error("Renderer injection failed:", error);
  });
}

function createPreloadContext(plugin: PreloadBootstrapPlugin): {
  context: PreloadPluginContext;
  cleanups: Array<() => void>;
} {
  const cleanups: Array<() => void> = [];
  const pluginLog = createLogger(`preload/${plugin.slug}`);
  const ipcCleanups: Array<() => void> = [];
  const context: PreloadPluginContext = {
    apiVersion: API_VERSION,
    manifest: plugin.manifest,
    slug: plugin.slug,
    paths: {
      root: "",
      plugin: plugin.path,
      data: plugin.dataPath,
      loader: "",
      app: "",
    },
    log: pluginLog,
    config: createLazyFsConfig(plugin.dataPath),
    electron: {
      ipcRenderer,
      contextBridge,
      webFrame,
    },
    ipc: {
      send: (channel, ...args) => ipcRenderer.send(channel, ...args),
      invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
      on: (channel, listener) => {
        const wrapped = (event: unknown, ...args: unknown[]) => listener(event, ...args);
        ipcRenderer.on(channel, wrapped);
        const remove = (): void => {
          ipcRenderer.off(channel, wrapped);
        };
        ipcCleanups.push(remove);
        return remove;
      },
    },
    expose: (key, api) => {
      try {
        contextBridge.exposeInMainWorld(key, api);
      } catch (error) {
        pluginLog.error(`Unable to expose "${key}":`, error);
      }
    },
    onCleanup: (callback) => {
      cleanups.push(callback);
      return () => {
        const index = cleanups.indexOf(callback);
        if (index >= 0) cleanups.splice(index, 1);
      };
    },
  };
  cleanups.push(() => {
    for (const remove of ipcCleanups.reverse()) remove();
  });
  return { context, cleanups };
}

function loadPreloadPlugins(bootstrap: PreloadBootstrapConfig): Array<{
  module: PreloadPluginModule;
  cleanups: Array<() => void>;
}> {
  const loaded: Array<{ module: PreloadPluginModule; cleanups: Array<() => void> }> = [];
  for (const plugin of bootstrap.plugins) {
    try {
      const raw = require(plugin.preload) as unknown;
      const module = normalizePreloadModule(raw);
      const { context, cleanups } = createPreloadContext(plugin);
      context.paths.root = bootstrap.paths.root;
      context.paths.loader = bootstrap.paths.loader;
      context.paths.app = bootstrap.paths.app;
      const result = module.onLoad?.(context);
      if (result && typeof (result as Promise<void>).then === "function") {
        void (result as Promise<void>).catch((error: unknown) => {
          log.error(`Preload onLoad for "${plugin.slug}" failed:`, error);
        });
      }
      loaded.push({ module, cleanups });
      log.info(`Loaded preload plugin ${plugin.slug}@${plugin.version}`);
    } catch (error) {
      log.error(`Failed to load preload plugin "${plugin.slug}":`, error);
    }
  }
  return loaded;
}

function main(): void {
  if (isMainFrame === false) return;
  const bootstrap = readBootstrap();
  if (!bootstrap) return;
  if (bootstrap.privacyLocked) return;

  exposeBridge(bootstrap);
  bootRenderer(bootstrap);

  const loaded = loadPreloadPlugins(bootstrap);
  let unloaded = false;
  const unload = (reason: string): void => {
    if (unloaded) return;
    unloaded = true;
    for (const entry of loaded.reverse()) {
      try {
        entry.module.onUnload?.(reason);
      } catch (error) {
        log.error("Preload onUnload failed:", error);
      }
      const cleanupSnapshot = [...entry.cleanups].reverse();
      entry.cleanups.length = 0;
      for (const cleanup of cleanupSnapshot) {
        try {
          cleanup();
        } catch (error) {
          log.error("Preload cleanup failed:", error);
        }
      }
    }
  };
  const onShutdown = (_event: unknown, payload: unknown): void => {
    if (!payload || typeof payload !== "object") return;
    const record = payload as { source?: unknown; channel?: unknown };
    if (record.source === "pacntqq" && record.channel === "$shutdown") {
      unload("privacy-violation");
    }
  };
  ipcRenderer.on(IPC_EVENT, onShutdown);
  window.addEventListener("pagehide", () => {
    ipcRenderer.off(IPC_EVENT, onShutdown);
    unload("page-unload");
  }, { once: true });
}

main();
