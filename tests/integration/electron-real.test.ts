import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  assertCliOk,
  makeFakeHome,
  makeFakeQQ,
  examplePluginDir,
  readJson,
  runCli,
  tempDir,
} from "../helpers.js";

function which(binary: string): string | null {
  const result = spawnSync("which", [binary], { encoding: "utf8", timeout: 5000 });
  const value = result.status === 0 ? result.stdout.trim() : "";
  return value || null;
}

const electronPath = which("electron");
const xvfbRun = which("xvfb-run");
const xauth = which("xauth");
const hasCompiler = ["cc", "gcc", "clang"].some((compiler) => {
  const result = spawnSync(compiler, ["--version"], { encoding: "utf8", timeout: 5000 });
  return result.status === 0;
});
const canRun = Boolean(electronPath && xvfbRun && xauth && hasCompiler);

describe.skipIf(!canRun)("loader with real Electron (Xvfb)", () => {
  const base = tempDir("pacntqq-electron-");
  const home = makeFakeHome(base);
  const root = path.join(base, "data");
  const resultFile = path.join(base, "electron-result.json");
  const originalMain = `
"use strict";
const fs = require("node:fs");
const { app, BrowserWindow } = require("electron");
const resultFile = process.env.TEST_RESULT_FILE;
const result = { phase: "ready-wait" };
app.whenReady().then(async () => {
  try {
    const win = new BrowserWindow({
      width: 900,
      height: 700,
      show: false,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: false }
    });
    await win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(
      "<!doctype html><html><head><title>test</title></head><body><h1>Electron loader test</h1></body></html>"
    ));
    await new Promise((resolve) => setTimeout(resolve, 1800));
    const probeScript = \`(() => ({
      bridge: typeof window.__pacntqq,
      bridgeVersion: window.__pacntqq && window.__pacntqq.version,
      preloadPlugin: typeof window.pacmanHelloPreload,
      helloCard: Boolean(document.querySelector(".pacman-hello")),
      helloStatus: document.querySelector(".pacman-hello [data-status]")?.textContent || null,
      rendererBoot: Boolean(window.__PACNTQQ_RENDERER_BOOT__),
      style: Boolean(document.querySelector("style[data-pacntqq-plugin]"))
    }))()\`;
    result.probe = await win.webContents.executeJavaScript(probeScript);

    const sandboxed = new BrowserWindow({
      width: 900,
      height: 700,
      show: false,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
    });
    await sandboxed.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(
      "<!doctype html><html><body><h1>sandboxed</h1></body></html>"
    ));
    await new Promise((resolve) => setTimeout(resolve, 1200));
    result.sandboxedProbe = await sandboxed.webContents.executeJavaScript(probeScript);

    result.preloads = win.webContents.session.getPreloadScripts
      ? win.webContents.session.getPreloadScripts()
      : null;
    fs.writeFileSync(resultFile, JSON.stringify(result, null, 2));
    setTimeout(() => app.quit(), 150);
  } catch (error) {
    result.error = String(error && error.stack || error);
    try { fs.writeFileSync(resultFile, JSON.stringify(result, null, 2)); } catch {}
    app.exit(1);
  }
});
setTimeout(() => {
  if (!fs.existsSync(resultFile)) {
    try { fs.writeFileSync(resultFile, JSON.stringify({ error: "timeout", result }, null, 2)); } catch {}
    app.exit(2);
  }
}, 20000);
`;
  const fakeQQ = makeFakeQQ(base, { version: "9.9.9-electron", originalMain });

  beforeAll(() => {
    assertCliOk(runCli(root, ["init", "--qq", fakeQQ.root, "--yes"], { home }), "init");
    assertCliOk(runCli(root, ["install", examplePluginDir, "--yes"], { home }), "install");
    assertCliOk(runCli(root, ["enable", "pacman-hello"], { home }), "enable");

    const launcher = [
      "#!/bin/sh",
      "export ELECTRON_DISABLE_SECURITY_WARNINGS=1",
      `exec ${JSON.stringify(xvfbRun)} -a -s "-screen 0 1280x800x24" ${JSON.stringify(electronPath)} --no-sandbox --disable-gpu "$@" ${JSON.stringify(path.join(root, "qq", "resources", "app"))}`,
      "",
    ].join("\n");
    fs.writeFileSync(path.join(root, "qq", "qq"), launcher, { mode: 0o755 });
  }, 120_000);

  afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

  it("injects the bridge, preload plugins, renderer plugins and IPC", () => {
    const run = runCli(root, ["run"], {
      home,
      env: { TEST_RESULT_FILE: resultFile },
      timeoutMs: 60_000,
    });
    assertCliOk(run, "real electron run");
    expect(run.stdout).toContain("Loaded plugin pacman-hello");
    const result = readJson<{
      probe: {
        bridge: string;
        bridgeVersion: string;
        preloadPlugin: string;
        helloCard: boolean;
        helloStatus: string | null;
        rendererBoot: boolean;
        style: boolean;
      };
      sandboxedProbe: {
        bridge: string;
        preloadPlugin: string;
        helloCard: boolean;
        helloStatus: string | null;
        rendererBoot: boolean;
      };
      preloads: Array<{ filePath?: string; type?: string }> | null;
      error?: string;
    }>(resultFile);
    expect(result.error).toBeUndefined();
    expect(result.probe.bridge).toBe("object");
    expect(result.probe.bridgeVersion).toBe("0.1.0");
    expect(result.probe.preloadPlugin).toBe("object");
    expect(result.probe.helloCard).toBe(true);
    expect(result.probe.helloStatus).toBe("ipc ok");
    expect(result.probe.rendererBoot).toBe(true);
    expect(result.probe.style).toBe(true);
    expect(result.sandboxedProbe.bridge).toBe("object");
    expect(result.sandboxedProbe.helloCard).toBe(true);
    expect(result.sandboxedProbe.helloStatus).toBe("ipc ok");
    expect(result.sandboxedProbe.rendererBoot).toBe(true);
    // Restricted sandboxed preload cannot require arbitrary plugin preload files.
    expect(result.sandboxedProbe.preloadPlugin).toBe("undefined");
    const preloads = result.preloads ?? [];
    expect(preloads.some((item) => String(item.filePath ?? item).endsWith("loader/preload.cjs"))).toBe(true);
    expect(fs.existsSync(path.join(root, "privacy-lock.json"))).toBe(false);
  }, 90_000);
});
