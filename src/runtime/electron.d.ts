/**
 * Minimal Electron declarations used by the loader. Using local declarations
 * keeps the CLI/package build small and avoids downloading the Electron binary
 * as a dev dependency. At runtime these imports are supplied by QQ's Electron.
 */
declare module "electron" {
  import type { EventEmitter } from "node:events";

  export interface WebPreferences {
    preload?: string;
    contextIsolation?: boolean;
    nodeIntegration?: boolean;
    sandbox?: boolean;
    webSecurity?: boolean;
    partition?: string;
    additionalArguments?: string[];
    devTools?: boolean;
    spellcheck?: boolean;
    [key: string]: unknown;
  }

  export interface ProtocolRequest {
    url: string;
    method: string;
    headers: Record<string, string>;
  }

  export interface Protocol {
    handle(scheme: string, handler: (request: ProtocolRequest) => Response | Promise<Response>): void;
    isProtocolRegistered(scheme: string): boolean;
    unhandle?(scheme: string): void;
  }

  export interface Session extends EventEmitter {
    protocol: Protocol;
    setPreloads?(preloads: string[]): void;
    getPreloads?(): string[];
    getPreloadScripts?(): Array<{ id?: string; filePath: string; type?: string }>;
    registerPreloadScript?(script: { id?: string; filePath: string; type?: string }): string;
    unregisterPreloadScript?(id: string): void;
  }

  export interface WebContents extends EventEmitter {
    id: number;
    session: Session;
    send(channel: string, ...args: unknown[]): void;
    executeJavaScript(code: string, userGesture?: boolean): Promise<unknown>;
    getURL(): string;
    loadURL(url: string): Promise<void>;
    on(event: string, listener: (...args: any[]) => void): this;
    once(event: string, listener: (...args: any[]) => void): this;
    off(event: string, listener: (...args: any[]) => void): this;
    isDestroyed(): boolean;
    setWindowOpenHandler?(handler: (details: { url: string }) => { action: "allow" | "deny"; overrideBrowserWindowOptions?: unknown }): void;
    _getPreloadPaths?: () => string[];
  }

  export interface BrowserWindowOptions {
    width?: number;
    height?: number;
    minWidth?: number;
    minHeight?: number;
    title?: string;
    show?: boolean;
    parent?: BrowserWindow;
    modal?: boolean;
    resizable?: boolean;
    autoHideMenuBar?: boolean;
    webPreferences?: WebPreferences;
    [key: string]: unknown;
  }

  export class BrowserWindow extends EventEmitter {
    constructor(options?: BrowserWindowOptions);
    static getAllWindows(): BrowserWindow[];
    static fromWebContents(contents: WebContents): BrowserWindow | null;
    webContents: WebContents;
    loadURL(url: string, options?: Record<string, unknown>): Promise<void>;
    loadFile(filePath: string): Promise<void>;
    show(): void;
    focus(): void;
    close(): void;
    destroy(): void;
    isDestroyed(): boolean;
    setTitle(title: string): void;
  }

  export interface App extends EventEmitter {
    whenReady(): Promise<void>;
    isReady(): boolean;
    quit(): void;
    exit(code?: number): void;
    getPath(name: string): string;
    setPath(name: string, value: string): void;
    commandLine: {
      appendSwitch(name: string, value?: string): void;
      getSwitchValue(name: string): string;
      removeSwitch(name: string): void;
      hasSwitch(name: string): boolean;
    };
    on(event: "ready" | "window-all-closed" | "before-quit" | "quit" | "second-instance", listener: (...args: any[]) => void): this;
    once(event: "ready" | "window-all-closed" | "before-quit" | "quit" | "second-instance", listener: (...args: any[]) => void): this;
    removeListener(event: string, listener: (...args: any[]) => void): this;
    requestSingleInstanceLock?(): boolean;
  }

  export interface IpcMain extends EventEmitter {
    handle(channel: string, handler: (event: IpcMainInvokeEvent, ...args: any[]) => unknown): void;
    handleOnce(channel: string, handler: (event: IpcMainInvokeEvent, ...args: any[]) => unknown): void;
    removeHandler(channel: string): void;
    on(channel: string, listener: (event: IpcMainEvent, ...args: any[]) => void): this;
    once(channel: string, listener: (event: IpcMainEvent, ...args: any[]) => void): this;
    off(channel: string, listener: (event: IpcMainEvent | IpcMainInvokeEvent, ...args: any[]) => void): this;
    removeAllListeners(channel?: string): this;
  }

  export interface IpcMainEvent {
    sender: WebContents;
    senderFrame?: unknown;
    reply(channel: string, ...args: unknown[]): void;
    returnValue?: unknown;
  }

  export interface IpcMainInvokeEvent {
    sender: WebContents;
    senderFrame?: unknown;
  }

  export interface IpcRenderer extends EventEmitter {
    send(channel: string, ...args: unknown[]): void;
    sendSync(channel: string, ...args: unknown[]): unknown;
    invoke(channel: string, ...args: unknown[]): Promise<unknown>;
    on(channel: string, listener: (event: unknown, ...args: unknown[]) => void): this;
    once(channel: string, listener: (event: unknown, ...args: unknown[]) => void): this;
    off(channel: string, listener: (event: unknown, ...args: unknown[]) => void): this;
    removeAllListeners(channel?: string): this;
    postMessage?(channel: string, message: unknown, transfer?: unknown[]): void;
  }

  export interface ContextBridge {
    exposeInMainWorld(apiKey: string, api: unknown): void;
    executeInMainWorld?(options: { func: (...args: any[]) => unknown; args: any[] }): unknown;
    exposeInIsolatedWorld?(worldId: number, apiKey: string, api: unknown): void;
  }

  export interface WebFrame {
    executeJavaScript(code: string, userGesture?: boolean, callback?: (result: unknown) => void): Promise<unknown>;
    insertCSS(css: string): Promise<string>;
  }

  export const app: App;
  export const ipcMain: IpcMain;
  export const ipcRenderer: IpcRenderer;
  export const contextBridge: ContextBridge;
  export const webFrame: WebFrame;
  export const protocol: {
    registerSchemesAsPrivileged(schemes: Array<{
      scheme: string;
      privileges: {
        standard?: boolean;
        secure?: boolean;
        bypassCSP?: boolean;
        allowServiceWorkers?: boolean;
        supportFetchAPI?: boolean;
        corsEnabled?: boolean;
        stream?: boolean;
        codeCache?: boolean;
      };
    }>): void;
    isProtocolRegistered(scheme: string): boolean;
  };
  export const session: {
    defaultSession: Session;
    fromPartition(partition: string, options?: { cache?: boolean }): Session;
    getPreloads?(): string[];
    setPreloads?(preloads: string[]): void;
  };
  export const dialog: {
    showErrorBox(title: string, content: string): void;
    showMessageBoxSync(
      window: BrowserWindow | null,
      options: {
        type?: "none" | "info" | "error" | "question" | "warning";
        title?: string;
        message: string;
        detail?: string;
        buttons?: string[];
        defaultId?: number;
        cancelId?: number;
        noLink?: boolean;
      },
    ): number;
  };
  export const shell: {
    openExternal(url: string): Promise<void>;
    openPath(filePath: string): Promise<string>;
    showItemInFolder(filePath: string): void;
  };
  export const net: {
    fetch(url: string, options?: Record<string, unknown>): Promise<Response>;
  };
  export const crashReporter: {
    start(options: Record<string, unknown>): void;
  };
}
