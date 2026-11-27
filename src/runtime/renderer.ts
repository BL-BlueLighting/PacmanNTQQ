import type {
  RendererBootConfig,
  RendererPluginInfo,
} from "../shared/types.js";
import type {
  RendererFrameOptions,
  RendererIpcApi,
  RendererMountHandle,
  RendererPageOptions,
  RendererPluginContext,
  RendererPluginModule,
} from "./api-types.js";
import { API_VERSION, BRIDGE_KEY } from "../shared/constants.js";
import { createLogger } from "./logger.js";

interface Bridge {
  version: string;
  invoke(plugin: string, channel: string, ...args: unknown[]): Promise<unknown>;
  send(plugin: string, channel: string, ...args: unknown[]): void;
  on(channel: string, listener: (source: string, ...args: unknown[]) => void): () => void;
  off(channel: string, listener: (source: string, ...args: unknown[]) => void): void;
}

interface LoadedRendererPlugin {
  info: RendererPluginInfo;
  module: RendererPluginModule;
  context: RendererPluginContext;
  cleanups: Array<() => void>;
}

type VueObserver = (component: unknown) => void;
const vueObservers = new Set<VueObserver>();

let bootPromise: Promise<void> | null = null;
let globalLoaded = false;
let plugins: LoadedRendererPlugin[] = [];
let bridge: Bridge | null = null;

function getBridge(): Bridge | null {
  try {
    return ((window as unknown as Record<string, unknown>)[BRIDGE_KEY] as Bridge) ?? null;
  } catch {
    return null;
  }
}

function whenDomReady(): Promise<void> {
  if (document.readyState !== "loading") return Promise.resolve();
  return new Promise((resolve) => {
    document.addEventListener("DOMContentLoaded", () => resolve(), { once: true });
  });
}

function query<T extends Element>(selector: string, root: ParentNode = document): T | null {
  try {
    return root.querySelector<T>(selector);
  } catch {
    return null;
  }
}

function queryAll<T extends Element>(selector: string, root: ParentNode = document): T[] {
  try {
    return [...root.querySelectorAll<T>(selector)];
  } catch {
    return [];
  }
}

function resolveElement(target: string | Element): Element {
  if (typeof target === "string") {
    const element = query(target);
    if (!element) throw new Error(`UI target not found: ${target}`);
    return element;
  }
  return target;
}

function makeElement(content: string | Node): HTMLElement {
  if (content instanceof HTMLElement) return content;
  if (typeof content === "string") {
    const template = document.createElement("template");
    template.innerHTML = content.trim();
    const children = [...template.content.children];
    if (children.length === 1 && template.content.childNodes.length === 1) {
      return children[0] as HTMLElement;
    }
    const wrapper = document.createElement("span");
    wrapper.appendChild(template.content);
    return wrapper;
  }
  const wrapper = document.createElement("span");
  wrapper.appendChild(content);
  return wrapper;
}

function installVueObserver(): void {
  const scope = globalThis as unknown as { Proxy: ProxyConstructor & { __pacntqqWrapped?: boolean } };
  if (scope.Proxy.__pacntqqWrapped) return;
  try {
    const NativeProxy = scope.Proxy;
    const wrapped = new NativeProxy(NativeProxy, {
      construct(target, args, newTarget) {
        const instance = Reflect.construct(target, args, newTarget);
        try {
          const component = (args[0] as Record<string, unknown> | undefined)?._;
          if (
            component &&
            typeof component === "object" &&
            typeof (component as { uid?: unknown }).uid === "number" &&
            (component as { uid: number }).uid >= 0
          ) {
            for (const observer of [...vueObservers]) {
              try {
                observer(component);
              } catch (error) {
                console.error("[PacmanNTQQ] Vue observer failed", error);
              }
            }
          }
        } catch {
          // Component internals are not a stable API; ignore surprises.
        }
        return instance;
      },
    });
    Object.defineProperty(wrapped, "__pacntqqWrapped", { value: true });
    scope.Proxy = wrapped;
  } catch (error) {
    console.warn("[PacmanNTQQ] Unable to install the experimental Vue observer:", error);
  }
}

