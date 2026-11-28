import fs from "node:fs";
import path from "node:path";
import type { PacmanConfig, SourceConfig } from "../shared/types.js";
import { PacmanError } from "./errors.js";
import { defaultConfig, officialIndexLocation, type PacmanPaths } from "./paths.js";
import { readJsonIfExists, writeJsonAtomic } from "./util.js";

function stringArray(value: unknown, fallback: string[]): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : fallback;
}

function envObject(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const output: Record<string, string> = {};
  for (const [key, val] of Object.entries(value)) {
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) && typeof val === "string") output[key] = val;
  }
  return output;
}

function normalizeSource(raw: unknown, index: number): SourceConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const id = typeof value.id === "string" ? value.id.trim() : "";
  const name = typeof value.name === "string" ? value.name.trim() : "";
  const location = typeof value.location === "string" ? value.location.trim() : "";
  if (!id || !name || !location) return null;
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id)) return null;
  return { id: id || `source-${index}`, name, location };
}

export function normalizeConfig(raw: unknown): PacmanConfig {
  const defaults = defaultConfig();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return defaults;
  const value = raw as Record<string, unknown>;
  const privacy = value.privacy && typeof value.privacy === "object"
    ? value.privacy as Record<string, unknown>
    : {};
  const launch = value.launch && typeof value.launch === "object"
    ? value.launch as Record<string, unknown>
    : {};

  const allowedPaths = stringArray(privacy.allowedPaths, [])
    .map((item) => path.resolve(item))
    .filter((item) => item !== "/" && path.isAbsolute(item));

  const sources = Array.isArray(value.sources)
    ? value.sources
      .map((source, index) => normalizeSource(source, index))
      .filter((source): source is SourceConfig => source !== null)
    : defaults.sources;

  const uniqueSources = new Map<string, SourceConfig>();
  for (const source of sources) {
    const normalizedSource = source.id === "official" && source.location === "builtin"
      ? { ...source, location: officialIndexLocation() }
      : source;
    if (!uniqueSources.has(normalizedSource.id)) uniqueSources.set(normalizedSource.id, normalizedSource);
  }
  if (!uniqueSources.has("official") && !uniqueSources.size) {
    uniqueSources.set("official", defaults.sources[0]!);
  }

  return {
    schemaVersion: 1,
    ...(typeof value.qqSource === "string" && value.qqSource.trim()
      ? { qqSource: path.resolve(value.qqSource.trim()) }
      : {}),
    privacy: {
      monitor: typeof privacy.monitor === "boolean" ? privacy.monitor : true,
      block: typeof privacy.block === "boolean" ? privacy.block : true,
      exitOnViolation: typeof privacy.exitOnViolation === "boolean" ? privacy.exitOnViolation : true,
      allowedPaths: [...new Set(allowedPaths)],
    },
    launch: {
      extraArgs: stringArray(launch.extraArgs, []),
      env: envObject(launch.env),
      disableCrashReporter: typeof launch.disableCrashReporter === "boolean"
        ? launch.disableCrashReporter
        : true,
      stripDebugFlags: typeof launch.stripDebugFlags === "boolean" ? launch.stripDebugFlags : true,
    },
    sources: [...uniqueSources.values()],
  };
}

export function loadConfig(paths: PacmanPaths, options: { create?: boolean } = {}): PacmanConfig {
  const raw = readJsonIfExists<unknown>(paths.configFile);
  if (raw === null) {
    const config = defaultConfig();
    if (options.create) writeJsonAtomic(paths.configFile, config);
    return config;
  }
  return normalizeConfig(raw);
}

export function saveConfig(paths: PacmanPaths, config: PacmanConfig): void {
  writeJsonAtomic(paths.configFile, normalizeConfig(config));
}

export function addSource(paths: PacmanPaths, source: SourceConfig): PacmanConfig {
  const config = loadConfig(paths, { create: true });
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(source.id)) {
    throw new PacmanError(`Invalid source id: ${source.id}`, { code: "INVALID_SOURCE" });
  }
  if (config.sources.some((item) => item.id === source.id)) {
    throw new PacmanError(`Source "${source.id}" already exists.`, { code: "SOURCE_EXISTS" });
  }
  config.sources.push(source);
  saveConfig(paths, config);
  return config;
}

export function removeSource(paths: PacmanPaths, id: string): PacmanConfig {
  const config = loadConfig(paths, { create: true });
  const next = config.sources.filter((source) => source.id !== id);
  if (next.length === config.sources.length) {
    throw new PacmanError(`Source "${id}" does not exist.`, { code: "SOURCE_NOT_FOUND" });
  }
  config.sources = next;
  saveConfig(paths, config);
  const cacheFile = path.join(paths.sourcesCacheDir, `${id}.json`);
  fs.rmSync(cacheFile, { force: true });
  return config;
}
