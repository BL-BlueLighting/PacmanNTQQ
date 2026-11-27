import fs from "node:fs";
import path from "node:path";
import {
  BrowserWindow,
  ipcMain,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  type WebContents,
} from "electron";
import type { RuntimeConfig } from "../shared/types.js";
import { IPC_CHANNEL, IPC_EVENT } from "../shared/constants.js";
import { createLogger } from "./logger.js";
import type { PageManager } from "./pages.js";

const SEND_CHANNEL = `${IPC_CHANNEL}:send`;
const MAX_CONFIG_BYTES = 1024 * 1024;
const CHANNEL_PATTERN = /^[A-Za-z0-9@._:$-]{1,160}$/;

type InvokeHandler = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown;
type EventHandler = (event: IpcMainEvent, ...args: unknown[]) => void;

interface BridgeRequest {
  kind: "invoke" | "event";
  plugin: string;
  channel: string;
  args: unknown[];
}

interface EventPayload {
  source: string;
  channel: string;
  args: unknown[];
}

function isValidBridgeRequest(value: unknown): value is BridgeRequest {
  if (!value || typeof value !== "object") return false;
  const request = value as Record<string, unknown>;
  return (
    (request.kind === "invoke" || request.kind === "event") &&
    typeof request.plugin === "string" &&
    typeof request.channel === "string" &&
    CHANNEL_PATTERN.test(request.channel) &&
    Array.isArray(request.args)
  );
}

function validateChannel(channel: string): void {
  if (!CHANNEL_PATTERN.test(channel)) throw new Error(`Invalid IPC channel: ${channel}`);
}

function asPlainObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Config value must be a JSON object.");
  }
  return value as Record<string, unknown>;
}

export class BridgeRegistry {
  readonly #runtime: RuntimeConfig;
  readonly #pages: PageManager;
  readonly #logger = createLogger("ipc");
  readonly #invokeHandlers = new Map<string, Map<string, InvokeHandler>>();
  readonly #eventHandlers = new Map<string, Map<string, Set<EventHandler>>>();
  readonly #pluginBySlug: Map<string, RuntimeConfig["plugins"][number]>;
  #locked = false;

  constructor(runtime: RuntimeConfig, pages: PageManager) {
    this.#runtime = runtime;
    this.#pages = pages;
    this.#pluginBySlug = new Map(runtime.plugins.map((plugin) => [plugin.slug, plugin]));
    this.#installBridge();
  }

  setLocked(locked: boolean): void {
    this.#locked = locked;
  }

  registerInvoke(plugin: string, channel: string, handler: InvokeHandler): () => void {
    validateChannel(channel);
    if (channel.startsWith("$")) throw new Error("System channels are reserved.");
    const handlers = this.#invokeHandlers.get(plugin) ?? new Map<string, InvokeHandler>();
    if (handlers.has(channel)) {
      throw new Error(`Plugin "${plugin}" already registered IPC handler "${channel}".`);
    }
    handlers.set(channel, handler);
    this.#invokeHandlers.set(plugin, handlers);
    return () => {
      const current = this.#invokeHandlers.get(plugin);
      if (current?.get(channel) === handler) current.delete(channel);
    };
  }

  registerEventListener(plugin: string, channel: string, handler: EventHandler): () => void {
    validateChannel(channel);
    const handlers = this.#eventHandlers.get(plugin) ?? new Map<string, Set<EventHandler>>();
    const listeners = handlers.get(channel) ?? new Set<EventHandler>();
    listeners.add(handler);
    handlers.set(channel, listeners);
    this.#eventHandlers.set(plugin, handlers);
    return () => {
      const current = this.#eventHandlers.get(plugin);
      const currentListeners = current?.get(channel);
      currentListeners?.delete(handler);
      if (currentListeners && !currentListeners.size) current?.delete(channel);
    };
  }

  removePlugin(plugin: string): void {
    this.#invokeHandlers.delete(plugin);
    this.#eventHandlers.delete(plugin);
  }

