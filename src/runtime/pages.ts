import crypto from "node:crypto";
import { BrowserWindow, session, shell, type BrowserWindowOptions } from "electron";
import type { RuntimeConfig } from "../shared/types.js";
import type { PageHandle, PageOpenOptions } from "./api-types.js";
import { createLogger } from "./logger.js";
import { installProtocolForSession, pluginAssetUrl } from "./protocol.js";

const PAGE_PARTITION = "pacntqq-plugin-pages";
const MAX_HTML_BYTES = 10 * 1024 * 1024;

interface TrackedPage {
  id: string;
  owner: string;
  window: BrowserWindow;
  title: string;
}

function clampDimension(value: unknown, fallback: number, min: number, max: number): number {
  const number = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.min(max, Math.max(min, number));
}

function makeDataUrl(html: string): string {
  return `data:text/html;charset=utf-8;base64,${Buffer.from(html, "utf8").toString("base64")}`;
}

export class PageManager {
  readonly #runtime: RuntimeConfig;
  readonly #pages = new Map<string, TrackedPage>();
  readonly #logger = createLogger("pages");

  constructor(runtime: RuntimeConfig) {
    this.#runtime = runtime;
  }

  async open(
    options: PageOpenOptions,
    owner: string,
    parentOverride?: BrowserWindow | null,
  ): Promise<PageHandle> {
    if (!options || typeof options !== "object") {
      throw new Error("Page options must be an object.");
    }
    const title = typeof options.title === "string" && options.title.trim()
      ? options.title.trim().slice(0, 200)
      : "PacmanNTQQ Plugin Page";
    const width = clampDimension(options.width, 960, 320, 7680);
    const height = clampDimension(options.height, 720, 240, 4320);

    let loadTarget: string;
    if (options.path) {
      if (typeof options.path !== "string") throw new Error("Page path must be a string.");
      const normalized = options.path.replace(/\\/g, "/");
      if (normalized.split("/").includes("..") || normalized.startsWith("/")) {
        throw new Error("Page path must stay inside the plugin directory.");
      }
      loadTarget = pluginAssetUrl(this.#runtime, owner, normalized);
    } else if (options.html !== undefined) {
      if (typeof options.html !== "string") throw new Error("Page html must be a string.");
      if (Buffer.byteLength(options.html, "utf8") > MAX_HTML_BYTES) {
        throw new Error("Page HTML is too large.");
      }
      loadTarget = makeDataUrl(options.html);
    } else if (options.url) {
      let url: URL;
      try {
        url = new URL(options.url);
      } catch {
        throw new Error("Page URL is invalid.");
      }
      if (!["https:", "http:", "pacntqq:", "data:", "about:"].includes(url.protocol)) {
        throw new Error(`Page URL protocol is not allowed: ${url.protocol}`);
      }
      if (url.protocol === "about:" && url.href !== "about:blank") {
        throw new Error("Only about:blank is allowed for about: URLs.");
      }
      loadTarget = url.toString();
    } else {
      throw new Error("Page options must include one of url, html or path.");
    }

    const pageSession = session.fromPartition(PAGE_PARTITION, { cache: false });
    installProtocolForSession(pageSession, this.#runtime);

    const windowOptions: BrowserWindowOptions = {
      width,
      height,
      title,
      show: options.show !== false,
      resizable: options.resizable !== false,
      modal: Boolean(options.modal),
      webPreferences: {
        partition: PAGE_PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        webviewTag: false,
        devTools: options.devTools === true,
      },
    };
    const candidateParent = options.parent ?? parentOverride ?? undefined;
    const parent = candidateParent &&
      typeof (candidateParent as { isDestroyed?: unknown }).isDestroyed === "function"
      ? candidateParent
      : undefined;
    if (parent && !parent.isDestroyed()) {
      windowOptions.parent = parent;
      if (options.modal) windowOptions.modal = true;
    }

    const window = new BrowserWindow(windowOptions);
    const id = typeof options.id === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(options.id)
      ? options.id
      : crypto.randomUUID();
    if (this.#pages.has(id)) {
      window.destroy();
      throw new Error(`A plugin page with id "${id}" already exists.`);
    }
    const tracked: TrackedPage = { id, owner, window, title };
    this.#pages.set(id, tracked);
    window.setTitle(title);

    window.webContents.setWindowOpenHandler?.(({ url }) => {
      try {
        const parsed = new URL(url);
        if (parsed.protocol === "https:" || parsed.protocol === "http:") {
          void shell.openExternal(url);
        }
      } catch {
        // Ignore malformed popups.
      }
      return { action: "deny" };
    });

    window.on("closed", () => {
      this.#pages.delete(id);
    });

    try {
      await window.loadURL(loadTarget);
    } catch (error) {
      this.#logger.error(`Page "${id}" failed to load:`, error);
      if (!window.isDestroyed()) window.destroy();
      this.#pages.delete(id);
      throw error;
    }

    return { id, window, title };
  }

  close(id: string, owner?: string): boolean {
    const page = this.#pages.get(id);
    if (!page) return false;
    if (owner && page.owner !== owner) return false;
    if (!page.window.isDestroyed()) page.window.destroy();
    this.#pages.delete(id);
    return true;
  }

  closeForPlugin(owner: string): void {
    for (const page of [...this.#pages.values()]) {
      if (page.owner === owner) this.close(page.id, owner);
    }
  }

  serialize(handle: PageHandle): { id: string; title: string } {
    return { id: handle.id, title: handle.title };
  }
}
