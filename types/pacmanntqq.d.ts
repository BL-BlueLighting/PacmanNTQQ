/// <reference lib="dom" />
/**
 * Public plugin API types for PacmanNTQQ 1.x.
 *
 * These are type-only declarations. Add `pacmanntqq` as a dev dependency (or
 * copy this file) to get completion in your plugin. The API is stable at the
 * type level, but plugins always execute with the user's full privileges.
 */

/** Format of an entry in a repository-root plugins.json file. */
export interface PluginIndexEntry {
  Name: string;
  Version: string;
  Description: string;
  Author: string;
  /** Git URL, or a local path for development/bundled demo indexes. */
  RepoLink: string;
  /** Optional git branch/tag/commit override. */
  Ref?: string;
  /** Optional subdirectory containing manifest.json. */
  Path?: string;
  Homepage?: string;
  License?: string;
}

export type PluginIndex = Record<string, PluginIndexEntry>;

/** `manifest.json` shipped at a plugin repository root. */
export interface PluginManifest {
  /** Must be 1.x. Defaults to "1.0" when omitted. */
  apiVersion?: string;
  slug: string;
  name: string;
  version: string;
  description?: string;
  author?: string | { name?: string; email?: string; url?: string };
  /** Defaults to ["linux"]. Only Linux is supported. */
  platform?: string[];
  dependencies?: string[];
  optionalDependencies?: string[];
  injects: {
    /** CommonJS entry loaded in QQ's Electron main process. */
    main?: string;
    /** CommonJS entry loaded in QQ's preload context. */
    preload?: string;
    /** ESM entry loaded in QQ's renderer main world. */
    renderer?: string;
  };
  /** Relative directory exposed through the pacntqq:// protocol. */
  web?: { root?: string };
  /** Informational only; PacmanNTQQ does not sandbox plugins. */
  permissions?: string[];
  [key: string]: unknown;
}

