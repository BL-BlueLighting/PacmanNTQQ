import type { HostState, InstalledPlugin, PacmanState } from "../shared/types.js";
import { SCHEMA_VERSION } from "../shared/constants.js";
import { PacmanError } from "./errors.js";
import type { PacmanPaths } from "./paths.js";
import { nowIso, readJsonIfExists, writeJsonAtomic } from "./util.js";

export function emptyState(): PacmanState {
  return {
    schemaVersion: SCHEMA_VERSION,
    initializedAt: nowIso(),
    host: null,
    plugins: {},
  };
}

export function loadState(paths: PacmanPaths): PacmanState {
  const raw = readJsonIfExists<PacmanState>(paths.stateFile);
  if (!raw) return emptyState();
  if (raw.schemaVersion !== SCHEMA_VERSION || typeof raw.plugins !== "object" || raw.plugins === null) {
    throw new PacmanError(`Unsupported or corrupt state file: ${paths.stateFile}`, {
      code: "INVALID_STATE",
    });
  }
  return raw;
}

export function saveState(paths: PacmanPaths, state: PacmanState): void {
  writeJsonAtomic(paths.stateFile, state);
}

export function setHost(paths: PacmanPaths, host: HostState): PacmanState {
  const state = loadState(paths);
  state.host = host;
  saveState(paths, state);
  return state;
}

export function getPlugin(paths: PacmanPaths, slug: string): InstalledPlugin {
  const state = loadState(paths);
  const plugin = state.plugins[slug];
  if (!plugin) {
    throw new PacmanError(`Plugin "${slug}" is not installed.`, {
      code: "PLUGIN_NOT_INSTALLED",
      hint: "Run `pacntqq search` or `pacntqq sync` to find plugins.",
    });
  }
  return plugin;
}

export function setPluginEnabled(paths: PacmanPaths, slug: string, enabled: boolean): InstalledPlugin {
  const state = loadState(paths);
  const plugin = state.plugins[slug];
  if (!plugin) {
    throw new PacmanError(`Plugin "${slug}" is not installed.`, { code: "PLUGIN_NOT_INSTALLED" });
  }
  plugin.enabled = enabled;
  saveState(paths, state);
  return plugin;
}

export function removePluginFromState(paths: PacmanPaths, slug: string): void {
  const state = loadState(paths);
  delete state.plugins[slug];
  saveState(paths, state);
}

export function enabledPlugins(state: PacmanState): InstalledPlugin[] {
  return Object.values(state.plugins).filter((plugin) => plugin.enabled);
}