  broadcast(source: string, channel: string, args: unknown[]): void {
    if (this.#locked) return;
    const payload: EventPayload = { source, channel, args };
    for (const window of BrowserWindow.getAllWindows()) {
      if (window.isDestroyed()) continue;
      try {
        window.webContents.send(IPC_EVENT, payload);
      } catch {
        // A window can disappear during iteration.
      }
    }
  }

  sendToWindow(
    target: BrowserWindow | WebContents,
    source: string,
    channel: string,
    args: unknown[],
  ): void {
    if (this.#locked) return;
    const payload: EventPayload = { source, channel, args };
    const contents = "webContents" in target ? target.webContents : target;
    if (!contents.isDestroyed()) contents.send(IPC_EVENT, payload);
  }

  #installBridge(): void {
    ipcMain.handle(IPC_CHANNEL, async (event, request: unknown) => {
      if (!isValidBridgeRequest(request) || request.kind !== "invoke") {
        throw new Error("Invalid PacmanNTQQ bridge request.");
      }
      if (this.#locked) throw new Error("PacmanNTQQ has been disabled for this session.");
      return this.#handleInvoke(event, request);
    });
    ipcMain.on(SEND_CHANNEL, (event, request: unknown) => {
      if (!isValidBridgeRequest(request) || request.kind !== "event") return;
      if (this.#locked) return;
      this.#handleEvent(event, request);
    });
  }

  #requirePlugin(slug: string) {
    const plugin = this.#pluginBySlug.get(slug);
    if (!plugin) throw new Error(`Plugin "${slug}" is not loaded.`);
    return plugin;
  }

  #configFile(slug: string): string {
    const plugin = this.#requirePlugin(slug);
    return path.join(plugin.dataPath, "config.json");
  }

  #readConfig(slug: string): Record<string, unknown> | null {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.#configFile(slug), "utf8")) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Missing or malformed config is treated as empty.
    }
    return null;
  }

  #writeConfig(slug: string, value: Record<string, unknown>): void {
    const data = JSON.stringify(value);
    if (Buffer.byteLength(data, "utf8") > MAX_CONFIG_BYTES) {
      throw new Error("Plugin configuration is too large.");
    }
    const file = this.#configFile(slug);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const temp = `${file}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
    fs.renameSync(temp, file);
  }

  async #handleSystem(
    event: IpcMainInvokeEvent,
    slug: string,
    channel: string,
    args: unknown[],
  ): Promise<unknown> {
    const owner = this.#requirePlugin(slug);
    switch (channel) {
      case "page.open": {
        // Only pass serializable, expected fields from a renderer request.
        const input = asPlainObject(args[0]);
        const options: Record<string, unknown> = {};
        for (const key of [
          "id", "title", "width", "height", "resizable", "url", "html", "path",
          "modal", "show", "devTools",
        ] as const) {
          if (key in input) options[key] = input[key];
        }
        const parent = BrowserWindow.fromWebContents(event.sender);
        const handle = await this.#pages.open(options, owner.slug, parent);
        return this.#pages.serialize(handle);
      }
      case "page.close": {
        const id = args[0];
        if (typeof id !== "string") throw new Error("page.close requires a page id.");
        return this.#pages.close(id, owner.slug);
      }
      case "shell.openExternal": {
        const url = args[0];
        if (typeof url !== "string") throw new Error("shell.openExternal requires a URL.");
        const parsed = new URL(url);
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
          throw new Error("Only http(s) links may be opened externally.");
        }
        await shell.openExternal(parsed.toString());
        return true;
      }
      case "config.get": {
        return this.#readConfig(owner.slug);
      }
      case "config.set": {
        const value = asPlainObject(args[0]);
        this.#writeConfig(owner.slug, value);
        return true;
      }
      case "config.patch": {
        const patch = asPlainObject(args[0]);
        const next = { ...(this.#readConfig(owner.slug) ?? {}), ...patch };
        this.#writeConfig(owner.slug, next);
        return next;
      }
      default:
        throw new Error(`Unknown system channel: ${channel}`);
    }
  }

  async #handleInvoke(event: IpcMainInvokeEvent, request: BridgeRequest): Promise<unknown> {
    if (request.channel.startsWith("$")) {
      this.#requirePlugin(request.plugin);
      return this.#handleSystem(event, request.plugin, request.channel.slice(1), request.args);
    }
    const handler = this.#invokeHandlers.get(request.plugin)?.get(request.channel);
    if (!handler) {
      throw new Error(
        `Plugin "${request.plugin}" has no IPC handler for "${request.channel}".`,
      );
    }
    return handler(event, ...request.args);
  }

  #handleEvent(event: IpcMainEvent, request: BridgeRequest): void {
    const handlers = this.#eventHandlers.get(request.plugin)?.get(request.channel);
    if (!handlers) return;
    for (const handler of [...handlers]) {
      try {
        handler(event, ...request.args);
      } catch (error) {
        this.#logger.error(
          `Event handler for ${request.plugin}:${request.channel} failed:`,
          error,
        );
      }
    }
  }

  runtime(): RuntimeConfig {
    return this.#runtime;
  }
}
