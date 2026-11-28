import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  assertCliOk,
  makeFakeHome,
  makeFakeQQ,
  examplePluginDir,
  projectRoot,
  readJson,
  runCli,
  tempDir,
} from "../helpers.js";

const hasCompiler = ["cc", "gcc", "clang"].some((compiler) => {
  const result = spawnSync(compiler, ["--version"], { encoding: "utf8", timeout: 5000 });
  return result.status === 0;
});

describe.skipIf(!hasCompiler)("loader with mock Electron", () => {
  const base = tempDir("pacntqq-loader-");
  const home = makeFakeHome(base);
  const root = path.join(base, "data");
  const secret = path.join(home, "private-secret.txt");
  const resultFile = path.join(base, "loader-result.json");
  const originalMain = `
"use strict";
const fs = require("node:fs");
const { BrowserWindow } = require("electron");
const resultFile = process.env.TEST_RESULT_FILE;
const secretFile = process.env.TEST_SECRET;
const result = { phase: "started" };
try {
  const win = new BrowserWindow({ width: 800, height: 600, webPreferences: {} });
  result.preloadScripts = win.webContents.session.getPreloadScripts();
  result.getPreloadPaths = typeof win.webContents._getPreloadPaths === "function"
    ? win.webContents._getPreloadPaths()
    : null;
  result.preloads = win.webContents.session.getPreloads ? win.webContents.session.getPreloads() : null;
  win.webContents.emit("dom-ready");
  setTimeout(() => {
    result.executeJavaScript = globalThis.__lastExecuteJavaScript || null;
    fs.writeFileSync(resultFile, JSON.stringify(result, null, 2));
  }, 150);
  setTimeout(() => {
    try {
      fs.readFileSync(secretFile, "utf8");
      fs.appendFileSync(resultFile + ".read", "READ_OK");
    } catch (error) {
      fs.appendFileSync(resultFile + ".read", "BLOCKED:" + error.code);
    }
  }, 300);
  setTimeout(() => process.exit(0), 5000);
} catch (error) {
  fs.writeFileSync(resultFile, JSON.stringify({ error: String(error && error.stack || error) }, null, 2));
  process.exit(1);
}
`;
  const fakeQQ = makeFakeQQ(base, { version: "9.9.9-loader", originalMain });
  const env = (): NodeJS.ProcessEnv => ({
    TEST_RESULT_FILE: resultFile,
    TEST_SECRET: secret,
    MOCK_ELECTRON_PATH: path.join(projectRoot, "tests", "fixtures", "mock-electron.cjs"),
  });

  beforeAll(() => {
    assertCliOk(runCli(root, ["init", "--qq", fakeQQ.root, "--yes"], { home }), "init");
    assertCliOk(runCli(root, ["install", examplePluginDir, "--yes"], { home }), "install");
    assertCliOk(runCli(root, ["enable", "pacman-hello"], { home }), "enable");

    // Replace the hosted binary with a Node+Electron mock launcher.
    const launcher = [
      "#!/usr/bin/env node",
      `require(${JSON.stringify(path.join(projectRoot, "tests", "fixtures", "mock-preload.cjs"))});`,
      `require(${JSON.stringify(path.join(root, "qq", "resources", "app", "pacntqq", "bootstrap.cjs"))});`,
      "",
    ].join("\n");
    fs.writeFileSync(path.join(root, "qq", "qq"), launcher, { mode: 0o755 });
    fs.writeFileSync(secret, "TOP-SECRET-LOADER-TEST\n", { mode: 0o600 });
  }, 120_000);

  afterAll(() => {
    fs.rmSync(base, { recursive: true, force: true });
  });

  it("injects preload/renderer, loads enabled plugins, and auto-disables on a protected read", () => {
    const run = runCli(root, ["run"], { home, env: env(), timeoutMs: 30_000 });
    expect(run.status).toBe(86);
    expect(run.stdout).toContain("Loaded plugin pacman-hello");
    expect(run.stderr).toContain("disabled itself");

    const result = readJson<{
      preloadScripts: Array<{ filePath: string }>;
      getPreloadPaths: string[];
      preloads: string[];
      executeJavaScript: string;
    }>(resultFile);
    expect(result.preloadScripts.some((item) => item.filePath.endsWith("loader/preload.cjs"))).toBe(true);
    expect(result.getPreloadPaths.some((item) => item.endsWith("loader/preload.cjs"))).toBe(true);
    expect(result.preloads.some((item) => item.endsWith("loader/preload.cjs"))).toBe(true);
    expect(result.executeJavaScript).toContain("pacntqq://loader/renderer.mjs");
    expect(fs.readFileSync(`${resultFile}.read`, "utf8")).toContain("BLOCKED:EACCES");

    const lock = readJson<{ event: { path: string; blocked: boolean } }>(
      path.join(root, "privacy-lock.json"),
    );
    expect(lock.event.path).toBe(secret);
    expect(lock.event.blocked).toBe(true);

    const secondRun = runCli(root, ["run"], { home, env: env(), timeoutMs: 15_000 });
    expect(secondRun.status).toBe(1);
    expect(secondRun.stderr).toContain("privacy violation was recorded");
  }, 45_000);

  it("unlock archives evidence and disables all plugins", () => {
    const unlock = runCli(root, ["privacy", "unlock", "--yes"], { home });
    assertCliOk(unlock, "unlock");
    expect(fs.existsSync(path.join(root, "privacy-lock.json"))).toBe(false);
    const state = readJson<{ plugins: Record<string, { enabled: boolean }> }>(
      path.join(root, "state.json"),
    );
    expect(state.plugins["pacman-hello"]?.enabled).toBe(false);
    const archives = fs.readdirSync(path.join(root, "logs")).filter((name) =>
      name.startsWith("privacy-incident-")
    );
    expect(archives.length).toBeGreaterThan(0);
  }, 30_000);
});