function createLocalHooks(): RendererPluginContext["hooks"] {
  const listeners = new Map<string, Set<(...args: any[]) => void>>();
  const on = (event: string, listener: (...args: any[]) => void): (() => void) => {
    const set = listeners.get(event) ?? new Set();
    set.add(listener);
    listeners.set(event, set);
    return () => {
      set.delete(listener);
      if (!set.size) listeners.delete(event);
    };
  };
  return {
    on,
    once: (event, listener) => {
      const remove = on(event, (...args) => {
        remove();
        listener(...args);
      });
      return remove;
    },
    off: (event, listener) => {
      listeners.get(event)?.delete(listener);
    },
    emit: (event, ...args) => {
      for (const listener of [...(listeners.get(event) ?? [])]) {
        try {
          listener(...args);
        } catch (error) {
          console.error(`[PacmanNTQQ] local hook ${event} failed`, error);
        }
      }
    },
  };
}

function createRendererContext(
  info: RendererPluginInfo,
  cleanups: Array<() => void>,
): RendererPluginContext {
  const log = createLogger(`renderer/${info.slug}`);
  const localHooks = createLocalHooks();
  const ipcSubscriptions = new Map<
    string,
    Map<(...args: unknown[]) => void, { wrapped: (source: string, ...args: unknown[]) => void; remove: () => void }>
  >();

  const invokeSystem = async (channel: string, options?: unknown): Promise<unknown> => {
    if (!bridge) throw new Error("PacmanNTQQ IPC bridge is unavailable in this page.");
    return bridge.invoke(info.slug, `$${channel}`, options);
  };

  const ipc: RendererIpcApi = {
    invoke: (channel, ...args) => {
      if (!bridge) return Promise.reject(new Error("PacmanNTQQ IPC bridge is unavailable."));
      if (channel.startsWith("$")) {
        return Promise.reject(new Error("System IPC channels are reserved."));
      }
      return bridge.invoke(info.slug, channel, ...args);
    },
    send: (channel, ...args) => {
      if (!bridge) return;
      if (channel.startsWith("$")) return;
      bridge.send(info.slug, channel, ...args);
    },
    on: (channel, listener) => {
      if (!bridge) return () => undefined;
      const wrapped = (source: string, ...args: unknown[]): void => {
        if (source !== info.slug) return;
        listener(...args);
      };
      const byListener = ipcSubscriptions.get(channel) ?? new Map();
      const removeBridgeListener = bridge.on(channel, wrapped);
      const cleanup = (): void => {
        removeBridgeListener();
        byListener.delete(listener);
        if (!byListener.size) ipcSubscriptions.delete(channel);
        const index = cleanups.indexOf(cleanup);
        if (index >= 0) cleanups.splice(index, 1);
      };
      byListener.set(listener, { wrapped, remove: cleanup });
      ipcSubscriptions.set(channel, byListener);
      cleanups.push(cleanup);
      return cleanup;
    },
    off: (channel, listener) => {
      ipcSubscriptions.get(channel)?.get(listener)?.remove();
    },
  };

  const openPage = async (options: RendererPageOptions): Promise<{ id: string; title: string }> => {
    return (await invokeSystem("page.open", options)) as { id: string; title: string };
  };
  const closePage = async (id: string): Promise<boolean> => {
    return (await invokeSystem("page.close", id)) as boolean;
  };

  const injectCSS = (css: string, options: { id?: string } = {}): (() => void) => {
    const style = document.createElement("style");
    if (options.id) style.id = options.id;
    style.dataset.pacntqqPlugin = info.slug;
    style.textContent = css;
    (document.head ?? document.documentElement).appendChild(style);
    let removed = false;
    const remove = (): void => {
      if (removed) return;
      removed = true;
      style.remove();
      const index = cleanups.indexOf(remove);
      if (index >= 0) cleanups.splice(index, 1);
    };
    cleanups.push(remove);
    return remove;
  };

  const mount = (
    target: string | Element,
    content: string | Node,
    options: { position?: "append" | "prepend" | "before" | "after" | "replace"; className?: string } = {},
  ): RendererMountHandle => {
    const element = makeElement(content);
    if (options.className) element.classList.add(...options.className.split(/\s+/).filter(Boolean));
    const anchor = resolveElement(target);
    const position = options.position ?? "append";
    if (position === "prepend") anchor.prepend(element);
    else if (position === "before") anchor.before(element);
    else if (position === "after") anchor.after(element);
    else if (position === "replace") anchor.replaceWith(element);
    else anchor.appendChild(element);
    let removed = false;
    const remove = (): void => {
      if (removed) return;
      removed = true;
      element.remove();
      const index = cleanups.indexOf(remove);
      if (index >= 0) cleanups.splice(index, 1);
    };
    cleanups.push(remove);
    return { element, remove };
  };

  const waitFor = <T extends Element = HTMLElement>(
    selector: string,
    options: { root?: ParentNode; timeout?: number } = {},
  ): Promise<T> => {
    const root = options.root ?? document;
    const existing = query<T>(selector, root);
    if (existing) return Promise.resolve(existing);
    return new Promise<T>((resolve, reject) => {
      const timeout = options.timeout ?? 15_000;
      const observer = new MutationObserver(() => {
        const element = query<T>(selector, root);
        if (element) {
          cleanup();
          resolve(element);
        }
      });
      const timer = window.setTimeout(() => {
        cleanup();
        reject(new Error(`Timed out waiting for ${selector}`));
      }, timeout);
      const cleanup = (): void => {
        observer.disconnect();
        window.clearTimeout(timer);
        const index = cleanups.indexOf(cleanup);
        if (index >= 0) cleanups.splice(index, 1);
      };
      observer.observe(root instanceof Document ? root.documentElement : root, {
        childList: true,
        subtree: true,
      });
      cleanups.push(cleanup);
    });
  };

  const observe = <T extends Element = HTMLElement>(
    selector: string,
    callback: (element: T) => void,
    options: { root?: ParentNode; immediate?: boolean } = {},
  ): (() => void) => {
    const root = options.root ?? document;
    const seen = new WeakSet<Element>();
    const scan = (node: Node): void => {
      if (!(node instanceof Element)) return;
      if (node.matches(selector) && !seen.has(node)) {
        seen.add(node);
        callback(node as T);
      }
      for (const child of queryAll<T>(selector, node)) {
        if (!seen.has(child)) {
          seen.add(child);
          callback(child);
        }
      }
    };
    if (options.immediate !== false) {
      for (const element of queryAll<T>(selector, root)) {
        seen.add(element);
        callback(element);
      }
    }
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) scan(node);
      }
    });
    observer.observe(root instanceof Document ? root.documentElement : root, {
      childList: true,
      subtree: true,
    });
    const disconnect = (): void => {
      observer.disconnect();
      const index = cleanups.indexOf(disconnect);
      if (index >= 0) cleanups.splice(index, 1);
    };
    cleanups.push(disconnect);
    return disconnect;
  };

  const injectFrame = (target: string | Element, options: RendererFrameOptions): RendererMountHandle => {
    if (!options || (!options.url && options.html === undefined)) {
      throw new Error("injectFrame requires url or html.");
    }
    const frame = document.createElement("iframe");
    frame.dataset.pacntqqPlugin = info.slug;
    if (options.title) frame.title = options.title;
    const sandbox = options.sandbox ?? (options.html !== undefined
      ? "allow-scripts allow-forms"
      : "allow-scripts allow-same-origin allow-forms allow-popups allow-downloads");
    frame.setAttribute("sandbox", sandbox);
    frame.style.border = "0";
    if (options.width !== undefined) frame.style.width = typeof options.width === "number" ? `${options.width}px` : options.width;
    if (options.height !== undefined) frame.style.height = typeof options.height === "number" ? `${options.height}px` : options.height;
    if (options.style) frame.style.cssText += `;${options.style}`;
    if (options.html !== undefined) frame.srcdoc = options.html;
    else frame.src = options.url!;
    return mount(target, frame);
  };

  const asset = (relativePath: string): string => {
    const normalized = relativePath.replace(/^\.\//, "").replace(/^\/+/, "");
    if (normalized.split("/").includes("..")) throw new Error("Web asset path cannot escape the plugin.");
    return `${info.baseUrl}${normalized.split("/").map(encodeURIComponent).join("/")}`;
  };

  const config = {
    get: async (): Promise<Record<string, unknown> | null> => {
      return (await invokeSystem("config.get")) as Record<string, unknown> | null;
    },
    set: async (value: Record<string, unknown>): Promise<boolean> => {
      return (await invokeSystem("config.set", value)) as boolean;
    },
    patch: async (value: Record<string, unknown>): Promise<Record<string, unknown>> => {
      return (await invokeSystem("config.patch", value)) as Record<string, unknown>;
    },
  };

  const context: RendererPluginContext = {
    apiVersion: API_VERSION,
    manifest: info.manifest,
    slug: info.slug,
    log,
    bridgeAvailable: Boolean(bridge),
    config,
    ipc,
    hooks: localHooks,
    ui: {
      get root() {
        return document.body ?? document.documentElement;
      },
      query: <T extends Element = HTMLElement>(selector: string, root?: ParentNode) =>
        query<T>(selector, root),
      queryAll: <T extends Element = HTMLElement>(selector: string, root?: ParentNode) =>
        queryAll<T>(selector, root),
      waitFor,
      observe,
      mount,
      injectCSS,
      injectWebPage: injectFrame,
      openPage,
      closePage,
    },
    web: {
      openPage,
      closePage,
      injectFrame,
      asset,
    },
    vue: {
      observe: (callback) => {
        installVueObserver();
        const observer: VueObserver = callback;
        vueObservers.add(observer);
        const remove = (): void => {
          vueObservers.delete(observer);
          const index = cleanups.indexOf(remove);
          if (index >= 0) cleanups.splice(index, 1);
        };
        cleanups.push(remove);
        return remove;
      },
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
    for (const channelMap of ipcSubscriptions.values()) {
      for (const entry of channelMap.values()) entry.remove();
    }
    ipcSubscriptions.clear();
  });
  return context;
}

