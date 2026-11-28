import fs from "node:fs";
import path from "node:path";
import type {
  InstalledPlugin,
  MergedIndexEntry,
  NormalizedManifest,
  PacmanState,
  PluginManifest,
} from "../shared/types.js";
import { PacmanError } from "./errors.js";
import type { PacmanPaths } from "./paths.js";
import {
  validateInjectionFiles,
  readManifest,
} from "./manifest.js";
import { resolveRepoLink } from "./sources.js";
import {
  checkout,
  clone,
  currentBranch,
  currentCommit,
  fetchAll,
  git,
  hasGitRepository,
  initSnapshot,
  pickTag,
  remoteDefaultBranch,
  resolveCommit,
} from "./git.js";
import { loadState, saveState } from "./state.js";
import {
  assertPathInside,
  ensureDir,
  nowIso,
  readJsonIfExists,
  resolveInside,
  safeSlug,
  writeFileAtomic,
} from "./util.js";

export interface IndexInstallTarget {
  kind: "index";
  entry: MergedIndexEntry;
}

export interface RepoInstallTarget {
  kind: "repo";
  repo: string;
  source?: string;
  subdir?: string;
  expectedSlug?: string;
  displayName?: string;
  description?: string;
  author?: string;
  homepage?: string;
  allowLocalSnapshot?: boolean;
}

export type InstallTarget = IndexInstallTarget | RepoInstallTarget;

export interface InstallOptions {
  ref?: string;
  /** Testing and advanced use: permit a plain directory to become a git snapshot. */
  allowLocalSnapshot?: boolean;
}

export interface InstallResult {
  plugin: InstalledPlugin;
  warnings: string[];
}

export interface UpdateOptions {
  entry?: MergedIndexEntry;
  force?: boolean;
}

export interface UpdateResult {
  plugin: InstalledPlugin;
  warnings: string[];
  previousVersion: string;
}

export interface RemoveResult {
  plugin: InstalledPlugin;
  dependents: string[];
  dataRemoved: boolean;
}

export function pluginInstallDir(paths: PacmanPaths, slug: string): string {
  return path.join(paths.pluginsDir, safeSlug(slug));
}

export function pluginDataDir(paths: PacmanPaths, slug: string): string {
  return path.join(paths.pluginDataDir, safeSlug(slug));
}

export function pluginManifestDir(paths: PacmanPaths, plugin: InstalledPlugin): string {
  const repoDir = pluginInstallDir(paths, plugin.slug);
  if (!plugin.subdir) return repoDir;
  const manifestDir = path.resolve(repoDir, plugin.subdir);
  assertPathInside(repoDir, manifestDir, "plugin subdirectory");
  return manifestDir;
}

export function installedManifest(manifest: NormalizedManifest): PluginManifest {
  return {
    ...manifest.raw,
    apiVersion: manifest.apiVersion,
    slug: manifest.slug,
    name: manifest.name,
    version: manifest.version,
    description: manifest.description,
    author: manifest.author,
    platform: manifest.platform,
    dependencies: manifest.dependencies,
    ...(manifest.optionalDependencies.length
      ? { optionalDependencies: manifest.optionalDependencies }
      : {}),
    injects: {
      ...(manifest.injects.main ? { main: manifest.injects.main } : {}),
      ...(manifest.injects.preload ? { preload: manifest.injects.preload } : {}),
      ...(manifest.injects.renderer ? { renderer: manifest.injects.renderer } : {}),
    },
    ...(manifest.webRoot ? { web: { root: manifest.webRoot } } : {}),
  };
}

function isLikelyRepoSelector(selector: string): boolean {
  return (
    fs.existsSync(selector) ||
    /^[a-z][a-z0-9+.-]*:\/\//i.test(selector) ||
    /^[^/@\s]+@[^:\s]+:.+/.test(selector) ||
    selector.startsWith(".")
  );
}

function inferNameFromRepo(repo: string): string {
  const value = repo.replace(/\/+$/, "").replace(/\.git$/i, "");
  const candidate = path.basename(value).replace(/[^A-Za-z0-9._-]/g, "-");
  return /^[A-Za-z0-9]/.test(candidate) ? candidate : "plugin";
}

