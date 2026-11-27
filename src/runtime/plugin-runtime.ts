import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import {
  BrowserWindow,
  app,
  dialog,
  ipcMain,
  net,
  protocol,
  session,
  shell,
} from "electron";
import type {
  InstalledPlugin,
  Logger,
  PrivacyEvent,
  RuntimeConfig,
  RuntimePlugin,
} from "../shared/types.js";
import { API_VERSION } from "../shared/constants.js";
import type {
  MainPluginContext,
  MainPluginModule,
  PageOpenOptions,
  PluginPaths,
} from "./api-types.js";
import { createConfigStore } from "./json-config.js";
import { HookBus } from "./hooks.js";
import { createLogger } from "./logger.js";
import type { BridgeRegistry } from "./ipc-registry.js";
import type { PageManager } from "./pages.js";
import { pluginAssetUrl } from "./protocol.js";
import { isPathInside } from "../core/util.js";

const nodeRequire = createRequire(__filename);

interface LoadedPlugin {
  runtime: RuntimePlugin;
  module: MainPluginModule;
  context: MainPluginContext;
  cleanups: Array<() => void>;
}

function normalizeModule(value: unknown): MainPluginModule {
  if (!value || (typeof value !== "object" && typeof value !== "function")) {
    throw new Error("Plugin main entry must export an object.");
  }
  if (typeof value === "function") {
    return { onLoad: value as MainPluginModule["onLoad"] };
  }
  const object = value as Record<string, unknown>;
  if (typeof object.default === "function") {
    return { onLoad: object.default as MainPluginModule["onLoad"] };
  }
  if (object.default && typeof object.default === "object") {
    return object.default as MainPluginModule;
  }
  return object as MainPluginModule;
}

function safePluginAsset(runtime: RuntimeConfig, slug: string, relative: string): string {
  const normalized = relative.replace(/\\/g, "/");
  if (normalized.startsWith("/") || normalized.split("/").includes("..")) {
    throw new Error("Plugin asset path must stay inside the plugin directory.");
  }
  return pluginAssetUrl(runtime, slug, normalized);
}

export class MainPluginRuntime {
  readonly #runtime: RuntimeConfig;
  readonly #logger: Logger;
  readonly #registry: BridgeRegistry;
  readonly #pages: PageManager;
  readonly #hooks: HookBus;
  readonly #loaded = new Map<string, LoadedPlugin>();
  #locked = false;

  constructor(
    runtime: RuntimeConfig,
    registry: BridgeRegistry,
    pages: PageManager,
    logger: Logger,
  ) {
    this.#runtime = runtime;
    this.#registry = registry;
    this.#pages = pages;
    this.#logger = logger;
    this.#hooks = new HookBus(logger);
  }

  get locked(): boolean {
    return this.#locked;
  }

  get loadedSlugs(): string[] {
    return [...this.#loaded.keys()];
  }

  loadAll(): void {
    const successfullyLoaded = new Set<string>();
    for (const plugin of this.#runtime.plugins) {
      if (this.#locked) break;
      const missingDeps = (plugin.manifest.dependencies ?? []).filter(
        (dependency) => !successfullyLoaded.has(dependency),
      );
      if (missingDeps.length) {
        this.#logger.error(
          `Skipping plugin "${plugin.slug}": required dependencies not loaded: ${missingDeps.join(", ")}`,
        );
        continue;
      }
      try {
        const loaded = this.#loadOne(plugin);
        this.#loaded.set(plugin.slug, loaded);
        successfullyLoaded.add(plugin.slug);
      } catch (error) {
        this.#logger.error(`Failed to load main plugin "${plugin.slug}":`, error);
      }
    }
  }

  #loadOne(plugin: RuntimePlugin): LoadedPlugin {
    const entry = plugin.injects.main;
    if (!entry) {
      throw new Error("Plugin has no main entry.");
    }
    if (!isPathInside(plugin.path, entry)) {
      throw new Error("Main entry escapes the plugin directory.");
    }
    let stat: fs.Stats;
    try {
      stat = fs.statSync(entry);
    } catch {
      throw new Error(`Main entry does not exist: ${entry}`);
    }
    if (!stat.isFile()) throw new Error(`Main entry is not a file: ${entry}`);

    const rawModule: unknown = nodeRequire(entry);
    const module = normalizeModule(rawModule);
    fs.mkdirSync(plugin.dataPath, { recursive: true, mode: 0o700 });

    const cleanups: Array<() => void> = [];
    const context = this.#createContext(plugin, cleanups);
    const loaded: LoadedPlugin = { runtime: plugin, module, context, cleanups };

    try {
      const result = module.onLoad?.(context);
      if (typeof result === "function") cleanups.push(result as unknown as () => void);
      if (result && typeof (result as Promise<void>).then === "function") {
        void (result as Promise<void>).catch((error: unknown) => {
          this.#logger.error(`Async onLoad for "${plugin.slug}" failed:`, error);
        });
      }
    } catch (error) {
      this.#cleanupPlugin(loaded, "load-error");
      throw error;
    }
    this.#logger.info(`Loaded plugin ${plugin.slug}@${plugin.version}`);
    return loaded;
  }

