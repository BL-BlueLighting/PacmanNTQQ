import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  HOST_CONFIG_FILE_NAME,
  OFFICIAL_INDEX_URL,
  PRIVACY_LOCK_FILE_NAME,
  RUNTIME_CONFIG_FILE_NAME,
  SCHEMA_VERSION,
} from "../shared/constants.js";
import type { PacmanConfig } from "../shared/types.js";
import { PacmanError } from "./errors.js";
import { ensureDir } from "./util.js";

export interface PacmanPaths {
  root: string;
  configFile: string;
  stateFile: string;
  packageRoot: string;
  sourcesCacheDir: string;
  cacheDir: string;
  pluginsDir: string;
  pluginDataDir: string;
  qqDir: string;
  qqBinary: string;
  qqHome: string;
  qqData: string;
  qqTmp: string;
  hostAppDir: string;
  hostUiDir: string;
  hostLoaderDir: string;
  hostConfigFile: string;
  loaderBootstrap: string;
  guardDir: string;
  guardLib: string;
  guardConfig: string;
  guardEventLog: string;
  runDir: string;
  runtimeConfigFile: string;
  launchLockFile: string;
  privacyLockFile: string;
  logsDir: string;
  tmpDir: string;
}

export function findPackageRoot(startDir?: string): string {
  const envRoot = process.env.PACNTQQ_PACKAGE_ROOT;
  if (envRoot) return path.resolve(envRoot);

  const bases: string[] = [];
  if (startDir) bases.push(startDir);
  try {
    // __dirname exists in the bundled CommonJS CLI.
    if (typeof __dirname === "string") bases.push(__dirname);
  } catch {
    // Ignore: ESM environments do not define __dirname.
  }
  bases.push(process.cwd());

  for (const base of bases) {
    let current = path.resolve(base);
    for (let i = 0; i < 6; i += 1) {
      const packageFile = path.join(current, "package.json");
      if (fs.existsSync(packageFile)) {
        try {
          const pkg = JSON.parse(fs.readFileSync(packageFile, "utf8")) as { name?: string };
          if (pkg.name === "pacmanntqq") return current;
        } catch {
          // Keep walking.
        }
      }
      const parent = path.dirname(current);
      if (parent === current) break;
      current = parent;
    }
  }
  throw new PacmanError("Unable to locate the PacmanNTQQ package root", {
    code: "PACKAGE_ROOT_NOT_FOUND",
    hint: "Set PACNTQQ_PACKAGE_ROOT to the directory containing package.json.",
  });
}

export function defaultDataRoot(): string {
  if (process.env.PACNTQQ_ROOT) return path.resolve(process.env.PACNTQQ_ROOT);
  const xdgData = process.env.XDG_DATA_HOME;
  const base = xdgData ? path.resolve(xdgData) : path.join(os.homedir(), ".local", "share");
  return path.join(base, "pacmanntqq");
}

export function resolveDataRoot(input?: string): string {
  const root = path.resolve(input ?? defaultDataRoot());
  if (root === "/" || root === os.homedir() || path.dirname(root) === "/") {
    throw new PacmanError(`Refusing to use unsafe data root: ${root}`, {
      code: "UNSAFE_ROOT",
      hint: "Use a dedicated directory such as ~/.local/share/pacmanntqq.",
    });
  }
  return root;
}

export function getPaths(rootInput?: string, packageRoot?: string): PacmanPaths {
  const root = resolveDataRoot(rootInput);
  const pkgRoot = packageRoot ?? findPackageRoot();
  const hostAppDir = path.join(root, "qq", "resources", "app");
  const hostUiDir = path.join(hostAppDir, "pacntqq");
  const guardDir = path.join(root, "guard");
  const runDir = path.join(root, "run");
  return {
    root,
    configFile: path.join(root, "config.json"),
    stateFile: path.join(root, "state.json"),
    packageRoot: pkgRoot,
    sourcesCacheDir: path.join(root, "cache", "sources"),
    cacheDir: path.join(root, "cache"),
    pluginsDir: path.join(root, "plugins"),
    pluginDataDir: path.join(root, "plugin-data"),
    qqDir: path.join(root, "qq"),
    qqBinary: path.join(root, "qq", "qq"),
    qqHome: path.join(root, "qq-home"),
    qqData: path.join(root, "qq-data"),
    qqTmp: path.join(root, "qq-tmp"),
    hostAppDir,
    hostUiDir,
    hostLoaderDir: path.join(hostUiDir, "loader"),
    hostConfigFile: path.join(hostUiDir, HOST_CONFIG_FILE_NAME),
    loaderBootstrap: path.join(hostUiDir, "bootstrap.cjs"),
    guardDir,
    guardLib: path.join(guardDir, "libqqguard.so"),
    guardConfig: path.join(guardDir, "guard.conf"),
    guardEventLog: path.join(guardDir, "events.jsonl"),
    runDir,
    runtimeConfigFile: path.join(runDir, RUNTIME_CONFIG_FILE_NAME),
    launchLockFile: path.join(runDir, "launch.lock"),
    privacyLockFile: path.join(root, PRIVACY_LOCK_FILE_NAME),
    logsDir: path.join(root, "logs"),
    tmpDir: path.join(root, "tmp"),
  };
}

export function ensureRootLayout(paths: PacmanPaths): void {
  for (const dir of [
    paths.root,
    paths.cacheDir,
    paths.sourcesCacheDir,
    paths.pluginsDir,
    paths.pluginDataDir,
    paths.qqHome,
    path.join(paths.qqHome, ".config"),
    path.join(paths.qqHome, ".cache"),
    path.join(paths.qqHome, ".local", "share"),
    path.join(paths.qqHome, ".local", "state"),
    paths.qqData,
    paths.qqTmp,
    paths.guardDir,
    paths.runDir,
    paths.logsDir,
    paths.tmpDir,
  ]) {
    ensureDir(dir, 0o700);
  }
}

export function officialIndexLocation(): string {
  return process.env.PACNTQQ_OFFICIAL_INDEX?.trim() || OFFICIAL_INDEX_URL;
}

export function defaultConfig(): PacmanConfig {
  return {
    schemaVersion: SCHEMA_VERSION,
    privacy: {
      monitor: true,
      block: true,
      exitOnViolation: true,
      allowedPaths: [],
    },
    launch: {
      extraArgs: [],
      env: {},
      disableCrashReporter: true,
      stripDebugFlags: true,
    },
    sources: [
      {
        id: "official",
        name: "PacmanNTQQ Official",
        location: officialIndexLocation(),
      },
    ],
  };
}
