import { spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  InstalledPlugin,
  PacmanConfig,
  PrivacyLock,
  RuntimeConfig,
  RuntimePlugin,
} from "../shared/types.js";
import {
  API_VERSION,
  DEFAULT_SCHEME,
  EXIT_PRIVACY_VIOLATION,
  SCHEMA_VERSION,
} from "../shared/constants.js";
import { PacmanError } from "./errors.js";
import { loadConfig } from "./config.js";
import {
  compilePrivacyGuard,
  privacyGuardIsCurrent,
  refreshLoader,
  readManagedHostConfig,
} from "./host.js";
import { loadState } from "./state.js";
import {
  pluginDataDir,
  pluginManifestDir,
  sortPluginsForLoading,
  validatePluginForEnable,
} from "./plugin-manager.js";
import { readManifest } from "./manifest.js";
import {
  buildGuardPolicy,
  describePrivacyEvent,
  lastPrivacyViolation,
  loadPrivacyLock,
  readPrivacyEvents,
  resetGuardEventLog,
  writeGuardConfig,
  writePrivacyLock,
} from "./privacy.js";
import type { PacmanPaths } from "./paths.js";
import { projectVersion } from "./version.js";
import {
  ensureDir,
  isAlive,
  isPathInside,
  nowIso,
  readJsonIfExists,
  writeJsonAtomic,
} from "./util.js";

export interface RunOptions {
  qqArgs?: string[];
  quiet?: boolean;
}

export interface RunResult {
  exitCode: number;
  signal: NodeJS.Signals | null;
  privacyLock: PrivacyLock | null;
}

interface LaunchLock {
  pid: number;
  createdAt: string;
  qqPid?: number;
}

const PROTECTED_ENV = new Set([
  "HOME",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_CACHE_HOME",
  "XDG_STATE_HOME",
  "TMPDIR",
  "LD_PRELOAD",
  "LD_AUDIT",
  "NODE_OPTIONS",
  "NODE_PATH",
  "NODE_REPL_HISTORY",
  "V8_FLAGS",
  "ELECTRON_RUN_AS_NODE",
  "ELECTRON_ENABLE_LOGGING",
  "ELECTRON_ENABLE_STACK_DUMPING",
  "ELECTRON_EXTRA_LAUNCH_ARGS",
  "ELECTRON_LOG_FILE",
  "ELECTRON_NO_ASAR",
  "ELECTRON_FORCE_IS_PACKAGED",
  "ELECTRON_NO_ATTACH_CONSOLE",
  "CHROME_LOG_FILE",
  "PYTHONPATH",
  "PERL5LIB",
  "RUBYLIB",
]);

function sanitizeEnvValue(value: string): string {
  return value.replace(/\0/g, "");
}

function appendPreload(existing: string | undefined, library: string): string {
  const values = (existing ?? "").split(/[\s:]+/).filter(Boolean);
  if (!values.includes(library)) values.unshift(library);
  return values.join(":");
}

function filterPathList(value: string | undefined, home: string): string | undefined {
  if (!value) return value;
  const kept = value.split(path.delimiter).filter((entry) => entry && !isPathInside(home, entry));
  return kept.length ? kept.join(path.delimiter) : undefined;
}

export function buildLaunchEnvironment(
  paths: PacmanPaths,
  config: PacmanConfig,
  policyEnabled: boolean,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, ...config.launch.env };
  for (const key of PROTECTED_ENV) delete env[key];
  for (const key of Object.keys(env)) {
    if (key.startsWith("PACNTQQ_")) delete env[key];
  }

  const realHome = os.homedir();
  env.HOME = paths.qqHome;
  env.XDG_CONFIG_HOME = path.join(paths.qqHome, ".config");
  env.XDG_DATA_HOME = path.join(paths.qqHome, ".local", "share");
  env.XDG_CACHE_HOME = path.join(paths.qqHome, ".cache");
  env.XDG_STATE_HOME = path.join(paths.qqHome, ".local", "state");
  env.TMPDIR = paths.qqTmp;
  env.PWD = paths.qqHome;

  for (const key of ["XDG_DATA_DIRS", "XDG_CONFIG_DIRS", "PATH"]) {
    const filtered = filterPathList(env[key], realHome);
    if (filtered) env[key] = filtered;
    else delete env[key];
  }

  // Drop desktop variables that explicitly point into the real user's home;
  // the isolated HOME should provide defaults instead. This both reduces
  // accidental reads and avoids leaking the user's name/layout to QQ.
  for (const key of [
    "PULSE_COOKIE",
    "PULSE_CONFIG",
    "PULSE_CLIENTCONFIG",
    "FONTCONFIG_FILE",
    "FONTCONFIG_PATH",
    "GTK2_RC_FILES",
    "GTK3_RC_FILES",
    "GIT_CONFIG_GLOBAL",
    "GIT_CONFIG_SYSTEM",
  ]) {
    const value = env[key];
    if (value && isPathInside(realHome, value)) delete env[key];
  }

  if (policyEnabled) {
    env.LD_PRELOAD = appendPreload(env.LD_PRELOAD, paths.guardLib);
  }

  for (const [key, value] of Object.entries(env)) {
    if (typeof value === "string") env[key] = sanitizeEnvValue(value);
  }
  return env;
}

