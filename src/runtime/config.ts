import fs from "node:fs";
import path from "node:path";
import type { HostConfig, RuntimeConfig } from "../shared/types.js";
import { HOST_CONFIG_FILE_NAME, RUNTIME_CONFIG_FILE_NAME } from "../shared/constants.js";
import { isPathInside } from "../core/util.js";

export interface LoadedRuntime {
  loaderDir: string;
  hostConfigPath: string;
  host: HostConfig;
  runtime: RuntimeConfig | null;
  runtimeError: string | null;
}

export function loaderDirectory(): string {
  return __dirname;
}

export function readJsonFile<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, "utf8")) as T;
}

export function loadRuntime(): LoadedRuntime {
  const loaderDir = loaderDirectory();
  const hostConfigPath = path.resolve(loaderDir, "..", HOST_CONFIG_FILE_NAME);
  const host = readJsonFile<HostConfig>(hostConfigPath);
  if (!host || typeof host.dataRoot !== "string" || typeof host.originalMain !== "string") {
    throw new Error(`Invalid PacmanNTQQ host config: ${hostConfigPath}`);
  }
  const runtimeFile = host.runtimeConfigPath ||
    path.join(host.dataRoot, "run", RUNTIME_CONFIG_FILE_NAME);
  let runtime: RuntimeConfig | null = null;
  let runtimeError: string | null = null;
  try {
    runtime = readJsonFile<RuntimeConfig>(runtimeFile);
    if (
      !runtime ||
      runtime.schemaVersion !== 1 ||
      runtime.dataRoot !== host.dataRoot ||
      !Array.isArray(runtime.plugins)
    ) {
      throw new Error("Runtime configuration is incomplete or belongs to another data root.");
    }
  } catch (error) {
    runtime = null;
    runtimeError = error instanceof Error ? error.message : String(error);
  }
  return { loaderDir, hostConfigPath, host, runtime, runtimeError };
}

export function originalMainPath(host: HostConfig): string {
  const appDir = path.resolve(loaderDirectory(), "..", "..");
  const original = path.resolve(appDir, host.originalMain);
  if (!isPathInside(appDir, original)) {
    throw new Error("Host config originalMain escapes the hosted QQ application directory.");
  }
  return original;
}
