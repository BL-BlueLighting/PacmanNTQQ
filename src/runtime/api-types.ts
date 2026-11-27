import type {
  BrowserWindow,
  IpcMain,
  IpcMainEvent,
  IpcMainInvokeEvent,
  WebContents,
  app,
  dialog,
  ipcMain,
  net,
  protocol,
  session,
  shell,
} from "electron";
import type {
  JsonConfigStore,
  Logger,
  PluginManifest,
  RendererBootConfig,
  RendererPluginInfo,
} from "../shared/types.js";

export type { RendererBootConfig, RendererPluginInfo };

export interface PluginPaths {
  root: string;
  plugin: string;
  data: string;
  loader: string;
  app: string;
  qq: string;
}

export interface MainPluginHooks {
  on(event: string, listener: (...args: any[]) => void): () => void;
  once(event: string, listener: (...args: any[]) => void): () => void;
  off(event: string, listener: (...args: any[]) => void): void;
  emit(event: string, ...args: unknown[]): void;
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
  parent?: BrowserWindow;
  modal?: boolean;
  show?: boolean;
  devTools?: boolean;
}

export interface PageHandle {
  id: string;
  window: BrowserWindow;
  title: string;
}

export interface MainWebApi {
  openPage(options: PageOpenOptions): Promise<PageHandle>;
  closePage(id: string): boolean;
  asset(relativePath: string): string;
}

export interface MainPluginIpc {
  handle(channel: string, handler: (event: IpcMainInvokeEvent, ...args: any[]) => unknown): void;
  removeHandler(channel: string): void;
  on(channel: string, listener: (event: IpcMainEvent, ...args: any[]) => void): () => void;
  broadcast(channel: string, ...args: unknown[]): void;
  sendToWindow(target: BrowserWindow | WebContents, channel: string, ...args: unknown[]): void;
  readonly raw: IpcMain;
}

export interface MainPluginContext {
  readonly apiVersion: string;
  readonly manifest: PluginManifest;
  readonly slug: string;
  readonly paths: PluginPaths;
  readonly log: Logger;
  readonly config: JsonConfigStore;
  readonly electron: {
    app: typeof app;
    BrowserWindow: typeof BrowserWindow;
    ipcMain: typeof ipcMain;
    protocol: typeof protocol;
    session: typeof session;
    dialog: typeof dialog;
    shell: typeof shell;
    net: typeof net;
  };
  readonly hooks: MainPluginHooks;
  readonly ipc: MainPluginIpc;
  readonly windows: {
    all(): BrowserWindow[];
    onCreated(listener: (window: BrowserWindow) => void): () => void;
  };
  readonly web: MainWebApi;
  readonly privacy: {
    isLocked(): boolean;
    onViolation(listener: (event: unknown) => void): () => void;
  };
  openExternal(url: string): Promise<void>;
  onCleanup(callback: () => void): () => void;
}

export interface MainPluginModule {
  onLoad?(context: MainPluginContext): void | Promise<void>;
  /** Lifecycle module hooks receive the plugin context as their final argument. */
  onUnload?(reason: string, context: MainPluginContext): void;
  onPrivacyViolation?(event: unknown, context: MainPluginContext): void;
  onBrowserWindowCreating?(options: unknown, context: MainPluginContext): void;
  onBrowserWindowCreated?(window: unknown, context: MainPluginContext): void;
  onLogin?(uid: unknown, context: MainPluginContext): void;
  onAppReady?(app: unknown, context: MainPluginContext): void;
  onBeforeQuit?(context: MainPluginContext): void;
  [hook: string]: unknown;
}

export interface RendererIpcApi {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  send(channel: string, ...args: unknown[]): void;
  on(channel: string, listener: (...args: unknown[]) => void): () => void;
  off(channel: string, listener: (...args: unknown[]) => void): void;
}

export interface RendererMountHandle {
  element: HTMLElement;
  remove(): void;
}

export interface RendererFrameOptions {
  url?: string;
  html?: string;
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
  readonly ipc: RendererIpcApi;
  readonly hooks: {
    on(event: string, listener: (...args: any[]) => void): () => void;
    once(event: string, listener: (...args: any[]) => void): () => void;
    off(event: string, listener: (...args: any[]) => void): void;
    emit(event: string, ...args: unknown[]): void;
  };
  readonly ui: {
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
      options?: { position?: "append" | "prepend" | "before" | "after" | "replace"; className?: string },
    ): RendererMountHandle;
    injectCSS(css: string, options?: { id?: string }): () => void;
    injectWebPage(target: string | Element, options: RendererFrameOptions): RendererMountHandle;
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
    /** Experimental: installs a global Proxy observer used by Vue 3 internals. */
    observe(callback: (component: unknown) => void): () => void;
  };
  onCleanup(callback: () => void): () => void;
}

export interface RendererPluginModule {
  onLoad?(context: RendererPluginContext): void | Promise<void>;
  onUnload?(reason: string): void;
  [hook: string]: unknown;
}

export interface PreloadPluginContext {
  readonly apiVersion: string;
  readonly manifest: PluginManifest;
  readonly slug: string;
  readonly paths: Pick<PluginPaths, "root" | "plugin" | "data" | "loader" | "app">;
  readonly log: Logger;
  readonly config: JsonConfigStore;
  readonly electron: {
    ipcRenderer: typeof import("electron").ipcRenderer;
    contextBridge: typeof import("electron").contextBridge;
    webFrame: typeof import("electron").webFrame;
  };
  readonly ipc: {
    send(channel: string, ...args: unknown[]): void;
    invoke(channel: string, ...args: unknown[]): Promise<unknown>;
    on(channel: string, listener: (event: unknown, ...args: unknown[]) => void): () => void;
  };
  expose(key: string, api: unknown): void;
  onCleanup(callback: () => void): () => void;
}

export interface PreloadPluginModule {
  onLoad?(context: PreloadPluginContext): void | Promise<void>;
  onUnload?(reason: string): void;
  [hook: string]: unknown;
}
