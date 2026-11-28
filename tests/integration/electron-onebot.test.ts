import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  assertCliOk,
  getFreePort,
  makeFakeHome,
  makeFakeQQ,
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

describe.skipIf(!canRun)("OneBot v11 plugin with real Electron", () => {
  const base = tempDir("pacntqq-onebot-electron-");
  const home = makeFakeHome(base);
  const root = path.join(base, "data");
  const resultFile = path.join(base, "onebot-ui-result.json");
  let httpPort = 0;
  let wsPort = 0;

  const page = `<!doctype html><html><head><meta charset="utf-8"><title>QQ Settings</title></head><body>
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
  </body></html>`;

  const originalMain = `
"use strict";
const fs = require("node:fs");
const { app, BrowserWindow } = require("electron");
const resultFile = process.env.TEST_RESULT_FILE;
const httpPort = Number(process.env.TEST_HTTP_PORT);
const result = { phase: "start" };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function probeHttp() {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch("http://127.0.0.1:" + httpPort + "/", {
        method: "POST",
        headers: { authorization: "Bearer e2e-key", "content-type": "application/json" },
        body: JSON.stringify({ action: "get_version_info", params: {}, echo: "e2e" })
      });
      const value = await response.json();
      if (value && value.status === "ok") return value;
    } catch {}
    await sleep(200);
  }
  return null;
}
app.whenReady().then(async () => {
  try {
    const win = new BrowserWindow({
      width: 1100,
      height: 800,
      show: false,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: false }
    });
    await win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(process.env.TEST_PAGE));
    await sleep(2500);
    const ui = await win.webContents.executeJavaScript(\`(() => {
      const nav = document.querySelector(".pnt-nav .name");
      const page = document.querySelector(".pnt-page");
      const token = document.querySelector("[data-role=token]");
      const state = document.querySelector("[data-field=state]");
      const bot = document.querySelector("[data-field=bot-uin]");
      const transports = [...document.querySelectorAll("[data-field=transports] tr")].map(row => row.innerText);
      return {
        nav: nav ? nav.textContent : null,
        page: page ? page.innerText : null,
        token: token ? token.value : null,
        state: state ? state.textContent : null,
        bot: bot ? bot.textContent : null,
        transports
      };
    })()\`);
    result.ui = ui;
    result.http = await probeHttp();
    fs.writeFileSync(resultFile, JSON.stringify(result, null, 2));
    setTimeout(() => app.quit(), 200);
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
}, 25000);
`;

  beforeAll(async () => {
    httpPort = await getFreePort();
    wsPort = await getFreePort();
    const fakeQQ = makeFakeQQ(base, { version: "9.9.9-onebot-electron", originalMain });
    assertCliOk(runCli(root, ["init", "--qq", fakeQQ.root, "--yes"], { home }), "init");
    assertCliOk(runCli(root, ["install", "onebotv11", "--yes"], { home }), "install onebotv11");
    assertCliOk(runCli(root, ["enable", "onebotv11"], { home }), "enable onebotv11");

    fs.mkdirSync(path.join(root, "plugin-data", "onebotv11"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "plugin-data", "onebotv11", "config.json"),
      JSON.stringify({
        accessToken: "e2e-key",
        http: { enabled: true, host: "127.0.0.1", port: httpPort },
        ws: { enabled: true, host: "127.0.0.1", port: wsPort },
        reverseWs: {
          enabled: false,
          url: "ws://127.0.0.1:8080/onebot/v11/ws",
          reconnectInterval: 5000,
        },
        reverseHttp: { enabled: false, url: "http://127.0.0.1:8080/onebot/v11", secret: "" },
        heartbeatInterval: 30000,
        reportSelfMessage: false,
        messageFormat: "array",
        debug: false,
      }, null, 2),
    );

    const launcher = [
      "#!/bin/sh",
      "export ELECTRON_DISABLE_SECURITY_WARNINGS=1",
      `exec ${JSON.stringify(xvfbRun)} -a -s "-screen 0 1280x800x24" ${JSON.stringify(electronPath)} --no-sandbox --disable-gpu "$@" ${JSON.stringify(path.join(root, "qq", "resources", "app"))}`,
      "",
    ].join("\n");
    fs.writeFileSync(path.join(root, "qq", "qq"), launcher, { mode: 0o755 });
  }, 120_000);

  afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

  it("injects the PacmanNTQQ settings navtab and serves authenticated HTTP", () => {
    const run = runCli(root, ["run"], {
      home,
      env: {
        TEST_RESULT_FILE: resultFile,
        TEST_HTTP_PORT: String(httpPort),
        TEST_PAGE: page,
      },
      timeoutMs: 60_000,
    });
    assertCliOk(run, "onebot real electron run");
    const result = readJson<{
      ui: {
        nav: string | null;
        page: string | null;
        token: string | null;
        state: string | null;
        bot: string | null;
        transports: string[];
      };
      http: { status: string; echo: string; data: { protocol_version: string } } | null;
      error?: string;
    }>(resultFile);
    expect(result.error).toBeUndefined();
    expect(result.ui.nav).toBe("PacmanNTQQ");
    expect(result.ui.page).toContain("PacmanNTQQ 正在运行");
    expect(result.ui.token).toBe("e2e-key");
    expect(result.ui.state).toBe("PacmanNTQQ 正在运行");
    expect(result.ui.bot).toBeTruthy();
    expect(result.ui.transports.length).toBeGreaterThan(0);
    expect(result.http?.status).toBe("ok");
    expect(result.http?.echo).toBe("e2e");
    expect(result.http?.data.protocol_version).toBe("v11");
    expect(fs.existsSync(path.join(root, "privacy-lock.json"))).toBe(false);
  }, 90_000);
});
