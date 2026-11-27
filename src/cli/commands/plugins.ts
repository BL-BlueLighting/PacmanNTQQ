import fs from "node:fs";
import type { Command } from "commander";
import {
  disablePlugin,
  enablePlugin,
  installPlugin,
  pluginInstallDir,
  removePlugin,
  resolveDirectTarget,
  updatePlugin,
  type InstallTarget,
} from "../../core/plugin-manager.js";
import { loadConfig } from "../../core/config.js";
import { syncSources, readMergedIndex, resolveRepoLink, loadMergedIndex } from "../../core/sources.js";
import { loadState, saveState } from "../../core/state.js";
import type { InstalledPlugin, MergedIndexEntry } from "../../shared/types.js";
import { PacmanError } from "../../core/errors.js";
import { formatDate, abortUnlessConfirmed, c, heading, info, item, jsonOut, printWarnings, success, table, truncate, warning, writeOut } from "../ui.js";
import { assertInitialized, commandContext, guardRunning } from "../context.js";
import { ensureRootLayout } from "../../core/paths.js";
import { loadPrivacyLock } from "../../core/privacy.js";

function sourceLabel(plugin: InstalledPlugin): string {
  return plugin.source;
}

function enabledLabel(enabled: boolean): string {
  return enabled ? c.green("yes") : c.dim("no");
}

function isDirectSelector(selector: string): boolean {
  return (
    fs.existsSync(selector) ||
    selector.startsWith(".") ||
    selector.startsWith("/") ||
    selector.startsWith("~") ||
    /^[a-z][a-z0-9+.-]*:\/\//i.test(selector) ||
    /^[^/@\s]+@[^:\s]+:.+/.test(selector)
  );
}

function indexEntryDisplay(entry: MergedIndexEntry): string[] {
  return [
    `${entry.Name} (${entry.slug})`,
    `Version: ${entry.Version}`,
    `Source: ${entry.sourceName}`,
    `Repo: ${resolveRepoLink(entry)}`,
    ...(entry.Description ? [`Description: ${entry.Description}`] : []),
    ...(entry.Author ? [`Author: ${entry.Author}`] : []),
    ...(entry.Ref ? [`Ref: ${entry.Ref}`] : []),
    ...(entry.Path ? [`Path: ${entry.Path}`] : []),
  ];
}

async function findInIndex(
  paths: ReturnType<typeof commandContext>["paths"],
  selector: string,
  options: { source?: string; refresh?: boolean },
): Promise<MergedIndexEntry | null> {
  const { index, warnings } = await loadMergedIndex(paths, {
    ...(options.refresh ? { refresh: true } : {}),
  });
  printWarnings(warnings);
  const entry = index.entries.get(selector);
  if (!entry) return null;
  if (options.source && entry.sourceId !== options.source) {
    throw new PacmanError(
      `Plugin "${selector}" is provided by source "${entry.sourceId}", not "${options.source}".`,
      { code: "SOURCE_MISMATCH" },
    );
  }
  return entry;
}

async function resolveInstallTarget(
  paths: ReturnType<typeof commandContext>["paths"],
  selector: string,
  options: { source?: string; refresh?: boolean; ref?: string },
): Promise<{ target: InstallTarget; entry: MergedIndexEntry | null }> {
  const entry = await findInIndex(paths, selector, options);
  if (entry) return { target: { kind: "index", entry }, entry };

  if (options.source) {
    throw new PacmanError(
      `Plugin "${selector}" was not found in source "${options.source}".`,
      { code: "PLUGIN_NOT_FOUND" },
    );
  }
  if (!isDirectSelector(selector)) {
    throw new PacmanError(`Plugin "${selector}" was not found in any configured source.`, {
      code: "PLUGIN_NOT_FOUND",
      hint: "Run `pacntqq sync` or pass a git URL/local path.",
    });
  }
  const direct = await resolveDirectTarget(selector);
  return { target: direct.target, entry: null };
}

function disableBrokenEnabledPlugins(paths: ReturnType<typeof commandContext>["paths"]): string[] {
  const state = loadState(paths);
  const notes: string[] = [];
  for (const plugin of Object.values(state.plugins)) {
    if (!plugin.enabled) continue;
    const missing: string[] = [];
    for (const dependency of plugin.manifest.dependencies ?? []) {
      if (!state.plugins[dependency]?.enabled) missing.push(dependency);
    }
    if (missing.length) {
      plugin.enabled = false;
      notes.push(`Disabled ${plugin.slug}: dependencies not enabled (${missing.join(", ")}).`);
    }
  }
  if (notes.length) saveState(paths, state);
  return notes;
}

