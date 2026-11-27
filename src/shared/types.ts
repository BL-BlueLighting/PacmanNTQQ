/**
 * Shared data shapes used by the CLI, the loader and plugin authors.
 * Keep this file free of Node and Electron imports: it is bundled into the
 * renderer as type-only information.
 */

export interface PluginIndexEntry {
  Name: string;
  Version: string;
  Description: string;
  Author: string;
  RepoLink: string;
  /** Optional git branch/tag/commit override. */
  Ref?: string;
  /** Optional subdirectory inside the repository that contains manifest.json. */
  Path?: string;
  Homepage?: string;
  License?: string;
}

export type PluginIndex = Record<string, PluginIndexEntry>;

export interface PluginManifest {
  apiVersion?: string;
  slug: string;
  name: string;
  version: string;
  description?: string;
  author?: string | { name?: string; email?: string; url?: string };
  platform?: string[];
  dependencies?: string[];
  optionalDependencies?: string[];
  injects?: {
    main?: string;
    preload?: string;
    renderer?: string;
  };
  /** Relative directory that may be served through the pacntqq:// scheme. */
  web?: {
    root?: string;
  };
  /** Informational only. Plugins always run with the user's privileges. */
  permissions?: string[];
  [key: string]: unknown;
}

export interface SourceConfig {
  id: string;
  name: string;
  /** A JSON URL, a local file path, or "builtin". */
  location: string;
}

export interface PrivacyConfig {
  /** Load the native file-access guard. Defaults to true. */
  monitor: boolean;
  /** Deny violating reads in addition to reporting them. Defaults to true. */
  block: boolean;
  /** Quit QQ after a violation. Defaults to true. */
  exitOnViolation: boolean;
  /**
   * Opt-in exceptions below the real user home. Every entry must be an
   * absolute path. Keep this list as small as possible.
   */
  allowedPaths: string[];
}

export interface PacmanConfig {
  schemaVersion: 1;
  qqSource?: string;
  privacy: PrivacyConfig;
  launch: {
    extraArgs: string[];
    env: Record<string, string>;
    disableCrashReporter: boolean;
    stripDebugFlags: boolean;
  };
  sources: SourceConfig[];
}

export interface HostState {
  qqVersion: string;
  productName: string;
  sourcePath: string;
  originalMain: string;
  installedAt: string;
  loaderVersion: string;
}

export interface InstalledPlugin {
  slug: string;
  name: string;
  version: string;
  description: string;
  author: string;
  repo: string;
  source: string;
  ref: string | null;
  branch?: string | null;
  /** Relative directory containing manifest.json when installed from a monorepo. */
  subdir?: string;
  commit: string;
  installedAt: string;
  updatedAt?: string;
  enabled: boolean;
  manifest: PluginManifest;
  localSnapshot?: boolean;
}

export interface PacmanState {
  schemaVersion: 1;
  initializedAt: string;
  host: HostState | null;
  plugins: Record<string, InstalledPlugin>;
}

/** Pointers written into the copied QQ installation. */
export interface HostConfig {
  schemaVersion: 1;
  dataRoot: string;
  runtimeConfigPath: string;
  originalMain: string;
  qqVersion: string;
  loaderVersion: string;
  sourcePath: string;
  installedAt: string;
}

export interface RuntimePlugin {
  slug: string;
  name: string;
  version: string;
  manifest: PluginManifest;
  /** Absolute plugin directory. */
  path: string;
  /** Absolute per-plugin data directory. */
  dataPath: string;
  injects: {
    main: string | null;
    preload: string | null;
    renderer: string | null;
  };
}

export interface RuntimePrivacyConfig {
  monitor: boolean;
  block: boolean;
  exitOnViolation: boolean;
  realUserHome: string;
  allowedPaths: string[];
  eventLog: string;
}

export interface RuntimeConfig {
  schemaVersion: 1;
  apiVersion: string;
  loaderVersion: string;
  generatedAt: string;
  launchId: string;
  appDir: string;
  dataRoot: string;
  loaderRoot: string;
  scheme: string;
  qqVersion: string;
  originalMain: string;
  privacyLockFile: string;
  privacy: RuntimePrivacyConfig;
  launch: {
    disableCrashReporter: boolean;
    stripDebugFlags: boolean;
  };
  plugins: RuntimePlugin[];
}

export interface RendererPluginInfo {
  slug: string;
  name: string;
  version: string;
  description: string;
  author: string;
  manifest: PluginManifest;
  entryUrl: string | null;
  baseUrl: string;
}

export interface RendererBootConfig {
  apiVersion: string;
  version: string;
  plugins: RendererPluginInfo[];
}

export interface PreloadBootstrapPlugin {
  slug: string;
  name: string;
  version: string;
  manifest: PluginManifest;
  path: string;
  dataPath: string;
  preload: string;
}

export interface PreloadBootstrapConfig {
  apiVersion: string;
  loaderVersion: string;
  scheme: string;
  paths: {
    root: string;
    loader: string;
    app: string;
    qq: string;
  };
  rendererConfig: RendererBootConfig;
  rendererUrl: string;
  plugins: PreloadBootstrapPlugin[];
  privacyLocked: boolean;
}

export interface PrivacyEvent {
  t: "ready" | "read" | "error" | string;
  pid?: number;
  path?: string;
  call?: string;
  blocked?: boolean;
  version?: number;
  message?: string;
}

export interface PrivacyLock {
  schemaVersion: 1;
  createdAt: string;
  source: "runtime";
  event: PrivacyEvent;
  eventLog: string;
  qqPid: number;
  message: string;
}

export interface SourceCacheMeta {
  sourceId: string;
  location: string;
  fetchedAt: string;
  count: number;
  etag?: string;
  lastModified?: string;
  stale?: boolean;
}

export interface MergedIndexEntry extends PluginIndexEntry {
  sourceId: string;
  sourceName: string;
  sourceLocation: string;
  slug: string;
}

export interface IndexWarning {
  sourceId: string;
  message: string;
}

export interface MergedIndex {
  entries: Map<string, MergedIndexEntry>;
  warnings: IndexWarning[];
}

export type PluginLogLevel = "debug" | "info" | "warn" | "error";

export interface Logger {
  debug(...args: unknown[]): void;
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

export interface JsonConfigStore<T = Record<string, unknown>> {
  get(): T;
  set(value: T): void;
  patch(value: Partial<T>): T;
  path: string;
}

export interface NormalizedManifest {
  apiVersion: string;
  slug: string;
  name: string;
  version: string;
  description: string;
  author: string;
  platform: string[];
  dependencies: string[];
  optionalDependencies: string[];
  injects: {
    main: string | null;
    preload: string | null;
    renderer: string | null;
  };
  webRoot: string | null;
  raw: PluginManifest;
}
