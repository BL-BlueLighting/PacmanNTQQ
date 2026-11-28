import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { app, dialog, protocol } from "electron";
import type { HostConfig, PrivacyEvent, PrivacyLock, RuntimeConfig } from "../shared/types.js";
import {
  DEFAULT_SCHEME,
  EXIT_MONITOR_FAILED,
  EXIT_PRIVACY_VIOLATION,
} from "../shared/constants.js";
import { buildPreloadBootstrap, installPreloadBootstrap } from "./preload-bootstrap.js";
import { BridgeRegistry } from "./ipc-registry.js";
import { installElectronHook, preloadPathFor, setupSchemeCommandLine } from "./electron-hook.js";
import { createLogger } from "./logger.js";
import { loadRuntime, originalMainPath } from "./config.js";
import { PageManager } from "./pages.js";
import { MainPluginRuntime } from "./plugin-runtime.js";
import { PrivacyMonitor } from "./privacy-monitor.js";
import { describePrivacyEvent } from "../core/privacy.js";
import { writeJsonAtomic } from "../core/util.js";

const logger = createLogger("loader");
const nodeRequire = createRequire(__filename);
const pristineDlopen = process.dlopen;
let launched = false;
let loginTriggered = false;

protocol.registerSchemesAsPrivileged([
  {
    scheme: DEFAULT_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      bypassCSP: true,
      allowServiceWorkers: false,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
      codeCache: true,
    },
  },
]);

function launchOriginal(host: HostConfig): void {
  if (launched) return;
  launched = true;
  const original = originalMainPath(host);
  logger.info(`Starting QQ entrypoint: ${host.originalMain}`);
  try {
    nodeRequire(original);
  } catch (error) {
    launched = false;
    throw error;
  }
  setImmediate(() => {
    try {
      const scope = globalThis as unknown as {
        launcher?: { installPathPkgJson?: { main?: string } };
      };
      if (scope.launcher?.installPathPkgJson) {
        scope.launcher.installPathPkgJson.main = host.originalMain;
      }
    } catch {
      // This mirrors LiteLoader's compatibility shim for QQ's launcher.
    }
  });
}

function writePrivacyLock(runtime: RuntimeConfig, event: PrivacyEvent): PrivacyLock {
  const lock: PrivacyLock = {
    schemaVersion: 1,
    createdAt: new Date().toISOString(),
    source: "runtime",
    event,
    eventLog: runtime.privacy.eventLog,
    qqPid: process.pid,
    message:
      "PacmanNTQQ detected QQ attempting to read data outside its isolated profile " +
      "and disabled itself.",
  };
  try {
    fs.mkdirSync(path.dirname(runtime.privacyLockFile), { recursive: true, mode: 0o700 });
    writeJsonAtomic(runtime.privacyLockFile, lock, 0o600);
  } catch (error) {
    logger.error("Unable to persist the privacy lock file:", error);
  }
  return lock;
}

function hardenProcess(runtime: RuntimeConfig): void {
  for (const key of [
    "NODE_OPTIONS",
    "ELECTRON_RUN_AS_NODE",
    "ELECTRON_ENABLE_LOGGING",
    "ELECTRON_ENABLE_STACK_DUMPING",
    "ELECTRON_EXTRA_LAUNCH_ARGS",
  ]) {
    delete process.env[key];
  }
  if (runtime.launch.stripDebugFlags) {
    for (const name of [
      "inspect",
      "inspect-brk",
      "remote-debugging-port",
      "remote-debugging-pipe",
      "remote-allow-origins",
    ]) {
      try {
        app.commandLine.removeSwitch(name);
      } catch {
        // Some switches may not exist in every Electron version.
      }
    }
  }
  if (runtime.launch.disableCrashReporter) {
    try {
      app.commandLine.appendSwitch("disable-crash-reporter");
      app.commandLine.appendSwitch("disable-breakpad");
    } catch {
      // Non-fatal.
    }
  }
}

