import { JSDOM } from "jsdom";
import { afterAll, describe, expect, it } from "vitest";
import type { RendererContext } from "../../examples/plugins/onebotv11/src/types.js";

const dom = new JSDOM(`<!doctype html><html><head></head><body>
  <div class="setting-tab">
    <div class="nav-bar">
      <div class="nav-item nav-item-active"><div class="q-icon"></div><div class="name">General</div></div>
    </div>
  </div>
  <div class="setting-main">
    <div class="setting-title"><span></span><span>设置</span></div>
    <div class="setting-main__content">
      <div class="q-scroll-view">general settings</div>
    </div>
  </div>
</body></html>`, { url: "https://qq.test/" });

const win = dom.window;
const originalGlobals: Record<string, unknown> = {};
for (const key of [
  "window", "document", "HTMLElement", "Element", "Node", "Document", "MutationObserver", "getComputedStyle",
]) {
  originalGlobals[key] = (globalThis as Record<string, unknown>)[key];
  (globalThis as Record<string, unknown>)[key] = key === "window"
    ? win
    : (win as unknown as Record<string, unknown>)[key];
}

const sampleStatus = {
  pacman: {
    running: true,
    apiVersion: "1.0",
    loaderVersion: "0.1.0-test",
    qqVersion: "9.9.9",
    dataRoot: "/tmp/pacmanntqq",
    plugin: { slug: "onebotv11", version: "1.0.0", description: "" },
    versions: { electron: "44.0.0", chrome: "140", node: "22" },
  },
  qq: {
    phase: "ready",
    message: "OneBot 已就绪",
    self: { uin: "10001", uid: "u_x", nick: "Bot" },
    adapterReady: true,
  },
  onebot: {
    online: true,
    self: { user_id: 10001, nickname: "Bot" },
    uptime: 12,
    actions: 17,
    transports: [{
      name: "http-server", kind: "http", enabled: true, active: true,
      detail: "127.0.0.1:3000", lastError: null,
    }],
    lastEventType: "message/group",
  },
  configPath: "/tmp/pacmanntqq/plugin-data/onebotv11/config.json",
  lastError: null,
};

const savedConfigs: any[] = [];
const cleanups: Array<() => void> = [];

const context: RendererContext = {
  apiVersion: "1.0",
  manifest: { slug: "onebotv11", version: "1.0.0" },
  slug: "onebotv11",
  log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
  bridgeAvailable: true,
  ipc: {
    async invoke(channel: string, ...args: unknown[]) {
      if (channel === "status") return sampleStatus;
      if (channel === "config.get") {
        return {
          accessToken: "old-key",
          http: { enabled: true, host: "127.0.0.1", port: 3000 },
          ws: { enabled: true, host: "127.0.0.1", port: 3001 },
          reverseWs: { enabled: false, url: "ws://127.0.0.1:8080/onebot/v11/ws", reconnectInterval: 5000 },
          reverseHttp: { enabled: false, url: "http://127.0.0.1:8080/onebot/v11", secret: "" },
          heartbeatInterval: 30000,
          reportSelfMessage: false,
          messageFormat: "array",
          debug: false,
        };
      }
      if (channel === "config.apply") {
        savedConfigs.push(args[0]);
        return { ok: true };
      }
      throw new Error(`unexpected channel ${channel}`);
    },
    on: () => () => {},
  },
  ui: {
    root: win.document.body,
    observe(_selector, callback, options) {
      const element = win.document.querySelector(_selector) as HTMLElement | null;
      if (options?.immediate && element) callback(element);
      return () => {};
    },
    injectCSS: () => () => {},
    waitFor: async (selector) => win.document.querySelector(selector) as HTMLElement,
  },
  onCleanup(callback) {
    cleanups.push(callback);
    return () => {};
  },
};

afterAll(() => {
  for (const cleanup of cleanups.reverse()) {
    try { cleanup(); } catch { /* ignore */ }
  }
  for (const [key, value] of Object.entries(originalGlobals)) {
    if (value === undefined) delete (globalThis as Record<string, unknown>)[key];
    else (globalThis as Record<string, unknown>)[key] = value;
  }
  dom.window.close();
});

describe("OneBot settings navtab", () => {
  it("announces PacmanNTQQ, shows status and saves the auth key", async () => {
    if (win.document.readyState === "loading") {
      await new Promise<void>((resolve) => win.document.addEventListener("DOMContentLoaded", () => resolve(), { once: true }));
    }
    const { onLoad } = await import("../../examples/plugins/onebotv11/src/renderer.js");
    onLoad(context);
    await new Promise((resolve) => setTimeout(resolve, 100));

    const nav = win.document.querySelector(".pnt-nav");
    expect(nav).toBeTruthy();
    expect(nav?.querySelector(".name")?.textContent).toBe("PacmanNTQQ");
    const page = win.document.querySelector<HTMLElement>(".pnt-page");
    expect(page).toBeTruthy();
    expect(page?.textContent).toContain("PacmanNTQQ 正在运行");
    expect(page?.textContent).toContain("OneBot v11");
    expect(page?.querySelector("[data-field=bot-uin]")?.textContent).toBe("10001");
    expect(page?.querySelector("[data-field=loader]")?.textContent).toBe("0.1.0-test");

    const navItem = nav?.querySelector<HTMLElement>(".nav-item");
    navItem?.click();
    expect(page?.style.display).toBe("block");
    const base = win.document.querySelector<HTMLElement>(".setting-main__content > .q-scroll-view:not(.pnt-page)");
    expect(base?.style.display).toBe("none");

    const token = page?.querySelector<HTMLInputElement>("[data-role=token]");
    expect(token?.value).toBe("old-key");
    if (token) token.value = "new-key";
    const save = page?.querySelector<HTMLButtonElement>("[data-action=save]");
    save?.click();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(savedConfigs.length).toBeGreaterThan(0);
    expect(savedConfigs.at(-1)?.accessToken).toBe("new-key");
    expect(savedConfigs.at(-1)?.http?.port).toBe(3000);
    expect(savedConfigs.at(-1)?.emitRawEvents).toBe(false);
  });
});