  #createContext(plugin: RuntimePlugin, cleanups: Array<() => void>): MainPluginContext {
    const slug = plugin.slug;
    const pluginPaths: PluginPaths = {
      root: this.#runtime.dataRoot,
      plugin: plugin.path,
      data: plugin.dataPath,
      loader: this.#runtime.loaderRoot,
      app: this.#runtime.appDir,
      qq: path.resolve(this.#runtime.appDir, "..", ".."),
    };
    const log = createLogger(slug);
    const config = createConfigStore(plugin.dataPath);
    const unregisterHandlers = new Map<string, () => void>();
    const contextHooks = {
      on: (event: string, listener: (...args: any[]) => void) =>
        this.#hooks.on(slug, event, listener),
      once: (event: string, listener: (...args: any[]) => void) =>
        this.#hooks.once(slug, event, listener),
      off: (event: string, listener: (...args: any[]) => void) =>
        this.#hooks.off(slug, event, listener),
      emit: (event: string, ...args: unknown[]) => this.trigger(event, ...args),
    };

    const context: MainPluginContext = {
      apiVersion: API_VERSION,
      manifest: plugin.manifest,
      slug,
      paths: pluginPaths,
      log,
      config,
      electron: {
        app,
        BrowserWindow,
        ipcMain,
        protocol,
        session,
        dialog,
        shell,
        net,
      },
      hooks: contextHooks,
      ipc: {
        handle: (channel, handler) => {
          const unregister = this.#registry.registerInvoke(slug, channel, handler);
          unregisterHandlers.set(channel, unregister);
        },
        removeHandler: (channel) => {
          unregisterHandlers.get(channel)?.();
          unregisterHandlers.delete(channel);
        },
        on: (channel, listener) => {
          const unregister = this.#registry.registerEventListener(slug, channel, listener);
          cleanups.push(unregister);
          return unregister;
        },
        broadcast: (channel, ...args) => {
          this.#registry.broadcast(slug, channel, args);
        },
        sendToWindow: (target, channel, ...args) => {
          this.#registry.sendToWindow(target, slug, channel, args);
        },
        raw: ipcMain,
      },
      windows: {
        all: () => BrowserWindow.getAllWindows(),
        onCreated: (listener) => this.#hooks.on(slug, "onBrowserWindowCreated", listener),
      },
      web: {
        openPage: (options: PageOpenOptions) => this.#pages.open(options, slug),
        closePage: (id: string) => this.#pages.close(id, slug),
        asset: (relative: string) => safePluginAsset(this.#runtime, slug, relative),
      },
      privacy: {
        isLocked: () => this.#locked,
        onViolation: (listener) => this.#hooks.on(slug, "onPrivacyViolation", listener),
      },
      openExternal: async (url: string) => {
        const parsed = new URL(url);
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
          throw new Error("openExternal only accepts http(s) URLs.");
        }
        await shell.openExternal(parsed.toString());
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
      for (const unregister of unregisterHandlers.values()) unregister();
      unregisterHandlers.clear();
      this.#registry.removePlugin(slug);
      this.#pages.closeForPlugin(slug);
    });
    return context;
  }

  trigger(event: string, ...args: unknown[]): void {
    if (this.#locked) return;
    for (const loaded of this.#loaded.values()) {
      const hook = loaded.module[event];
      if (typeof hook === "function") {
        try {
          (hook as (...hookArgs: unknown[]) => unknown).apply(loaded.module, [...args, loaded.context]);
        } catch (error) {
          this.#logger.error(`Plugin "${loaded.runtime.slug}" hook ${event} failed:`, error);
        }
      }
    }
    this.#hooks.emit(event, ...args);
  }

  triggerWindowCreating(options: unknown): void {
    this.trigger("onBrowserWindowCreating", options);
  }

  triggerWindowCreated(window: BrowserWindow): void {
    this.trigger("onBrowserWindowCreated", window);
  }

  triggerLogin(uid: unknown): void {
    this.trigger("onLogin", uid);
  }

  shutdownForPrivacy(event: PrivacyEvent): void {
    if (this.#locked) return;
    try {
      this.#registry.broadcast("pacntqq", "$shutdown", ["privacy-violation"]);
    } catch {
      // Renderer shutdown is best-effort.
    }
    this.#locked = true;
    this.#registry.setLocked(true);
    for (const loaded of this.#loaded.values()) {
      try {
        loaded.module.onPrivacyViolation?.(event, loaded.context);
      } catch (error) {
        this.#logger.error(`Plugin "${loaded.runtime.slug}" privacy hook failed:`, error);
      }
    }
    this.#hooks.emit("onPrivacyViolation", event);
    this.unloadAll("privacy-violation");
  }

  unloadAll(reason: string): void {
    for (const loaded of [...this.#loaded.values()]) {
      this.#cleanupPlugin(loaded, reason);
    }
    this.#loaded.clear();
    this.#hooks.clear();
  }

  #cleanupPlugin(loaded: LoadedPlugin, reason: string): void {
    try {
      loaded.module.onUnload?.(reason, loaded.context);
    } catch (error) {
      this.#logger.error(`Plugin "${loaded.runtime.slug}" onUnload failed:`, error);
    }
    this.#hooks.emit("onUnload", reason);
    const cleanupSnapshot = [...loaded.cleanups].reverse();
    loaded.cleanups.length = 0;
    for (const cleanup of cleanupSnapshot) {
      try {
        cleanup();
      } catch (error) {
        this.#logger.error(`Cleanup for plugin "${loaded.runtime.slug}" failed:`, error);
      }
    }
    this.#hooks.removePlugin(loaded.runtime.slug);
  }

  /** Snapshot used by diagnostics. */
  fingerprint(): Array<{ slug: string; version: string }> {
    return [...this.#loaded.values()].map((loaded) => ({
      slug: loaded.runtime.slug,
      version: loaded.runtime.version,
    }));
  }
}

export type { InstalledPlugin };