export interface Logger {
  debug(...args: unknown[]): void;
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

/** Simple JSON store backed by `<dataDir>/config.json`. */
export interface JsonConfigStore<T = Record<string, unknown>> {
  readonly path: string;
  get(): T;
  set(value: T): void;
  patch(value: Partial<T>): T;
}

export interface PluginPaths {
  /** PacmanNTQQ data root. */
  root: string;
  /** Installed plugin directory (the manifest directory). */
  plugin: string;
  /** Per-plugin writable data directory. */
  data: string;
  /** Loader runtime directory. */
  loader: string;
  /** Hosted QQ resources/app directory. */
  app: string;
  /** Hosted QQ installation root. */
  qq: string;
}

export interface PageOpenOptions {
  id?: string;
  title?: string;
  width?: number;
  height?: number;
  resizable?: boolean;
  url?: string;
  html?: string;
  /** Relative path inside the plugin directory. */
  path?: string;
  /** Main-process API only. */
  parent?: unknown;
  modal?: boolean;
  show?: boolean;
  devTools?: boolean;
}

export interface PageHandle {
  id: string;
  title: string;
  /** Electron BrowserWindow. */
  window: any;
}

/* ------------------------------------------------------------------------- */
/* Main process plugins                                                       */
/* ------------------------------------------------------------------------- */

export interface MainPluginHooks {
  on(event: string, listener: (...args: any[]) => void): () => void;
  once(event: string, listener: (...args: any[]) => void): () => void;
  off(event: string, listener: (...args: any[]) => void): void;
  emit(event: string, ...args: unknown[]): void;
}

export interface MainPluginContext {
  readonly apiVersion: string;
  readonly manifest: PluginManifest;
  readonly slug: string;
  readonly paths: PluginPaths;
  readonly log: Logger;
  readonly config: JsonConfigStore;
  /**
   * Electron primitives. The main process is fully trusted: you can also use
   * Node's require() and any Electron API directly from the plugin module.
   */
  readonly electron: {
    app: any;
    BrowserWindow: any;
    ipcMain: any;
    protocol: any;
    session: any;
    dialog: any;
    shell: any;
    net: any;
  };
  readonly hooks: MainPluginHooks;
  readonly ipc: {
    handle(channel: string, handler: (event: any, ...args: any[]) => unknown): void;
    removeHandler(channel: string): void;
    on(channel: string, listener: (event: any, ...args: any[]) => void): () => void;
    broadcast(channel: string, ...args: unknown[]): void;
    sendToWindow(target: any, channel: string, ...args: unknown[]): void;
    /** Raw Electron ipcMain. */
    readonly raw: any;
  };
  readonly windows: {
    all(): any[];
    onCreated(listener: (window: any) => void): () => void;
  };
  readonly web: {
    /** Open an isolated, sandboxed BrowserWindow showing HTML/URL/plugin asset. */
    openPage(options: PageOpenOptions): Promise<PageHandle>;
    closePage(id: string): boolean;
    /** Return a pacntqq:// URL for a file inside the plugin directory. */
    asset(relativePath: string): string;
  };
  readonly privacy: {
    isLocked(): boolean;
    onViolation(listener: (event: unknown) => void): () => void;
  };
  openExternal(url: string): Promise<void>;
  onCleanup(callback: () => void): () => void;
}

/**
 * Module-level lifecycle hooks. Register additional work with ctx.hooks.
 *
 * Main hooks triggered by the loader:
 * - onBrowserWindowCreating(options)
 * - onBrowserWindowCreated(window)
 * - onLogin(uid)
 * - onAppReady(app)
 * - onBeforeQuit()
 * - onPrivacyViolation(event)
 * - onUnload(reason)
 */
export interface MainPluginModule {
  onLoad?(context: MainPluginContext): void | Promise<void>;
  /** Lifecycle module hooks receive the plugin context as their final argument. */
  onUnload?(reason: string, context: MainPluginContext): void;
  onPrivacyViolation?(event: unknown, context: MainPluginContext): void;
  onBrowserWindowCreating?(options: any, context: MainPluginContext): void;
  onBrowserWindowCreated?(window: any, context: MainPluginContext): void;
  onLogin?(uid: unknown, context: MainPluginContext): void;
  onAppReady?(app: any, context: MainPluginContext): void;
  onBeforeQuit?(context: MainPluginContext): void;
  [hook: string]: unknown;
}

/* ------------------------------------------------------------------------- */
/* Preload plugins                                                            */
/* ------------------------------------------------------------------------- */

export interface PreloadPluginContext {
  readonly apiVersion: string;
  readonly manifest: PluginManifest;
  readonly slug: string;
  readonly paths: Pick<PluginPaths, "root" | "plugin" | "data" | "loader" | "app">;
  readonly log: Logger;
  readonly config: JsonConfigStore;
  readonly electron: {
    ipcRenderer: any;
    contextBridge: any;
    webFrame: any;
  };
  readonly ipc: {
    send(channel: string, ...args: unknown[]): void;
    invoke(channel: string, ...args: unknown[]): Promise<unknown>;
    on(channel: string, listener: (event: unknown, ...args: unknown[]) => void): () => void;
  };
  /** contextBridge.exposeInMainWorld(key, api) with error isolation. */
  expose(key: string, api: unknown): void;
  onCleanup(callback: () => void): () => void;
}

export interface PreloadPluginModule {
  onLoad?(context: PreloadPluginContext): void | Promise<void>;
  onUnload?(reason: string): void;
  [hook: string]: unknown;
}

/* ------------------------------------------------------------------------- */
/* Renderer plugins                                                           */
/* ------------------------------------------------------------------------- */

export interface RendererMountHandle {
  element: HTMLElement;
  remove(): void;
}

export interface RendererFrameOptions {
  url?: string;
  html?: string;
  /** Defaults to a restrictive allowlist. */
  sandbox?: string;
  width?: string | number;
  height?: string | number;
  style?: string;
  title?: string;
}

export interface RendererPageOptions {
  id?: string;
  title?: string;
  width?: number;
  height?: number;
  resizable?: boolean;
  url?: string;
  html?: string;
  path?: string;
  devTools?: boolean;
}

export interface RendererPluginContext {
  readonly apiVersion: string;
  readonly manifest: PluginManifest;
  readonly slug: string;
  readonly log: Logger;
  readonly bridgeAvailable: boolean;
  readonly config: {
    get(): Promise<Record<string, unknown> | null>;
    set(value: Record<string, unknown>): Promise<boolean>;
    patch(value: Record<string, unknown>): Promise<Record<string, unknown>>;
  };
  readonly ipc: {
    invoke(channel: string, ...args: unknown[]): Promise<unknown>;
    send(channel: string, ...args: unknown[]): void;
    on(channel: string, listener: (...args: unknown[]) => void): () => void;
    off(channel: string, listener: (...args: unknown[]) => void): void;
  };
  readonly hooks: {
    on(event: string, listener: (...args: any[]) => void): () => void;
    once(event: string, listener: (...args: any[]) => void): () => void;
    off(event: string, listener: (...args: any[]) => void): void;
    emit(event: string, ...args: unknown[]): void;
  };
  readonly ui: {
    /** document.body (or documentElement before body exists). */
    readonly root: HTMLElement;
    query<T extends Element = HTMLElement>(selector: string, root?: ParentNode): T | null;
    queryAll<T extends Element = HTMLElement>(selector: string, root?: ParentNode): T[];
    waitFor<T extends Element = HTMLElement>(
      selector: string,
      options?: { root?: ParentNode; timeout?: number },
    ): Promise<T>;
    observe<T extends Element = HTMLElement>(
      selector: string,
      callback: (element: T) => void,
      options?: { root?: ParentNode; immediate?: boolean },
    ): () => void;
    mount(
      target: string | Element,
      content: string | Node,
      options?: {
        position?: "append" | "prepend" | "before" | "after" | "replace";
        className?: string;
      },
    ): RendererMountHandle;
    injectCSS(css: string, options?: { id?: string }): () => void;
    /** Inject an iframe anywhere in QQ. */
    injectWebPage(target: string | Element, options: RendererFrameOptions): RendererMountHandle;
    /** Open an isolated, sandboxed Electron window showing a page. */
    openPage(options: RendererPageOptions): Promise<{ id: string; title: string }>;
    closePage(id: string): Promise<boolean>;
  };
  readonly web: {
    openPage(options: RendererPageOptions): Promise<{ id: string; title: string }>;
    closePage(id: string): Promise<boolean>;
    injectFrame(target: string | Element, options: RendererFrameOptions): RendererMountHandle;
    asset(relativePath: string): string;
  };
  readonly vue: {
    /** Experimental global Proxy observer for Vue 3 component internals. */
    observe(callback: (component: unknown) => void): () => void;
  };
  onCleanup(callback: () => void): () => void;
}

export interface RendererPluginModule {
  onLoad?(context: RendererPluginContext): void | Promise<void>;
  onUnload?(reason: string): void;
  [hook: string]: unknown;
}

/**
 * The bridge exposed in the renderer main world as `window.__pacntqq`.
 * Prefer the per-plugin context methods; this is useful for framework code.
 */
export interface PacmanBridge {
  version: string;
  invoke(plugin: string, channel: string, ...args: unknown[]): Promise<unknown>;
  send(plugin: string, channel: string, ...args: unknown[]): void;
  on(channel: string, listener: (source: string, ...args: unknown[]) => void): () => void;
  off(channel: string, listener: (source: string, ...args: unknown[]) => void): void;
}

declare global {
  interface Window {
    __pacntqq?: PacmanBridge;
    /** Set by the loader's renderer bootstrap. */
    __PACNTQQ_RENDERER_BOOT__?: unknown;
  }
}
