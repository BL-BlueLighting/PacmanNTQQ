import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { EventEmitter } from "node:events";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { PreloadBootstrapConfig } from "../../src/shared/types.js";
import { examplePluginDir, projectRoot, tempDir } from "../helpers.js";

const requireFromHere = createRequire(import.meta.url);
const preloadBundle = path.join(projectRoot, "dist", "runtime", "preload.cjs");
const base = tempDir("pacntqq-preload-");

afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

describe("preload bridge", () => {
  beforeEach(() => {
    if (!fs.existsSync(preloadBundle)) {
      throw new Error(`preload bundle missing: ${preloadBundle}`);
    }
  });

  it("exposes the bridge and loads preload plugins from bootstrap data", () => {
    const exposed = new Map<string, unknown>();
    const mainWorldCalls: Array<{ args: unknown[] }> = [];
    const bootstrap: PreloadBootstrapConfig = {
      apiVersion: "1.0",
      loaderVersion: "0.1.0-test",
      scheme: "pacntqq",
      paths: {
        root: path.join(base, "root"),
        loader: path.join(base, "loader"),
        app: path.join(base, "app"),
        qq: path.join(base, "qq"),
      },
      rendererConfig: { apiVersion: "1.0", version: "0.1.0-test", plugins: [] },
      rendererUrl: "pacntqq://loader/renderer.mjs",
      plugins: [
        {
          slug: "pacman-hello",
          name: "Pacman Hello",
          version: "1.0.0",
          manifest: {
            slug: "pacman-hello",
            name: "Pacman Hello",
            version: "1.0.0",
            platform: ["linux"],
            injects: { preload: "src/preload.cjs" },
          },
          path: examplePluginDir,
          dataPath: path.join(base, "data", "pacman-hello"),
          preload: path.join(examplePluginDir, "src", "preload.cjs"),
        },
      ],
      privacyLocked: false,
    };

    const ipc = Object.assign(new EventEmitter(), {
      sendSync: () => bootstrap,
      send: () => {},
      invoke: async () => ({}),
      off: EventEmitter.prototype.removeListener,
    });
    const electron = {
      contextBridge: {
        exposeInMainWorld: (key: string, api: unknown) => exposed.set(key, api),
        executeInMainWorld: (options: { args: unknown[] }) => {
          mainWorldCalls.push({ args: options.args });
        },
      },
      ipcRenderer: ipc,
      webFrame: {
        executeJavaScript: async () => undefined,
        insertCSS: async () => "",
      },
    };


    const moduleCtor = requireFromHere("node:module") as unknown as {
      _load: (request: string, parent: unknown, isMain: boolean) => unknown;
    };
    const originalLoad = moduleCtor._load;
    const windowMock = new EventTarget();
    (globalThis as unknown as { window: EventTarget }).window = windowMock;
    moduleCtor._load = function mockLoad(
      this: unknown,
      request: string,
      parent: unknown,
      isMain: boolean,
    ): unknown {
      if (request === "electron") return electron;
      return originalLoad.call(this, request, parent, isMain);
    };

    try {
      requireFromHere(preloadBundle);
    } finally {
      moduleCtor._load = originalLoad;
      delete (globalThis as unknown as { window?: EventTarget }).window;
    }

    const bridge = exposed.get("__pacntqq") as {
      version: string;
      invoke: unknown;
      send: unknown;
      on: unknown;
    };
    expect(bridge).toBeTruthy();
    expect(bridge.version).toBe("0.1.0-test");
    expect(typeof bridge.invoke).toBe("function");
    expect(typeof bridge.on).toBe("function");
    expect(exposed.has("pacmanHelloPreload")).toBe(true);
    expect(mainWorldCalls).toHaveLength(1);
    expect(mainWorldCalls[0]?.args[0]).toBe("pacntqq://loader/renderer.mjs");
  });
});