function copyLocalSnapshot(source: string, destination: string): void {
  fs.cpSync(source, destination, {
    recursive: true,
    dereference: false,
    verbatimSymlinks: true,
    filter: (sourcePath) => path.basename(sourcePath) !== ".git",
  });
}

function validatePluginTree(manifestDir: string, manifest: NormalizedManifest): void {
  validateInjectionFiles(manifestDir, manifest);
  if (manifest.webRoot) {
    const webDir = path.resolve(manifestDir, manifest.webRoot);
    assertPathInside(manifestDir, webDir, "web root");
    if (!fs.existsSync(webDir) || !fs.statSync(webDir).isDirectory()) {
      throw new PacmanError(`Plugin web root does not exist: ${manifest.webRoot}`, {
        code: "MISSING_WEB_ROOT",
      });
    }
  }
}

function resolveSubdir(base: string, subdir: string | undefined): string {
  if (!subdir) return base;
  const resolved = path.resolve(base, subdir);
  assertPathInside(base, resolved, "index Path");
  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolved);
  } catch {
    throw new PacmanError(`Plugin subdirectory does not exist: ${subdir}`, { code: "MISSING_SUBDIR" });
  }
  if (!stat.isDirectory()) {
    throw new PacmanError(`Plugin subdirectory is not a directory: ${subdir}`, { code: "MISSING_SUBDIR" });
  }
  return resolved;
}

async function checkoutRequested(
  repoDir: string,
  options: {
    requestedRef?: string;
    version?: string;
    isLocalSnapshot?: boolean;
  },
): Promise<{ selectedRef: string | null; warnings: string[] }> {
  const warnings: string[] = [];
  if (options.requestedRef) {
    const commit = await resolveCommit(repoDir, options.requestedRef);
    if (!commit) {
      throw new PacmanError(`Git ref "${options.requestedRef}" does not exist in the plugin repository.`, {
        code: "GIT_REF_NOT_FOUND",
      });
    }
    await checkout(repoDir, options.requestedRef);
    return { selectedRef: options.requestedRef, warnings };
  }

  if (options.version && !options.isLocalSnapshot) {
    const tag = await pickTag(repoDir, options.version);
    if (tag) {
      await checkout(repoDir, tag);
      return { selectedRef: tag, warnings };
    }
    warnings.push(
      `No git tag found for version ${options.version}; installed the repository HEAD instead.`,
    );
  }
  return { selectedRef: null, warnings };
}

