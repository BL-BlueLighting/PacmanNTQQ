import type { Command } from "commander";
import { getPaths, type PacmanPaths } from "../core/paths.js";
import { loadState } from "../core/state.js";
import { isAlive, readJsonIfExists } from "../core/util.js";
import { PacmanError } from "../core/errors.js";

export interface GlobalOptions {
  root?: string;
  yes?: boolean;
  json?: boolean;
}

export interface CommandContext {
  paths: PacmanPaths;
  global: GlobalOptions;
}

export function commandContext(command: Command): CommandContext {
  const options = command.optsWithGlobals() as GlobalOptions;
  return {
    paths: getPaths(options.root),
    global: {
      ...(options.root ? { root: options.root } : {}),
      yes: Boolean(options.yes),
      json: Boolean(options.json),
    },
  };
}

export function assertInitialized(paths: PacmanPaths): void {
  const state = loadState(paths);
  if (!state.host) {
    throw new PacmanError("PacmanNTQQ has not been initialized.", {
      code: "NOT_INITIALIZED",
      hint: "Run `pacntqq init --qq /opt/QQ` first.",
    });
  }
}

export function launchIsRunning(paths: PacmanPaths): { running: boolean; pid?: number; qqPid?: number } {
  const lock = readJsonIfExists<{ pid?: number; qqPid?: number }>(paths.launchLockFile);
  if (!lock || typeof lock.pid !== "number" || !isAlive(lock.pid)) return { running: false };
  return {
    running: true,
    pid: lock.pid,
    ...(typeof lock.qqPid === "number" ? { qqPid: lock.qqPid } : {}),
  };
}

export function guardRunning(paths: PacmanPaths, action: string, force = false): void {
  const running = launchIsRunning(paths);
  if (running.running && !force) {
    throw new PacmanError(
      `Cannot ${action} while the managed QQ is running (pacntqq pid ${running.pid}).`,
      { code: "QQ_RUNNING", hint: "Close QQ first, or pass --force." },
    );
  }
}
