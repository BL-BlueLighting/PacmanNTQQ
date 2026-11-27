import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { HostConfig, HostState, PacmanState } from "../shared/types.js";
import { HOST_CONFIG_FILE_NAME, SCHEMA_VERSION } from "../shared/constants.js";
import { PacmanError } from "./errors.js";
import type { PacmanPaths } from "./paths.js";
import { loadState, saveState } from "./state.js";
import { projectVersion } from "./version.js";
import {
  ensureDir,
  isPathInside,
  nowIso,
  readJson,
  writeFileAtomic,
  writeJsonAtomic,
} from "./util.js";

export interface QQSource {
  rootDir: string;
  binary: string;
  appDir: string;
  packageFile: string;
  packageJson: {
    name?: string;
    version?: string;
    productName?: string;
    main?: string;
    [key: string]: unknown;
  };
}

function isValidQQRoot(dir: string): boolean {
  const appDir = path.join(dir, "resources", "app");
  return (
    fs.existsSync(path.join(dir, "qq")) &&
    fs.existsSync(path.join(appDir, "package.json")) &&
    fs.existsSync(path.join(appDir, "application.asar"))
  );
}

function normalizeQQInput(input: string): QQSource | null {
  let resolved = path.resolve(input.replace(/^~(?=\/)/, os.homedir()));
  try {
    resolved = fs.realpathSync(resolved);
  } catch {
    return null;
  }
  let candidates: string[];
  if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
    const dir = path.dirname(resolved);
    candidates = [dir, path.dirname(dir)];
  } else {
    candidates = [resolved, path.dirname(resolved)];
  }
  for (const candidate of candidates) {
    if (isValidQQRoot(candidate)) return readQQSource(candidate);
  }
  return null;
}

function readQQSource(rootDir: string): QQSource {
  const packageFile = path.join(rootDir, "resources", "app", "package.json");
  let packageJson: QQSource["packageJson"];
  try {
    packageJson = JSON.parse(fs.readFileSync(packageFile, "utf8")) as QQSource["packageJson"];
  } catch (error) {
    throw new PacmanError(`Unable to read QQ package.json at ${packageFile}`, {
      code: "INVALID_QQ_INSTALL",
      cause: error,
    });
  }
  if (typeof packageJson.main !== "string" || !packageJson.main) {
    throw new PacmanError("QQ package.json has no main entry.", { code: "INVALID_QQ_INSTALL" });
  }
  const appDir = path.join(rootDir, "resources", "app");
  const resolvedMain = path.resolve(appDir, packageJson.main);
  if (!isPathInside(appDir, resolvedMain)) {
    throw new PacmanError("QQ package.json main escapes the application directory.", {
      code: "INVALID_QQ_INSTALL",
    });
  }
  return {
    rootDir,
    binary: path.join(rootDir, "qq"),
    appDir: path.join(rootDir, "resources", "app"),
    packageFile,
    packageJson,
  };
}

export function findQQSource(explicitPath?: string): QQSource {
  const candidates: string[] = [];
  if (explicitPath) candidates.push(explicitPath);
  if (process.env.PACNTQQ_QQ_PATH) candidates.push(process.env.PACNTQQ_QQ_PATH);
  candidates.push(
    "/opt/QQ",
    "/usr/share/QQ",
    "/usr/lib/QQ",
    "/opt/qq",
  );

  for (const bin of ["qq", "linuxqq"]) {
    const located = spawnSync("which", [bin], { encoding: "utf8" });
    if (located.status === 0) {
      const value = located.stdout.trim();
      if (value) candidates.push(value);
    }
  }

  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (!candidate || seen.has(candidate)) continue;
    seen.add(candidate);
    const source = normalizeQQInput(candidate);
    if (source) return source;
  }
  throw new PacmanError("No Linux QQ installation was found.", {
    code: "QQ_NOT_FOUND",
    hint: "Install the official Linux QQ package or pass --qq <path> (for example --qq /opt/QQ).",
  });
}

function validateSourceIsClean(source: QQSource): void {
  if (source.packageJson.main?.includes("pacntqq")) {
    throw new PacmanError("The selected QQ installation is already modified by PacmanNTQQ.", {
      code: "QQ_SOURCE_ALREADY_MODIFIED",
      hint: "Choose a clean QQ installation instead.",
    });
  }
}