export async function installPlugin(
  paths: PacmanPaths,
  target: InstallTarget,
  options: InstallOptions = {},
): Promise<InstallResult> {
  const state = loadState(paths);
  const warnings: string[] = [];
  let repo: string;
  let source: string;
  let subdir: string | undefined;
  let expectedSlug: string | undefined;
  let targetVersion: string | undefined;
  let fallbackName: string | undefined;
  let fallbackDescription: string | undefined;
  let fallbackAuthor: string | undefined;
  let requestedRef: string | undefined;
  let localSnapshot = false;
  let localSourcePath: string | null = null;

  if (target.kind === "index") {
    repo = resolveRepoLink(target.entry);
    source = target.entry.sourceId;
    subdir = target.entry.Path;
    expectedSlug = target.entry.slug;
    targetVersion = target.entry.Version;
    fallbackName = target.entry.Name;
    fallbackDescription = target.entry.Description;
    fallbackAuthor = target.entry.Author;
    requestedRef = options.ref ?? target.entry.Ref;
  } else {
    const expanded = repoLooksLocal(target.repo) ? path.resolve(target.repo) : target.repo;
    repo = expanded;
    source = target.source ?? "direct";
    subdir = target.subdir;
    expectedSlug = target.expectedSlug;
    fallbackName = target.displayName;
    fallbackDescription = target.description;
    fallbackAuthor = target.author;
    requestedRef = options.ref;
  }
  if (repoLooksLocal(repo) && fs.existsSync(repo)) localSourcePath = repo;

  ensureDir(paths.pluginsDir);
  ensureDir(paths.tmpDir);
  const stage = fs.mkdtempSync(path.join(paths.tmpDir, "install-"));
  let finalDir: string | null = null;

  try {
    if (localSourcePath) {
      let stat: fs.Stats;
      try {
        stat = fs.statSync(localSourcePath);
      } catch {
        throw new PacmanError(`Local plugin path does not exist: ${localSourcePath}`, {
          code: "LOCAL_PLUGIN_NOT_FOUND",
        });
      }
      if (!stat.isDirectory()) {
        throw new PacmanError(`Local plugin path is not a directory: ${localSourcePath}`, {
          code: "LOCAL_PLUGIN_NOT_FOUND",
        });
      }
      if (await hasGitRepository(localSourcePath)) {
        await clone(localSourcePath, stage);
        source = source === "direct" ? "local" : source;
      } else {
        if (options.allowLocalSnapshot === false) {
          throw new PacmanError("Local plugin is not a git repository.", {
            code: "LOCAL_NOT_GIT",
            hint: "Initialize a git repository or allow a local snapshot.",
          });
        }
        copyLocalSnapshot(localSourcePath, stage);
        await initSnapshot(stage);
        localSnapshot = true;
        source = source === "direct" ? "local" : source;
      }
    } else {
      await clone(repo, stage);
    }

    const chosen = await checkoutRequested(stage, {
      requestedRef,
      version: targetVersion,
      isLocalSnapshot: localSnapshot,
    });
    warnings.push(...chosen.warnings);

    const manifestBase = resolveSubdir(stage, subdir);
    const normalized = readManifest(manifestBase, {
      slug: expectedSlug ?? safeSlug(inferNameFromRepo(repo)),
      version: targetVersion,
      name: fallbackName,
      description: fallbackDescription,
      author: fallbackAuthor,
    });

    if (expectedSlug && normalized.slug !== expectedSlug) {
      throw new PacmanError(
        `Repository manifest slug "${normalized.slug}" does not match index name "${expectedSlug}".`,
        { code: "SLUG_MISMATCH" },
      );
    }
    if (targetVersion && normalized.version !== targetVersion) {
      warnings.push(
        `Index version ${targetVersion} differs from manifest version ${normalized.version}.`,
      );
    }
    validatePluginTree(manifestBase, normalized);
    finalDir = pluginInstallDir(paths, normalized.slug);

    if (Object.hasOwn(state.plugins, normalized.slug)) {
      throw new PacmanError(
        `Plugin "${normalized.slug}" is already installed. Use \`pacntqq update ${normalized.slug}\`.`,
        { code: "PLUGIN_ALREADY_INSTALLED" },
      );
    }
    if (fs.existsSync(finalDir)) {
      throw new PacmanError(
        `Plugin directory already exists without state: ${finalDir}`,
        { code: "PLUGIN_DIR_EXISTS", hint: "Remove it manually if it is a leftover install." },
      );
    }

    const commit = await currentCommit(stage);
    const branch = (await currentBranch(stage)) ?? (await remoteDefaultBranch(stage));
    const installed: InstalledPlugin = {
      slug: normalized.slug,
      name: normalized.name,
      version: normalized.version,
      description: normalized.description,
      author: normalized.author,
      repo,
      source,
      ref: chosen.selectedRef,
      branch,
      ...(subdir ? { subdir } : {}),
      commit,
      installedAt: nowIso(),
      enabled: false,
      manifest: installedManifest(normalized),
      ...(localSnapshot ? { localSnapshot: true } : {}),
    };

    fs.renameSync(stage, finalDir);
    ensureDir(pluginDataDir(paths, normalized.slug), 0o700);
    state.plugins[normalized.slug] = installed;
    saveState(paths, state);
    finalDir = null;

    return { plugin: installed, warnings };
  } catch (error) {
    if (finalDir) {
      // This directory was created by this invocation and not committed.
      fs.rmSync(finalDir, { recursive: true, force: true });
    }
    throw error;
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

export async function resolveDirectTarget(
  selector: string,
): Promise<{ target: InstallTarget }> {
  if (!isLikelyRepoSelector(selector)) {
    throw new PacmanError(`"${selector}" is not installed in any configured source.`);
  }
  if (fs.existsSync(selector)) {
    const absolute = path.resolve(selector);
    if (!fs.statSync(absolute).isDirectory()) {
      throw new PacmanError(`Plugin path is not a directory: ${absolute}`);
    }
    return {
      target: {
        kind: "repo",
        repo: absolute,
        source: "local",
        expectedSlug: undefined,
      },
    };
  }
  if (!/^([a-z][a-z0-9+.-]*:\/\/|[^/@\s]+@[^:\s]+:)/i.test(selector)) {
    throw new PacmanError(`Unknown plugin or repository: ${selector}`, {
      code: "PLUGIN_NOT_FOUND",
      hint: "Run `pacntqq sync` and try again, or pass a git URL/path.",
    });
  }
  return {
    target: { kind: "repo", repo: selector, source: "direct" },
  };
}

function repoLooksLocal(repo: string): boolean {
  return fs.existsSync(repo) || path.isAbsolute(repo);
}

export async function updatePlugin(
  paths: PacmanPaths,
  slug: string,
  options: UpdateOptions = {},
): Promise<UpdateResult> {
  const state = loadState(paths);
  const plugin = state.plugins[slug];
  if (!plugin) {
    throw new PacmanError(`Plugin "${slug}" is not installed.`, { code: "PLUGIN_NOT_INSTALLED" });
  }
  if (plugin.localSnapshot) {
    throw new PacmanError(
      `Plugin "${slug}" was installed from a non-git local snapshot and cannot be updated in place.`,
      { code: "LOCAL_SNAPSHOT_UPDATE", hint: `Remove it and install the local plugin again.` },
    );
  }
  const repoDir = pluginInstallDir(paths, slug);
  if (!(await hasGitRepository(repoDir))) {
    throw new PacmanError(`Plugin directory is not a git checkout: ${repoDir}`, {
      code: "NOT_GIT_REPO",
    });
  }

  const status = await git(["status", "--porcelain"], { cwd: repoDir, timeoutMs: 10_000 });
  if (status.stdout.trim() && !options.force) {
    throw new PacmanError(
      `Plugin "${slug}" has local changes. Refusing to overwrite them.`,
      { code: "DIRTY_PLUGIN", hint: "Commit or discard the changes, or use --force." },
    );
  }

  const warnings: string[] = [];
  const previousCommit = await currentCommit(repoDir);
  const previousVersion = plugin.version;
  await fetchAll(repoDir);
  const entry = options.entry;
  let selectedRef: string | null = null;
  let targetCommit: string | null = null;

  if (entry?.Ref) {
    // A branch ref such as "main" must be resolved against the freshly
    // fetched remote, not the stale local branch created at install time.
    targetCommit = await resolveCommit(repoDir, `origin/${entry.Ref}`)
      ?? await resolveCommit(repoDir, entry.Ref);
    if (!targetCommit) {
      throw new PacmanError(`Index ref "${entry.Ref}" does not exist for plugin "${slug}".`);
    }
    selectedRef = entry.Ref;
  } else if (entry) {
    const tag = await pickTag(repoDir, entry.Version);
    if (tag) {
      targetCommit = await resolveCommit(repoDir, tag);
      selectedRef = tag;
    } else {
      warnings.push(
        `No git tag found for version ${entry.Version}; updating to the tracked branch HEAD.`,
      );
    }
  }

  if (!targetCommit) {
    const branch = plugin.branch ?? (await remoteDefaultBranch(repoDir));
    if (!branch) {
      throw new PacmanError(`Cannot determine an update branch for plugin "${slug}".`);
    }
    targetCommit = await resolveCommit(repoDir, `origin/${branch}`);
    if (!targetCommit) {
      throw new PacmanError(`Remote branch origin/${branch} was not found for plugin "${slug}".`);
    }
  }

  if (targetCommit === previousCommit) {
    return {
      plugin,
      warnings: [...warnings, `Plugin "${slug}" is already at the latest git commit.`],
      previousVersion,
    };
  }

  await git(["reset", "--hard", targetCommit], { cwd: repoDir, timeoutMs: 60_000 });
  if (options.force) {
    await git(["clean", "-fd"], { cwd: repoDir, timeoutMs: 60_000 });
  }

  try {
    const manifestDir = plugin.subdir
      ? resolveInside(repoDir, plugin.subdir, { mustExist: true, kind: "directory" })
      : repoDir;
    const normalized = readManifest(manifestDir, {
      slug,
      version: plugin.version,
      name: plugin.name,
      description: plugin.description,
      author: plugin.author,
    });
    if (normalized.slug !== slug) {
      throw new PacmanError(
        `Updated manifest changed the plugin slug from "${slug}" to "${normalized.slug}".`,
        { code: "SLUG_MISMATCH" },
      );
    }
    if (entry && normalized.version !== entry.Version) {
      warnings.push(
        `Index version ${entry.Version} differs from manifest version ${normalized.version}.`,
      );
    }
    validatePluginTree(manifestDir, normalized);
    const commit = await currentCommit(repoDir);
    const branch = (await currentBranch(repoDir)) ?? plugin.branch ?? null;
    plugin.version = normalized.version;
    plugin.name = normalized.name;
    plugin.description = normalized.description;
    plugin.author = normalized.author;
    plugin.manifest = installedManifest(normalized);
    plugin.commit = commit;
    plugin.ref = selectedRef;
    plugin.branch = branch;
    plugin.updatedAt = nowIso();
    saveState(paths, state);
    return { plugin, warnings, previousVersion };
  } catch (error) {
    try {
      await git(["reset", "--hard", previousCommit], { cwd: repoDir, timeoutMs: 60_000 });
    } catch {
      // Preserve the original error.
    }
    throw error;
  }
}

export function pluginDependents(state: PacmanState, slug: string): string[] {
  return Object.values(state.plugins)
    .filter((plugin) => plugin.slug !== slug)
    .filter((plugin) => {
      const deps = [
        ...(plugin.manifest.dependencies ?? []),
        ...(plugin.manifest.optionalDependencies ?? []),
      ];
      return deps.includes(slug);
    })
    .map((plugin) => plugin.slug);
}

export async function removePlugin(
  paths: PacmanPaths,
  slug: string,
  options: { purgeData?: boolean; force?: boolean } = {},
): Promise<RemoveResult> {
  const state = loadState(paths);
  const plugin = state.plugins[slug];
  if (!plugin) {
    throw new PacmanError(`Plugin "${slug}" is not installed.`, { code: "PLUGIN_NOT_INSTALLED" });
  }
  const dependents = pluginDependents(state, slug);
  if (dependents.length && !options.force) {
    throw new PacmanError(
      `Cannot remove "${slug}": other installed plugins depend on it: ${dependents.join(", ")}.`,
      { code: "PLUGIN_HAS_DEPENDENTS", hint: "Remove dependents first, or use --force." },
    );
  }

  const repoDir = pluginInstallDir(paths, slug);
  if (fs.existsSync(repoDir)) {
    fs.rmSync(repoDir, { recursive: true, force: true });
  }
  let dataRemoved = false;
  if (options.purgeData) {
    const data = pluginDataDir(paths, slug);
    if (fs.existsSync(data)) {
      fs.rmSync(data, { recursive: true, force: true });
      dataRemoved = true;
    }
  }
  delete state.plugins[slug];
  saveState(paths, state);
  return { plugin, dependents, dataRemoved };
}

export function validatePluginForEnable(paths: PacmanPaths, plugin: InstalledPlugin): NormalizedManifest {
  const repoDir = pluginInstallDir(paths, plugin.slug);
  if (!fs.existsSync(repoDir)) {
    throw new PacmanError(`Plugin files for "${plugin.slug}" are missing.`, {
      code: "PLUGIN_FILES_MISSING",
      hint: `Reinstall the plugin with \`pacntqq install ${plugin.slug}\`.`,
    });
  }
  const manifestDir = pluginManifestDir(paths, plugin);
  const manifest = readManifest(manifestDir, {
    slug: plugin.slug,
    version: plugin.version,
    name: plugin.name,
    description: plugin.description,
    author: plugin.author,
  });
  if (manifest.slug !== plugin.slug) {
    throw new PacmanError(
      `Plugin manifest slug "${manifest.slug}" does not match installed slug "${plugin.slug}".`,
      { code: "SLUG_MISMATCH" },
    );
  }
  validatePluginTree(manifestDir, manifest);
  return manifest;
}

export function checkEnableDependencies(
  paths: PacmanPaths,
  slug: string,
  dependencies?: string[],
): { missing: string[]; disabled: string[] } {
  const state = loadState(paths);
  const plugin = state.plugins[slug];
  if (!plugin) throw new PacmanError(`Plugin "${slug}" is not installed.`);
  const required = dependencies ?? plugin.manifest.dependencies ?? [];
  const missing: string[] = [];
  const disabled: string[] = [];
  for (const dependency of required) {
    const dep = state.plugins[dependency];
    if (!dep) missing.push(dependency);
    else if (!dep.enabled) disabled.push(dependency);
  }
  return { missing, disabled };
}

export function enablePlugin(paths: PacmanPaths, slug: string): InstalledPlugin {
  const state = loadState(paths);
  const plugin = state.plugins[slug];
  if (!plugin) {
    throw new PacmanError(`Plugin "${slug}" is not installed.`, { code: "PLUGIN_NOT_INSTALLED" });
  }
  if (plugin.enabled) return plugin;
  const manifest = validatePluginForEnable(paths, plugin);
  const deps = checkEnableDependencies(paths, slug, manifest.dependencies);
  if (deps.missing.length) {
    throw new PacmanError(
      `Cannot enable "${slug}": missing required plugins: ${deps.missing.join(", ")}.`,
      { code: "MISSING_DEPENDENCIES" },
    );
  }
  if (deps.disabled.length) {
    throw new PacmanError(
      `Cannot enable "${slug}": enable dependencies first: ${deps.disabled.join(", ")}.`,
      { code: "DISABLED_DEPENDENCIES" },
    );
  }
  plugin.manifest = installedManifest(manifest);
  plugin.enabled = true;
  saveState(paths, state);
  return plugin;
}

export function disablePlugin(paths: PacmanPaths, slug: string): InstalledPlugin {
  const state = loadState(paths);
  const plugin = state.plugins[slug];
  if (!plugin) {
    throw new PacmanError(`Plugin "${slug}" is not installed.`, { code: "PLUGIN_NOT_INSTALLED" });
  }
  const enabledDependents = Object.values(state.plugins)
    .filter((item) => item.enabled && item.slug !== slug)
    .filter((item) => (item.manifest.dependencies ?? []).includes(slug))
    .map((item) => item.slug);
  if (enabledDependents.length) {
    throw new PacmanError(
      `Cannot disable "${slug}": enabled plugins depend on it: ${enabledDependents.join(", ")}.`,
      { code: "PLUGIN_HAS_DEPENDENTS" },
    );
  }
  plugin.enabled = false;
  saveState(paths, state);
  return plugin;
}

export interface SortedPlugin {
  slug: string;
  plugin: InstalledPlugin;
}

export function sortPluginsForLoading(plugins: InstalledPlugin[]): SortedPlugin[] {
  const bySlug = new Map(plugins.map((plugin) => [plugin.slug, plugin]));
  const result: SortedPlugin[] = [];
  const visiting = new Set<string>();
  const visited = new Set<string>();

  const visit = (slug: string): void => {
    if (visited.has(slug)) return;
    if (visiting.has(slug)) {
      throw new PacmanError(`Circular plugin dependency involving "${slug}".`, {
        code: "PLUGIN_DEPENDENCY_CYCLE",
      });
    }
    const plugin = bySlug.get(slug);
    if (!plugin) return;
    visiting.add(slug);
    for (const dependency of plugin.manifest.dependencies ?? []) visit(dependency);
    visiting.delete(slug);
    visited.add(slug);
    result.push({ slug, plugin });
  };

  for (const plugin of plugins) visit(plugin.slug);
  return result;
}

export function readPluginConfig<T extends Record<string, unknown>>(
  paths: PacmanPaths,
  slug: string,
  fallback: T,
): T {
  const file = path.join(pluginDataDir(paths, slug), "config.json");
  const existing = readJsonIfExists<T>(file);
  return existing ? { ...fallback, ...existing } : fallback;
}

export function writePluginConfig(
  paths: PacmanPaths,
  slug: string,
  value: Record<string, unknown>,
): void {
  const dir = pluginDataDir(paths, slug);
  ensureDir(dir);
  writeFileAtomic(path.join(dir, "config.json"), `${JSON.stringify(value, null, 2)}\n`, {
    mode: 0o600,
  });
}