export function sanitizeLaunchArgs(args: string[], stripDebugFlags: boolean): string[] {
  if (!stripDebugFlags) return args;
  const output: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (
      arg === "--inspect" ||
      arg === "--inspect-brk" ||
      arg === "--inspect-port" ||
      arg === "--remote-debugging-port" ||
      arg === "--remote-debugging-pipe" ||
      arg === "--remote-allow-origins" ||
      arg === "--js-flags"
    ) {
      if (arg === "--js-flags") {
        const value = args[i + 1];
        if (value && !/inspect|remote-debug|debug-brk/i.test(value)) {
          output.push(arg, value);
        }
      }
      i += 1;
      continue;
    }
    if (
      /^--inspect(=|$)/.test(arg) ||
      /^--inspect-brk(=|$)/.test(arg) ||
      /^--inspect-port=/.test(arg) ||
      /^--remote-debugging-port=/.test(arg) ||
      /^--remote-allow-origins=/.test(arg) ||
      /^--js-flags=.*(inspect|remote-debug|debug-brk)/i.test(arg) ||
      /^--debug(-brk)?(=|$)/.test(arg)
    ) {
      continue;
    }
    output.push(arg);
  }
  return output;
}

function acquireLaunchLock(paths: PacmanPaths): { release: () => void; updateQqPid: (pid: number) => void } {
  ensureDir(paths.runDir, 0o700);
  const acquire = (retried: boolean): LaunchLock | null => {
    try {
      const fd = fs.openSync(paths.launchLockFile, "wx", 0o600);
      const lock: LaunchLock = { pid: process.pid, createdAt: nowIso() };
      fs.writeFileSync(fd, `${JSON.stringify(lock)}\n`);
      fs.closeSync(fd);
      return lock;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const existing = readJsonIfExists<LaunchLock>(paths.launchLockFile);
      if (existing && isAlive(existing.pid)) {
        throw new PacmanError(
          `Another pacntqq instance is running (pid ${existing.pid}).`,
          { code: "ALREADY_RUNNING" },
        );
      }
      fs.rmSync(paths.launchLockFile, { force: true });
      if (retried) return null;
      return acquire(true);
    }
  };

  const lock = acquire(false);
  if (!lock) {
    throw new PacmanError("Unable to acquire the launch lock.", { code: "LAUNCH_LOCK_FAILED" });
  }

  let released = false;
  return {
    release: () => {
      if (released) return;
      released = true;
      try {
        const current = readJsonIfExists<LaunchLock>(paths.launchLockFile);
        if (!current || current.pid === process.pid) fs.rmSync(paths.launchLockFile, { force: true });
      } catch {
        // Best effort cleanup.
      }
    },
    updateQqPid: (pid: number) => {
      try {
        writeJsonAtomic(paths.launchLockFile, { ...lock, qqPid: pid }, 0o600);
      } catch {
        // The lock is advisory.
      }
    },
  };
}