async function copyQQTree(sourceRoot: string, destination: string): Promise<void> {
  ensureDir(destination, 0o755);
  const cpArgs = [
    "-a",
    "--reflink=auto",
    "--no-preserve=ownership",
    `${sourceRoot.replace(/\/+$/, "")}/.`,
    destination,
  ];
  const result = await new Promise<{ code: number | null; stderr: string }>((resolve) => {
    const child = spawn("cp", cpArgs, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
      if (stderr.length > 16_384) stderr = stderr.slice(-16_384);
    });
    child.on("error", (error) => resolve({ code: 127, stderr: error.message }));
    child.on("close", (code) => resolve({ code, stderr }));
  });

  if (result.code === 0 && isValidQQRoot(destination)) return;

  // Fallback for non-GNU cp implementations or filesystems without reflink.
  try {
    fs.rmSync(destination, { recursive: true, force: true });
    ensureDir(destination, 0o755);
    fs.cpSync(sourceRoot, destination, {
      recursive: true,
      verbatimSymlinks: true,
      preserveTimestamps: true,
      mode: fs.constants.COPYFILE_FICLONE,
    });
  } catch (error) {
    throw new PacmanError(
      `Unable to copy QQ to the managed host: ${error instanceof Error ? error.message : String(error)}`,
      { code: "QQ_COPY_FAILED", cause: error },
    );
  }
  if (!isValidQQRoot(destination)) {
    throw new PacmanError("Copied QQ host failed validation.", {
      code: "QQ_COPY_FAILED",
      cause: result.stderr ? new Error(result.stderr) : undefined,
    });
  }
}

export function runtimeAssetDir(paths: PacmanPaths): string {
  return process.env.PACNTQQ_RUNTIME_DIR
    ? path.resolve(process.env.PACNTQQ_RUNTIME_DIR)
    : path.join(paths.packageRoot, "dist", "runtime");
}

function ensureRuntimeAssets(paths: PacmanPaths): { main: string; preload: string; renderer: string } {
  const dir = runtimeAssetDir(paths);
  const files = {
    main: path.join(dir, "main.cjs"),
    preload: path.join(dir, "preload.cjs"),
    renderer: path.join(dir, "renderer.mjs"),
  };
  for (const [name, file] of Object.entries(files)) {
    if (!fs.existsSync(file)) {
      throw new PacmanError(`Loader asset is missing: ${file}`, {
        code: "LOADER_ASSETS_MISSING",
        hint: `Run \`npm run build\`${name === "main" ? " before initializing" : ""}.`,
      });
    }
  }
  return files;
}

function buildHostConfig(
  paths: PacmanPaths,
  originalMain: string,
  sourcePath: string,
  qqVersion: string,
): HostConfig {
  return {
    schemaVersion: SCHEMA_VERSION,
    dataRoot: paths.root,
    runtimeConfigPath: paths.runtimeConfigFile,
    originalMain,
    qqVersion,
    loaderVersion: projectVersion(),
    sourcePath,
    installedAt: nowIso(),
  };
}

function installLoaderFiles(
  paths: PacmanPaths,
  host: { appDir: string; originalMain: string; sourcePath: string; qqVersion: string },
): void {
  const assets = ensureRuntimeAssets(paths);
  const uiDir = path.join(host.appDir, "pacntqq");
  const loaderDir = path.join(uiDir, "loader");
  ensureDir(loaderDir, 0o755);

  const targets: Array<[string, string, number]> = [
    [assets.main, path.join(loaderDir, "main.cjs"), 0o644],
    [assets.preload, path.join(loaderDir, "preload.cjs"), 0o644],
    [assets.renderer, path.join(loaderDir, "renderer.mjs"), 0o644],
  ];
  for (const [source, destination, mode] of targets) {
    writeFileAtomic(destination, fs.readFileSync(source), { mode });
  }

  const bootstrap = `"use strict";\n// Generated by PacmanNTQQ. Do not edit.\nrequire("./loader/main.cjs");\n`;
  writeFileAtomic(path.join(uiDir, "bootstrap.cjs"), bootstrap, { mode: 0o644 });

  const hostConfigFile = path.join(uiDir, HOST_CONFIG_FILE_NAME);
  writeJsonAtomic(
    hostConfigFile,
    buildHostConfig(paths, host.originalMain, host.sourcePath, host.qqVersion),
    0o644,
  );

  const packageFile = path.join(host.appDir, "package.json");
  let packageJson: Record<string, unknown>;
  try {
    packageJson = JSON.parse(fs.readFileSync(packageFile, "utf8")) as Record<string, unknown>;
  } catch (error) {
    throw new PacmanError(`Unable to read hosted QQ package.json: ${packageFile}`, {
      code: "INVALID_QQ_INSTALL",
      cause: error,
    });
  }
  const targetMain = "./pacntqq/bootstrap.cjs";
  if (packageJson.main !== targetMain) {
    packageJson.main = targetMain;
    writeFileAtomic(packageFile, `${JSON.stringify(packageJson, null, 2)}\n`, { mode: 0o644 });
  }
}