function privacyMessage(event: PrivacyEvent): string {
  return [
    "PacmanNTQQ 检测到 QQ 正在读取其隔离数据目录之外的用户空间内容。",
    "为防止继续访问个人数据，PacmanNTQQ 已自动禁用自身。",
    "",
    describePrivacyEvent(event),
    "",
    "请运行 `pacntqq privacy status` 查看详情；确认后运行 `pacntqq privacy unlock`。",
  ].join("\n");
}

function showFatalMonitorError(reason: string): void {
  const message = [
    "隐私监控未能启动，PacmanNTQQ 拒绝在无保护状态下加载插件。",
    "",
    reason,
    "",
    "请运行 `pacntqq doctor` 检查 LD_PRELOAD / C 编译器，",
    "或在 config.json 中显式关闭 privacy.monitor（不建议）。",
  ].join("\n");
  console.error(`[PacmanNTQQ] privacy monitor failed: ${reason}`);
  const finish = (): void => {
    try {
      dialog.showErrorBox("PacmanNTQQ 隐私监控失败", message);
    } finally {
      app.exit(EXIT_MONITOR_FAILED);
    }
  };
  try {
    if (app.isReady()) finish();
    else void app.whenReady().then(finish).catch(() => app.exit(EXIT_MONITOR_FAILED));
  } catch {
    app.exit(EXIT_MONITOR_FAILED);
  }
  setTimeout(() => app.exit(EXIT_MONITOR_FAILED), 20_000);
}

function promptPreflightViolation(runtime: RuntimeConfig, event: PrivacyEvent): void {
  writePrivacyLock(runtime, event);
  const message = privacyMessage(event);
  console.error(`[PacmanNTQQ] ${message}`);
  const finish = (): void => {
    try {
      dialog.showErrorBox("PacmanNTQQ 已自动禁用", message);
    } finally {
      app.exit(EXIT_PRIVACY_VIOLATION);
    }
  };
  try {
    if (app.isReady()) finish();
    else void app.whenReady().then(finish).catch(() => app.exit(EXIT_PRIVACY_VIOLATION));
  } catch {
    app.exit(EXIT_PRIVACY_VIOLATION);
  }
  setTimeout(() => app.exit(EXIT_PRIVACY_VIOLATION), 20_000);
}

function handleRuntimeViolation(
  runtime: RuntimeConfig,
  event: PrivacyEvent,
  pluginRuntime: MainPluginRuntime,
  monitor: PrivacyMonitor,
): void {
  monitor.stop();
  writePrivacyLock(runtime, event);
  try {
    pluginRuntime.shutdownForPrivacy(event);
  } catch (error) {
    logger.error("Failed to shut down plugins after privacy violation:", error);
  }
  const shouldExit = runtime.privacy.exitOnViolation;
  const message = privacyMessage(event);
  console.error(`[PacmanNTQQ] ${message}`);
  const present = (): void => {
    try {
      dialog.showMessageBoxSync(null, {
        type: "error",
        title: "PacmanNTQQ 已自动禁用",
        message: shouldExit
          ? "检测到隐私违规，PacmanNTQQ 已自动禁用并即将退出 QQ。"
          : "检测到隐私违规，PacmanNTQQ 已自动禁用本次会话中的所有插件。",
        detail: message,
        buttons: shouldExit ? ["退出 QQ"] : ["继续（插件已禁用）"],
        defaultId: 0,
        noLink: true,
      });
    } catch (error) {
      logger.error("Unable to show privacy dialog:", error);
    } finally {
      if (shouldExit) app.exit(EXIT_PRIVACY_VIOLATION);
    }
  };
  if (app.isReady()) present();
  else void app.whenReady().then(present).catch(() => {
    if (shouldExit) app.exit(EXIT_PRIVACY_VIOLATION);
  });
  if (shouldExit) {
    setTimeout(() => app.exit(EXIT_PRIVACY_VIOLATION), 30_000);
  }
}