function normalizeRendererModule(value: unknown): RendererPluginModule {
  const namespace = value as Record<string, unknown>;
  if (typeof namespace.default === "function") {
    return { onLoad: namespace.default as RendererPluginModule["onLoad"] };
  }
  const candidate = namespace.default && typeof namespace.default === "object"
    ? namespace.default
    : namespace;
  if (!candidate || typeof candidate !== "object") {
    throw new Error("Renderer entry must export functions.");
  }
  return candidate as RendererPluginModule;
}

async function unloadAll(reason: string): Promise<void> {
  for (const plugin of [...plugins].reverse()) {
    try {
      plugin.module.onUnload?.(reason);
    } catch (error) {
      console.error(`[PacmanNTQQ] Renderer onUnload for ${plugin.info.slug} failed`, error);
    }
    const cleanupSnapshot = [...plugin.cleanups].reverse();
    plugin.cleanups.length = 0;
    for (const cleanup of cleanupSnapshot) {
      try {
        cleanup();
      } catch (error) {
        console.error(`[PacmanNTQQ] Renderer cleanup for ${plugin.info.slug} failed`, error);
      }
    }
  }
  plugins = [];
  vueObservers.clear();
}

async function loadRendererPlugins(config: RendererBootConfig): Promise<void> {
  for (const info of config.plugins) {
    if (!info.entryUrl) continue;
    const cleanups: Array<() => void> = [];
    try {
      const module = normalizeRendererModule(await import(info.entryUrl));
      const context = createRendererContext(info, cleanups);
      const result = module.onLoad?.(context);
      if (typeof result === "function") cleanups.push(result as unknown as () => void);
      if (result && typeof (result as Promise<void>).then === "function") {
        void (result as Promise<void>).catch((error: unknown) => {
          console.error(`[PacmanNTQQ] Renderer onLoad for ${info.slug} failed`, error);
        });
      }
      plugins.push({ info, module, context, cleanups });
      console.info(`[PacmanNTQQ] Loaded renderer plugin ${info.slug}@${info.version}`);
    } catch (error) {
      console.error(`[PacmanNTQQ] Failed to load renderer plugin ${info.slug}`, error);
      for (const cleanup of cleanups.reverse()) {
        try {
          cleanup();
        } catch {
          // Isolate plugin cleanup errors.
        }
      }
    }
  }
}

async function start(config: RendererBootConfig): Promise<void> {
  if (globalLoaded) return;
  globalLoaded = true;
  bridge = getBridge();
  if (!bridge) {
    console.warn("[PacmanNTQQ] IPC bridge not found; renderer plugins load without IPC.");
  } else {
    bridge.on("$shutdown", (source, reason) => {
      if (source !== "pacntqq") return;
      void unloadAll(typeof reason === "string" ? reason : "privacy-violation");
    });
  }
  try {
    await whenDomReady();
    await loadRendererPlugins(config);
  } catch (error) {
    console.error("[PacmanNTQQ] Renderer initialization failed", error);
  }
}

/**
 * Called from the injected main-world bootstrap in preload.cjs or from the
 * main process fallback. Safe to call more than once.
 */
export function boot(config: RendererBootConfig): Promise<void> {
  if (bootPromise) return bootPromise;
  bootPromise = start(config);
  return bootPromise;
}