function buildRuntimePlugins(paths: PacmanPaths, plugins: InstalledPlugin[]): RuntimePlugin[] {
  const sorted = sortPluginsForLoading(plugins);
  const enabled = new Set(sorted.map((item) => item.slug));

  for (const { plugin } of sorted) {
    for (const dependency of plugin.manifest.dependencies ?? []) {
      if (!enabled.has(dependency)) {
        throw new PacmanError(
          `Enabled plugin "${plugin.slug}" requires "${dependency}", which is not enabled.`,
          { code: "DISABLED_DEPENDENCIES", hint: `Enable ${dependency} before launching QQ.` },
        );
      }
    }
    validatePluginForEnable(paths, plugin);
  }

  return sorted.map(({ plugin }) => {
    const manifestDir = pluginManifestDir(paths, plugin);
    const normalized = readManifest(manifestDir, {
      slug: plugin.slug,
      version: plugin.version,
      name: plugin.name,
      description: plugin.description,
      author: plugin.author,
    });
    const resolve = (relative: string | null | undefined): string | null =>
      relative ? path.resolve(manifestDir, relative) : null;
    return {
      slug: plugin.slug,
      name: normalized.name,
      version: normalized.version,
      manifest: plugin.manifest,
      path: manifestDir,
      dataPath: pluginDataDir(paths, plugin.slug),
      injects: {
        main: resolve(normalized.injects.main),
        preload: resolve(normalized.injects.preload),
        renderer: resolve(normalized.injects.renderer),
      },
    };
  });
}

export function writeRuntimeConfig(
  paths: PacmanPaths,
): { runtime: RuntimeConfig; config: PacmanConfig } {
  const config = loadConfig(paths, { create: true });
  const state = loadState(paths);
  if (!state.host) {
    throw new PacmanError("PacmanNTQQ has not been initialized.", {
      code: "NOT_INITIALIZED",
      hint: "Run `pacntqq init --qq /opt/QQ`.",
    });
  }
  const hostConfig = readManagedHostConfig(paths);
  const policy = buildGuardPolicy(paths, config);
  const enabled = Object.values(state.plugins).filter((plugin) => plugin.enabled);
  const runtimePlugins = buildRuntimePlugins(paths, enabled);
  const runtime: RuntimeConfig = {
    schemaVersion: SCHEMA_VERSION,
    apiVersion: API_VERSION,
    loaderVersion: projectVersion(),
    generatedAt: nowIso(),
    launchId: crypto.randomUUID(),
    appDir: paths.hostAppDir,
    dataRoot: paths.root,
    loaderRoot: paths.hostLoaderDir,
    scheme: DEFAULT_SCHEME,
    qqVersion: state.host.qqVersion,
    originalMain: hostConfig.originalMain,
    privacyLockFile: paths.privacyLockFile,
    privacy: {
      monitor: policy.enabled,
      block: policy.block,
      exitOnViolation: config.privacy.exitOnViolation,
      realUserHome: policy.realUserHome,
      allowedPaths: policy.allowedPaths,
      eventLog: paths.guardEventLog,
    },
    launch: {
      disableCrashReporter: config.launch.disableCrashReporter,
      stripDebugFlags: config.launch.stripDebugFlags,
    },
    plugins: runtimePlugins,
  };
  writeJsonAtomic(paths.runtimeConfigFile, runtime, 0o600);
  return { runtime, config };
}

function prepareGuard(paths: PacmanPaths, config: PacmanConfig): void {
  if (!config.privacy.monitor) {
    fs.rmSync(paths.guardEventLog, { force: true });
    return;
  }
  if (!privacyGuardIsCurrent(paths)) {
    const compiled = compilePrivacyGuard(paths);
    if (!compiled.ok) {
      throw new PacmanError(
        `The privacy guard could not be built: ${compiled.output ?? "unknown compiler error"}`,
        {
          code: "GUARD_BUILD_FAILED",
          hint: "Install a C compiler (cc/gcc), or explicitly disable privacy.monitor in config.json.",
        },
      );
    }
  }
  const policy = buildGuardPolicy(paths, config);
  writeGuardConfig(paths, policy);
  resetGuardEventLog(paths);
}

