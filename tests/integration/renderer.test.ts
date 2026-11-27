import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RendererBootConfig } from "../../src/shared/types.js";
import { tempDir } from "../helpers.js";

const base = tempDir("pacntqq-renderer-");
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
let bootConfig: RendererBootConfig;

describe("renderer boot", () => {
  beforeAll(() => {
    const pluginSource = path.join(base, "renderer-plugin.mjs");
    fs.writeFileSync(
      pluginSource,
      `
export function onLoad(ctx) {
  globalThis.__rendererTest = {
    slug: ctx.slug,
    bridgeAvailable: ctx.bridgeAvailable,
    apiVersion: ctx.apiVersion
  };
  ctx.ui.injectCSS(".renderer-test { color: rgb(255, 0, 0); }");
  ctx.ui.mount(document.body, '<div class="renderer-test">injected</div>');
  ctx.ui.injectWebPage(document.body, { html: "<p>frame</p>", height: 40 });
  return ctx.ipc.invoke("ping", 42).then((result) => {
    globalThis.__rendererPing = result;
  });
}
export function onUnload(reason) {
  globalThis.__rendererUnloaded = reason;
}
`,
    );
    bootConfig = {
      apiVersion: "1.0",
      version: "0.1.0-test",
      plugins: [
        {
          slug: "renderer-test",
          name: "Renderer Test",
          version: "1.0.0",
          description: "",
          author: "tests",
          manifest: {
            slug: "renderer-test",
            name: "Renderer Test",
            version: "1.0.0",
            platform: ["linux"],
            injects: { renderer: "renderer-plugin.mjs" },
          },
          entryUrl: pathToFileURL(pluginSource).toString(),
          baseUrl: "pacntqq://plugin/renderer-test/",
        },
      ],
    };
  });

  it("loads a renderer plugin, injects CSS/DOM/frame, uses IPC and unloads cleanly", async () => {
    const dom = new JSDOM(
      "<!doctype html><html><head></head><body><main id='app'></main></body></html>",
      { url: "https://qq.example/", pretendToBeVisual: true },
    );
    const win = dom.window;
    const originalGlobals: Record<string, unknown> = {};
    for (const key of [
      "window",
      "document",
      "HTMLElement",
      "Element",
      "Node",
      "Document",
      "MutationObserver",
      "getComputedStyle",
    ]) {
      originalGlobals[key] = (globalThis as Record<string, unknown>)[key];
      (globalThis as Record<string, unknown>)[key] = key === "window"
        ? win
        : (win as unknown as Record<string, unknown>)[key];
    }

    const bridgeCalls: Array<{ plugin: string; channel: string; args: unknown[] }> = [];
    const listeners = new Map<string, (source: string, ...args: unknown[]) => void>();
    (win as unknown as Record<string, unknown>).__pacntqq = {
      version: "0.1.0-test",
      invoke: async (plugin: string, channel: string, ...args: unknown[]) => {
        bridgeCalls.push({ plugin, channel, args });
        return { ok: true, channel };
      },
      send: () => {},
      on: (channel: string, listener: (source: string, ...args: unknown[]) => void) => {
        listeners.set(channel, listener);
        return () => listeners.delete(channel);
      },
      off: (channel: string) => {
        listeners.delete(channel);
      },
    };

    try {
      if (win.document.readyState === "loading") {
        await new Promise<void>((resolve) => {
          win.document.addEventListener("DOMContentLoaded", () => resolve(), { once: true });
        });
      }
      const { boot } = await import("../../src/runtime/renderer.js");
      await boot(bootConfig);
      await new Promise((resolve) => setTimeout(resolve, 100));

      expect((globalThis as Record<string, unknown>).__rendererTest).toEqual({
        slug: "renderer-test",
        bridgeAvailable: true,
        apiVersion: "1.0",
      });
      expect((globalThis as Record<string, unknown>).__rendererPing).toEqual({
        ok: true,
        channel: "ping",
      });
      expect(bridgeCalls).toEqual([
        { plugin: "renderer-test", channel: "ping", args: [42] },
      ]);
      expect(win.document.querySelector(".renderer-test")?.textContent).toBe("injected");
      expect(win.document.querySelector("style[data-pacntqq-plugin='renderer-test']")).toBeTruthy();
      expect(win.document.querySelector("iframe")).toBeTruthy();

      listeners.get("$shutdown")?.("pacntqq", "privacy-violation");
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect((globalThis as Record<string, unknown>).__rendererUnloaded).toBe("privacy-violation");
      expect(win.document.querySelector(".renderer-test")).toBeNull();
      expect(win.document.querySelector("iframe")).toBeNull();
    } finally {
      for (const [key, value] of Object.entries(originalGlobals)) {
        if (value === undefined) delete (globalThis as Record<string, unknown>)[key];
        else (globalThis as Record<string, unknown>)[key] = value;
      }
      dom.window.close();
    }
  }, 30_000);
});