function readHostConfig(paths: PacmanPaths): HostConfig | null {
  if (!fs.existsSync(paths.hostConfigFile)) return null;
  try {
    return readJson<HostConfig>(paths.hostConfigFile);
  } catch {
    return null;
  }
}

export interface InitializeHostOptions {
  qqPath?: string;
  force?: boolean;
}

export interface InitializeHostResult {
  source: QQSource;
  state: PacmanState;
}

export async function initializeHost(
  paths: PacmanPaths,
  options: InitializeHostOptions = {},
): Promise<InitializeHostResult> {
  const source = findQQSource(options.qqPath);
  validateSourceIsClean(source);
  if (isPathInside(paths.root, source.rootDir)) {
    throw new PacmanError("The QQ source must not be inside the PacmanNTQQ data directory.", {
      code: "INVALID_QQ_SOURCE",
    });
  }

  const existing = fs.existsSync(paths.qqDir) || loadState(paths).host;
  if (existing && !options.force) {
    throw new PacmanError(`PacmanNTQQ is already initialized at ${paths.root}.`, {
      code: "ALREADY_INITIALIZED",
      hint: "Use --force to replace the managed QQ copy. Plugin data and settings are preserved.",
    });
  }

  ensureDir(paths.root);
  const suffix = `${process.pid}-${Date.now()}`;
  const backup = path.join(paths.root, `qq.old-${suffix}`);
  const staging = path.join(paths.root, `qq.stage-${suffix}`);
  let movedExisting = false;
  let swapped = false;
  let committed = false;

  try {
    if (fs.existsSync(paths.qqDir)) {
      fs.renameSync(paths.qqDir, backup);
      movedExisting = true;
    }
    await copyQQTree(source.rootDir, staging);

    const stagedPackage = JSON.parse(
      fs.readFileSync(path.join(staging, "resources", "app", "package.json"), "utf8"),
    ) as { version?: string; productName?: string };
    const originalMain = source.packageJson.main!;
    installLoaderFiles(paths, {
      appDir: path.join(staging, "resources", "app"),
      originalMain,
      sourcePath: source.rootDir,
      qqVersion: stagedPackage.version ?? source.packageJson.version ?? "unknown",
    });

    fs.renameSync(staging, paths.qqDir);
    swapped = true;

    const state = loadState(paths);
    const host: HostState = {
      qqVersion: stagedPackage.version ?? source.packageJson.version ?? "unknown",
      productName: stagedPackage.productName ?? source.packageJson.productName ?? "QQ",
      sourcePath: source.rootDir,
      originalMain,
      installedAt: nowIso(),
      loaderVersion: projectVersion(),
    };
    state.host = host;
    state.initializedAt = state.initializedAt || nowIso();
    saveState(paths, state);
    committed = true;

    if (movedExisting) {
      try {
        fs.rmSync(backup, { recursive: true, force: true });
      } catch {
        // The new host is committed; a leftover backup is not fatal.
      }
    }
    return { source, state };
  } catch (error) {
    fs.rmSync(staging, { recursive: true, force: true });
    if (!committed) {
      if (swapped) {
        try {
          fs.rmSync(paths.qqDir, { recursive: true, force: true });
        } catch {
          // Best effort before restoring the backup.
        }
      }
      if (movedExisting && !fs.existsSync(paths.qqDir) && fs.existsSync(backup)) {
        try {
          fs.renameSync(backup, paths.qqDir);
        } catch {
          // Leave the backup in place if restoration fails.
        }
      }
    }
    throw error;
  }
}