export async function runManagedQQ(paths: PacmanPaths, options: RunOptions = {}): Promise<RunResult> {
  const existingLock = loadPrivacyLock(paths);
  if (existingLock) {
    throw new PacmanError(
      "PacmanNTQQ is locked because a privacy violation was recorded. QQ will not be started.",
      {
        code: "PRIVACY_LOCKED",
        hint: "Review `pacntqq privacy status`, then run `pacntqq privacy unlock`.",
      },
    );
  }

  const display = options.quiet ? false : true;
  const state = loadState(paths);
  if (!state.host) {
    throw new PacmanError("PacmanNTQQ has not been initialized.", {
      code: "NOT_INITIALIZED",
      hint: "Run `pacntqq init --qq /opt/QQ`.",
    });
  }
  if (!fs.existsSync(paths.qqBinary)) {
    throw new PacmanError(`Managed QQ binary not found: ${paths.qqBinary}`, {
      code: "HOST_MISSING",
      hint: "Run `pacntqq init --force`.",
    });
  }

  const launch = acquireLaunchLock(paths);
  let child: ChildProcess | null = null;
  const forwardSignal = (signal: NodeJS.Signals): void => {
    try {
      child?.kill(signal);
    } catch {
      // The child may have exited between the signal and this call.
    }
  };
  const onSigint = (): void => forwardSignal("SIGINT");
  const onSigterm = (): void => forwardSignal("SIGTERM");

  try {
    refreshLoader(paths);
    const config = loadConfig(paths);

    if (config.privacy.monitor) {
      const previousEvents = readPrivacyEvents(paths.guardEventLog);
      const previousViolation = lastPrivacyViolation(previousEvents);
      if (previousViolation) {
        const recovered = writePrivacyLock(paths, previousViolation, paths.guardEventLog);
        throw new PacmanError(
          "A privacy violation from a previous session was not acknowledged. QQ will not start.",
          {
            code: "PRIVACY_LOCKED",
            hint: `Review ${recovered.eventLog} and run \`pacntqq privacy unlock\`.`,
          },
        );
      }
    }

    prepareGuard(paths, config);
    const { runtime } = writeRuntimeConfig(paths);

    ensureDir(paths.qqHome, 0o700);
    ensureDir(paths.qqData, 0o700);
    ensureDir(paths.qqTmp, 0o700);

    const env = buildLaunchEnvironment(paths, config, runtime.privacy.monitor);
    const args = sanitizeLaunchArgs(
      [
        `--user-data-dir=${paths.qqData}`,
        ...(config.launch.disableCrashReporter
          ? ["--disable-crash-reporter", "--disable-breakpad"]
          : []),
        ...config.launch.extraArgs,
        ...(options.qqArgs ?? []),
      ],
      config.launch.stripDebugFlags,
    );

    child = spawn(paths.qqBinary, args, {
      cwd: paths.qqHome,
      env,
      stdio: "inherit",
      detached: false,
    });

    if (child.pid) launch.updateQqPid(child.pid);
    if (display) {
      process.stderr.write(
        `PacmanNTQQ: launched managed QQ (version ${state.host.qqVersion}, pid ${child.pid ?? "?"}).\n`,
      );
    }

    process.on("SIGINT", onSigint);
    process.on("SIGTERM", onSigterm);

    let exitCode = 1;
    let signal: NodeJS.Signals | null = null;
    const launchedChild = child;
    const outcome = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(
      (resolve, reject) => {
        launchedChild.once("error", reject);
        launchedChild.once("exit", (code, sig) => resolve({ code, signal: sig }));
      },
    );
    signal = outcome.signal;
    exitCode = outcome.code ?? (outcome.signal ? 128 + (os.constants.signals[outcome.signal] ?? 0) : 1);

    const nowLock = loadPrivacyLock(paths);
    if (nowLock && display) {
      process.stderr.write(
        "\nPacmanNTQQ disabled itself because the privacy guard detected a violation.\n" +
        `  ${describePrivacyEvent(nowLock.event)}\n` +
        `  The attempted path was ${nowLock.event.path ?? "(unknown)"}.\n` +
        "  Run `pacntqq privacy status` for details and `pacntqq privacy unlock` after review.\n\n",
      );
    }
    if (nowLock && exitCode === 0) exitCode = EXIT_PRIVACY_VIOLATION;

    return { exitCode, signal, privacyLock: nowLock };
  } finally {
    process.off("SIGINT", onSigint);
    process.off("SIGTERM", onSigterm);
    launch.release();
  }
}

export function getGuardPreview(paths: PacmanPaths): string {
  const config = loadConfig(paths);
  const policy = buildGuardPolicy(paths, config);
  const allow = policy.allowedPaths.map((item) => `  allow ${item}`).join("\n");
  return [
    `home      ${policy.realUserHome}`,
    `event log ${policy.eventLog}`,
    `block     ${policy.block ? "yes" : "no"}`,
    allow || "  (no extra allowed paths)",
  ].join("\n");
}

export function currentPrivacyEvents(paths: PacmanPaths, limit = 20) {
  const events = readPrivacyEvents(paths.guardEventLog);
  const violation = lastPrivacyViolation(events);
  return { events: events.slice(-limit), violation };
}
