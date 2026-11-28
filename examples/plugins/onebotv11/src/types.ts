/** Minimal local types for the PacmanNTQQ main/renderer runtime. */

export interface Logger {
  debug(...args: unknown[]): void;
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

export interface MainContext {
  apiVersion: string;
  manifest: Record<string, unknown>;
  slug: string;
  paths: {
    root: string;
    plugin: string;
    data: string;
    loader: string;
    app: string;
    qq: string;
  };
  log: Logger;
  config: {
    path: string;
    get<T = Record<string, unknown>>(): T;
    set(value: Record<string, unknown>): void;
    patch(value: Record<string, unknown>): Record<string, unknown>;
  };
  electron: {
    app: any;
    BrowserWindow: any;
    ipcMain: any;
    session: any;
    shell: any;
  };
  ipc: {
    handle(channel: string, handler: (event: any, ...args: any[]) => unknown): void;
    removeHandler(channel: string): void;
    on(channel: string, listener: (event: any, ...args: any[]) => void): () => void;
    broadcast(channel: string, ...args: unknown[]): void;
  };
  hooks: {
    on(event: string, listener: (...args: any[]) => void): () => void;
  };
  onCleanup(callback: () => void): () => void;
}

export interface RendererContext {
  apiVersion: string;
  manifest: Record<string, unknown>;
  slug: string;
  log: Logger;
  bridgeAvailable: boolean;
  ipc: {
    invoke(channel: string, ...args: unknown[]): Promise<unknown>;
    on(channel: string, listener: (...args: unknown[]) => void): () => void;
  };
  ui: {
    root: HTMLElement;
    observe(selector: string, callback: (element: HTMLElement) => void, options?: { immediate?: boolean }): () => void;
    injectCSS(css: string, options?: { id?: string }): () => void;
    waitFor(selector: string, options?: { timeout?: number }): Promise<HTMLElement>;
  };
  onCleanup(callback: () => void): () => void;
}