/**
 * Re-copies the bundled loader into the managed QQ copy, repairs the package
 * entrypoint, and refreshes host.json. Safe to call before every launch.
 */
export function refreshLoader(paths: PacmanPaths): HostState {
  const state = loadState(paths);
  if (!state.host) {
    throw new PacmanError("PacmanNTQQ has not been initialized.", {
      code: "NOT_INITIALIZED",
      hint: "Run `pacntqq init --qq /opt/QQ`.",
    });
  }
  if (!isValidQQRoot(paths.qqDir)) {
    throw new PacmanError(`Managed QQ copy is missing or incomplete: ${paths.qqDir}`, {
      code: "HOST_MISSING",
      hint: "Run `pacntqq init --force` to rebuild the managed host.",
    });
  }
  const hostConfig = readHostConfig(paths);
  const originalMain = hostConfig?.originalMain ?? state.host.originalMain;
  installLoaderFiles(paths, {
    appDir: paths.hostAppDir,
    originalMain,
    sourcePath: state.host.sourcePath,
    qqVersion: state.host.qqVersion,
  });
  state.host.originalMain = originalMain;
  state.host.loaderVersion = projectVersion();
  saveState(paths, state);
  return state.host;
}

export function readManagedHostConfig(paths: PacmanPaths): HostConfig {
  const config = readHostConfig(paths);
  if (!config) {
    throw new PacmanError(`Host config missing: ${paths.hostConfigFile}`, {
      code: "HOST_CONFIG_MISSING",
      hint: "Run `pacntqq init --force`.",
    });
  }
  return config;
}

export function guardSource(paths: PacmanPaths): string {
  return path.join(paths.packageRoot, "native", "guard.c");
}

export interface GuardCompileResult {
  ok: boolean;
  output?: string;
  compiler?: string;
}

function guardHashFile(paths: PacmanPaths): string {
  return path.join(paths.guardDir, "source.sha256");
}

export function guardSourceHash(paths: PacmanPaths): string | null {
  try {
    const source = fs.readFileSync(guardSource(paths));
    return crypto.createHash("sha256").update(source).digest("hex");
  } catch {
    return null;
  }
}

export function privacyGuardIsCurrent(paths: PacmanPaths): boolean {
  if (!hasPrivacyGuard(paths)) return false;
  try {
    const expected = guardSourceHash(paths);
    if (!expected) return false;
    return fs.readFileSync(guardHashFile(paths), "utf8").trim() === expected;
  } catch {
    return false;
  }
}

export function compilePrivacyGuard(paths: PacmanPaths): GuardCompileResult {
  const source = guardSource(paths);
  if (!fs.existsSync(source)) {
    return { ok: false, output: `Guard source not found: ${source}` };
  }
  ensureDir(paths.guardDir, 0o700);
  const compiler = process.env.CC || "cc";
  const tmp = `${paths.guardLib}.tmp-${process.pid}`;
  const result = spawnSync(
    compiler,
    [
      "-shared",
      "-fPIC",
      "-O2",
      "-pthread",
      "-Wall",
      "-Wextra",
      "-o",
      tmp,
      source,
      "-ldl",
    ],
    { encoding: "utf8", timeout: 60_000 },
  );
  if (result.error) {
    return { ok: false, output: result.error.message, compiler };
  }
  if (result.status !== 0) {
    fs.rmSync(tmp, { force: true });
    return {
      ok: false,
      output: `${result.stderr || result.stdout || `exit ${result.status}`}`.trim(),
      compiler,
    };
  }
  fs.renameSync(tmp, paths.guardLib);
  try {
    fs.chmodSync(paths.guardLib, 0o755);
  } catch {
    // Not required for LD_PRELOAD.
  }
  try {
    const hash = guardSourceHash(paths);
    if (hash) writeFileAtomic(guardHashFile(paths), `${hash}\n`, { mode: 0o600 });
  } catch {
    // A missing hash simply forces a rebuild on the next run.
  }
  return { ok: true, compiler };
}

export function hasPrivacyGuard(paths: PacmanPaths): boolean {
  try {
    return fs.statSync(paths.guardLib).size > 0;
  } catch {
    return false;
  }
}

export function qqVersionFromHost(paths: PacmanPaths): string | null {
  const state = loadState(paths);
  return state.host?.qqVersion ?? null;
}