function startLoader(): void {
  const loaded = loadRuntime();
  const host = loaded.host;
  setupSchemeCommandLine(loaded.runtime?.scheme ?? DEFAULT_SCHEME);

  if (loaded.runtime && fs.existsSync(loaded.runtime.privacyLockFile)) {
    logger.warn(
      "PacmanNTQQ is disabled by the privacy lock. Starting QQ without hooks or plugins.",
    );
    launchOriginal(host);
    return;
  }

  const runtime = loaded.runtime;
  if (!runtime) {
    logger.warn(
      `Loader runtime configuration unavailable: ${loaded.runtimeError ?? "unknown error"}. ` +
      "Starting QQ without plugins.",
    );
    launchOriginal(host);
    return;
  }

  hardenProcess(runtime);

  let monitor: PrivacyMonitor | null = null;
  let preflightOffset = 0;
  if (runtime.privacy.monitor) {
    const preflight = PrivacyMonitor.preflight(runtime.privacy, logger);
    if (preflight.violation) {
      promptPreflightViolation(runtime, preflight.violation);
      return;
    }
    if (!preflight.ready) {
      showFatalMonitorError(preflight.reason ?? "privacy guard unavailable");
      return;
    }
    preflightOffset = preflight.offset;
  }

  const preloadPath = preloadPathFor(runtime);
  if (!fs.existsSync(preloadPath)) {
    logger.error(`Loader preload script is missing: ${preloadPath}`);
    launchOriginal(host);
    return;
  }

  const pages = new PageManager(runtime);
  const registry = new BridgeRegistry(runtime, pages);
  const pluginRuntime = new MainPluginRuntime(runtime, registry, pages, logger);
  installPreloadBootstrap(buildPreloadBootstrap(runtime));

  installElectronHook({
    runtime,
    preloadPath,
    onWindowCreating: (options) => pluginRuntime.triggerWindowCreating(options),
    onWindowCreated: (window) => pluginRuntime.triggerWindowCreated(window),
    onLogin: (uid) => {
      if (loginTriggered) return;
      loginTriggered = true;
      pluginRuntime.triggerLogin(uid);
    },
  });

  if (runtime.privacy.monitor) {
    monitor = new PrivacyMonitor(runtime.privacy, logger, (event) => {
      handleRuntimeViolation(runtime, event, pluginRuntime, monitor!);
    });
    monitor.start(preflightOffset);
  }

  app.whenReady().then(() => {
    try {
      pluginRuntime.trigger("onAppReady", app);
    } catch (error) {
      logger.error("onAppReady hooks failed:", error);
    }
  }).catch((error) => logger.error("app.whenReady failed:", error));

  app.on("before-quit", () => {
    try {
      pluginRuntime.trigger("onBeforeQuit");
    } catch (error) {
      logger.error("onBeforeQuit hooks failed:", error);
    }
  });

  pluginRuntime.loadAll();
  launchOriginal(host);
}

function main(): void {
  try {
    startLoader();
  } catch (error) {
    logger.error("PacmanNTQQ loader failed; falling back to the original QQ entrypoint:", error);
    // A plugin may have wrapped process.dlopen before failing. Restore the
    // pristine implementation so the fallback can still load QQ's major.node.
    try {
      process.dlopen = pristineDlopen;
    } catch {
      // Ignore read-only/non-standard process objects.
    }
    try {
      const loaded = loadRuntime();
      launchOriginal(loaded.host);
    } catch (fatal) {
      logger.error("Unable to start QQ at all:", fatal);
      try {
        dialog.showErrorBox(
          "PacmanNTQQ 启动失败",
          `${error instanceof Error ? error.message : String(error)}\n\n` +
          `${fatal instanceof Error ? fatal.message : String(fatal)}`,
        );
      } finally {
        app.exit(1);
      }
    }
  }
}

main();