export function registerPluginCommands(program: Command): void {
  program
    .command("list")
    .alias("ls")
    .description("list installed plugins")
    .option("--enabled", "show only enabled plugins")
    .option("--disabled", "show only disabled plugins")
    .action((options, command) => {
      const { paths, global } = commandContext(command);
      const state = loadState(paths);
      if (options.enabled && options.disabled) {
        throw new PacmanError("--enabled and --disabled are mutually exclusive.");
      }
      let plugins = Object.values(state.plugins);
      if (options.enabled) plugins = plugins.filter((plugin) => plugin.enabled);
      if (options.disabled) plugins = plugins.filter((plugin) => !plugin.enabled);
      plugins.sort((a, b) => a.slug.localeCompare(b.slug));

      if (global.json) {
        jsonOut(plugins.map((plugin) => ({
          slug: plugin.slug,
          name: plugin.name,
          version: plugin.version,
          enabled: plugin.enabled,
          source: sourceLabel(plugin),
          repo: plugin.repo,
          commit: plugin.commit,
          installedAt: plugin.installedAt,
          updatedAt: plugin.updatedAt,
        })));
        return;
      }
      if (!plugins.length) {
        info("No plugins installed or matching the filter.");
        if (!Object.keys(state.plugins).length) {
          writeOut(c.dim("Try `pacntqq search` and `pacntqq install <plugin>`."));
        }
        return;
      }
      heading(`Installed plugins (${plugins.length})`);
      table(
        ["NAME", "VERSION", "ENABLED", "SOURCE", "COMMIT"],
        plugins.map((plugin) => [
          plugin.slug,
          plugin.version,
          enabledLabel(plugin.enabled),
          sourceLabel(plugin),
          truncate(plugin.commit, 10),
        ]),
      );
      writeOut(c.dim("Plugins are disabled by default. Enable explicitly with `pacntqq enable <plugin>`."));
    });

  program
    .command("search")
    .alias("find")
    .description("search configured plugin indexes")
    .argument("[query]", "match slug, name, description or author")
    .option("--refresh", "fetch remote indexes before searching")
    .action(async (query: string | undefined, options, command) => {
      const { paths, global } = commandContext(command);
      const { index, warnings } = await loadMergedIndex(paths, {
        refresh: Boolean(options.refresh),
      });
      const state = loadState(paths);
      const term = query?.trim().toLowerCase();
      const entries = [...index.entries.values()]
        .filter((entry) => {
          if (!term) return true;
          return [entry.slug, entry.Name, entry.Description, entry.Author, entry.sourceName]
            .join(" ")
            .toLowerCase()
            .includes(term);
        })
        .sort((a, b) => a.slug.localeCompare(b.slug));

      if (global.json) {
        jsonOut({
          plugins: entries.map((entry) => ({
            ...entry,
            repo: resolveRepoLink(entry),
            installed: Boolean(state.plugins[entry.slug]),
          })),
          warnings,
        });
        return;
      }
      printWarnings(warnings);
      if (!entries.length) {
        info(term ? `No plugins matched "${query}".` : "No plugins are available in configured sources.");
        return;
      }
      heading(`Available plugins (${entries.length})`);
      table(
        ["PLUGIN", "NAME", "VERSION", "SOURCE", "DESCRIPTION"],
        entries.map((entry) => [
          `${state.plugins[entry.slug] ? "*" : " "} ${entry.slug}`,
          entry.Name,
          entry.Version,
          entry.sourceId,
          entry.Description.length > 60 ? `${entry.Description.slice(0, 57)}...` : entry.Description,
        ]),
      );
      writeOut(c.dim("* = installed"));
    });

  program
    .command("info")
    .alias("show")
    .description("show details for a plugin index entry or installed plugin")
    .argument("<plugin>")
    .option("--refresh", "refresh indexes before showing")
    .action(async (slug: string, options, command) => {
      const { paths, global } = commandContext(command);
      const { index, warnings } = await loadMergedIndex(paths, {
        refresh: Boolean(options.refresh),
      });
      if (!global.json) printWarnings(warnings);
      const entry = index.entries.get(slug);
      const state = loadState(paths);
      const installed = state.plugins[slug];
      if (!entry && !installed) {
        throw new PacmanError(`Plugin "${slug}" was not found.`, {
          code: "PLUGIN_NOT_FOUND",
          hint: "Run `pacntqq sync` and `pacntqq search`.",
        });
      }
      if (global.json) {
        jsonOut({
          index: entry ? { ...entry, repo: resolveRepoLink(entry) } : null,
          installed: installed ?? null,
          warnings,
        });
        return;
      }
      heading(entry?.Name ?? installed?.name ?? slug);
      if (entry) {
        item("Slug", slug);
        item("Version", entry.Version);
        item("Description", entry.Description || c.dim("(none)"));
        item("Author", entry.Author || c.dim("(unknown)"));
        item("Source", `${entry.sourceName} (${entry.sourceId})`);
        item("Repository", resolveRepoLink(entry));
        if (entry.Ref) item("Ref", entry.Ref);
        if (entry.Path) item("Path", entry.Path);
        if (entry.Homepage) item("Homepage", entry.Homepage);
      }
      if (installed) {
        writeOut();
        heading("Installed");
        item("Status", installed.enabled ? c.green("enabled") : c.yellow("disabled"));
        item("Version", installed.version);
        item("Commit", installed.commit);
        item("Branch", installed.branch ?? c.dim("(detached)"));
        item("Ref", installed.ref ?? c.dim("(default)"));
        item("Installed at", formatDate(installed.installedAt));
        item("Updated at", installed.updatedAt ? formatDate(installed.updatedAt) : c.dim("(never)"));
        item("Path", pluginInstallDir(paths, installed.slug));
        if (installed.manifest.dependencies?.length) {
          item("Dependencies", installed.manifest.dependencies.join(", "));
        }
      } else {
        writeOut(c.dim("Not installed."));
      }
    });

  program
    .command("install")
    .alias("add")
    .description("install plugins from an index, git URL, or local path (disabled by default)")
    .argument("<plugins...>", "plugin names, git URLs, or local plugin paths")
    .option("--source <id>", "only install from a specific configured source")
    .option("--ref <ref>", "checkout a specific git branch/tag/commit")
    .option("--refresh", "refresh indexes before resolving plugin names")
    .action(async (selectors: string[], options, command) => {
      const { paths, global } = commandContext(command);
      assertInitialized(paths);
      guardRunning(paths, "install plugins");
      ensureRootLayout(paths);
      if (loadPrivacyLock(paths)) {
        warning("A privacy lock is active; installed plugins will not load until it is cleared.");
      }
      const config = loadConfig(paths);
      if (options.source && !config.sources.some((source) => source.id === options.source)) {
        throw new PacmanError(`Source "${options.source}" is not configured.`, {
          code: "SOURCE_NOT_FOUND",
        });
      }
      if (global.json && !global.yes) {
        throw new PacmanError("--json installs require --yes to avoid mixing prompts with JSON.", {
          code: "CONFIRMATION_REQUIRED",
        });
      }
      const installed: Array<Record<string, unknown>> = [];
      const warnings: string[] = [];
      for (const selector of selectors) {
        const { target, entry } = await resolveInstallTarget(paths, selector, {
          ...(options.source ? { source: options.source } : {}),
          ...(options.ref ? { ref: options.ref } : {}),
          ...(options.refresh ? { refresh: true } : {}),
        });
        if (!global.json) {
          writeOut();
          if (entry) {
            heading(`Install ${entry.Name} ${entry.Version}?`);
            for (const line of indexEntryDisplay(entry)) writeOut(`  ${line}`);
          } else {
            heading("Install plugin from repository?");
            writeOut(`  Repository: ${selector}`);
          }
          writeOut(c.dim("  The plugin will be installed disabled; nothing executes until you enable it."));
        }
        await abortUnlessConfirmed("Proceed with installation?", { yes: global.yes });
        info(`Installing ${entry?.slug ?? selector}...`);
        const result = await installPlugin(paths, target, {
          ...(options.ref ? { ref: options.ref } : {}),
        });
        warnings.push(...result.warnings);
        if (!global.json) {
          success(`Installed ${result.plugin.slug}@${result.plugin.version} (disabled).`);
          for (const message of result.warnings) warning(message);
          writeOut(`  Enable it explicitly: ${c.cyan(`pacntqq enable ${result.plugin.slug}`)}`);
        }
        installed.push({
          slug: result.plugin.slug,
          version: result.plugin.version,
          enabled: result.plugin.enabled,
          repo: result.plugin.repo,
          commit: result.plugin.commit,
        });
      }
      if (global.json) {
        jsonOut({ installed, warnings });
      }
    });

  program
    .command("remove")
    .alias("rm")
    .alias("uninstall")
    .description("remove installed plugins")
    .argument("<plugins...>")
    .option("--purge", "also delete per-plugin data")
    .option("--force", "remove even if dependents or QQ are running")
    .action(async (slugs: string[], options, command) => {
      const { paths, global } = commandContext(command);
      assertInitialized(paths);
      guardRunning(paths, "remove plugins", Boolean(options.force));
      const state = loadState(paths);
      if (global.json && !global.yes) {
        throw new PacmanError("--json removals require --yes.", { code: "CONFIRMATION_REQUIRED" });
      }
      const removed: Array<Record<string, unknown>> = [];
      for (const slug of slugs) {
        const plugin = state.plugins[slug];
        if (!plugin) throw new PacmanError(`Plugin "${slug}" is not installed.`);
        if (!global.json) {
          writeOut();
          heading(`Remove ${plugin.name} (${slug})?`);
          writeOut(`  Version: ${plugin.version}`);
          if (options.purge) {
            writeOut(`  ${c.yellow("Plugin data will also be deleted permanently.")}`);
          } else {
            writeOut(c.dim("  Plugin data in plugin-data/ is preserved; use --purge to delete it."));
          }
        }
        await abortUnlessConfirmed("Proceed with removal?", { yes: global.yes });
        const result = await removePlugin(paths, slug, {
          purgeData: Boolean(options.purge),
          force: Boolean(options.force),
        });
        if (result.dependents.length) warning(`Also affected dependents: ${result.dependents.join(", ")}`);
        if (!global.json) {
          success(`Removed ${slug}.${result.dataRemoved ? " Plugin data deleted." : ""}`);
        }
        removed.push({ slug, dataRemoved: result.dataRemoved, dependents: result.dependents });
      }
      if (global.json) jsonOut({ removed });
    });

  program
    .command("enable")
    .alias("on")
    .description("enable installed plugins (applies on the next QQ launch)")
    .argument("<plugins...>")
    .action((slugs: string[], _options, command) => {
      const { paths, global } = commandContext(command);
      assertInitialized(paths);
      const results: Array<Record<string, unknown>> = [];
      for (const slug of slugs) {
        const plugin = enablePlugin(paths, slug);
        if (!global.json) success(`Enabled ${plugin.slug}@${plugin.version}.`);
        results.push({ slug: plugin.slug, version: plugin.version, enabled: true });
      }
      if (global.json) jsonOut({ enabled: results });
      else writeOut(c.dim("Changes take effect the next time you run `pacntqq run`."));
    });

  program
    .command("disable")
    .alias("off")
    .description("disable installed plugins (applies on the next QQ launch)")
    .argument("<plugins...>")
    .action((slugs: string[], _options, command) => {
      const { paths, global } = commandContext(command);
      assertInitialized(paths);
      const results: Array<Record<string, unknown>> = [];
      for (const slug of slugs) {
        const plugin = disablePlugin(paths, slug);
        if (!global.json) success(`Disabled ${plugin.slug}.`);
        results.push({ slug: plugin.slug, version: plugin.version, enabled: false });
      }
      if (global.json) jsonOut({ disabled: results });
      else writeOut(c.dim("Changes take effect the next time you run `pacntqq run`."));
    });

  program
    .command("update")
    .alias("upgrade")
    .description("fetch indexes and update installed plugins with git")
    .argument("[plugins...]")
    .option("--offline", "do not fetch plugin indexes")
    .option("--force", "discard local modifications in plugin checkouts")
    .action(async (slugs: string[], options, command) => {
      const { paths, global } = commandContext(command);
      assertInitialized(paths);
      guardRunning(paths, "update plugins");
      if (!options.offline) {
        const sync = await syncSources(paths);
        if (!global.json) printWarnings(sync.warnings);
      }
      const state = loadState(paths);
      const targets = slugs.length ? slugs : Object.keys(state.plugins);
      if (!targets.length) {
        info("No installed plugins to update.");
        return;
      }
      const index = readMergedIndex(paths);
      const updates: Array<Record<string, unknown>> = [];
      const failures: Array<{ slug: string; error: string }> = [];
      for (const slug of targets) {
        if (!state.plugins[slug]) {
          failures.push({ slug, error: "not installed" });
          continue;
        }
        const entry = index.entries.get(slug);
        try {
          const result = await updatePlugin(paths, slug, {
            ...(entry ? { entry } : {}),
            force: Boolean(options.force),
          });
          updates.push({
            slug,
            previousVersion: result.previousVersion,
            version: result.plugin.version,
            commit: result.plugin.commit,
            warnings: result.warnings,
          });
          if (!global.json) {
            success(`Updated ${slug}: ${result.previousVersion} -> ${result.plugin.version} (${truncate(result.plugin.commit, 10)})`);
            for (const message of result.warnings) warning(message);
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          failures.push({ slug, error: message });
          if (!global.json) warning(`Failed to update ${slug}: ${message}`);
        }
      }
      const dependencyNotes = disableBrokenEnabledPlugins(paths);
      for (const note of dependencyNotes) warning(note);
      if (global.json) {
        jsonOut({ updates, failures, dependencyNotes });
      }
      if (failures.length) process.exitCode = 1;
    });
}
