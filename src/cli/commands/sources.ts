import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import type { Command } from "commander";
import { addSource, loadConfig, removeSource } from "../../core/config.js";
import { ensureRootLayout } from "../../core/paths.js";
import { describeCache, syncSources } from "../../core/sources.js";
import { loadState } from "../../core/state.js";
import { PacmanError } from "../../core/errors.js";
import {
  c,
  formatDate,
  heading,
  jsonOut,
  printWarnings,
  success,
  table,
  warning,
  writeOut,
} from "../ui.js";
import { commandContext } from "../context.js";

function normalizeLocation(location: string): string {
  if (location === "builtin") return location;
  if (/^https?:\/\//i.test(location) || location.startsWith("file://")) return location;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(location)) {
    throw new PacmanError(`Unsupported source URL scheme: ${location}`, {
      code: "UNSUPPORTED_SOURCE",
    });
  }
  const expanded = location === "~" ? os.homedir() : location.replace(/^~(?=\/)/, os.homedir());
  return path.resolve(expanded);
}

export function registerSourceCommands(program: Command): void {
  const source = program.command("source").description("manage plugin index sources");

  source
    .command("add")
    .description("add a plugins.json source")
    .argument("<id>", "short source id")
    .argument("<location>", "URL, local plugins.json path, or builtin")
    .option("--name <name>", "human-readable source name")
    .action(async (id: string, location: string, options, command) => {
      const { paths, global } = commandContext(command);
      ensureRootLayout(paths);
      const normalized = normalizeLocation(location);
      if (normalized !== "builtin" && !/^https?:\/\//i.test(normalized) && !normalized.startsWith("file://")) {
        if (!fs.existsSync(normalized)) {
          throw new PacmanError(`Source file does not exist: ${normalized}`, {
            code: "SOURCE_NOT_FOUND",
          });
        }
        if (!fs.statSync(normalized).isFile()) {
          throw new PacmanError(`Source path is not a file: ${normalized}`, {
            code: "SOURCE_NOT_FOUND",
          });
        }
      }
      addSource(paths, {
        id,
        name: options.name ?? id,
        location: normalized,
      });
      const sync = await syncSources(paths);
      printWarnings(sync.warnings);
      if (global.json) {
        jsonOut({ source: { id, name: options.name ?? id, location: normalized }, warnings: sync.warnings });
        return;
      }
      success(`Added source ${id} -> ${normalized}`);
      if (sync.failed) {
        warning("The source was saved, but its initial download failed. It will be retried on `pacntqq sync`.");
      }
      writeOut(c.dim("Sources added later take precedence over earlier sources for duplicate plugin names."));
    });

  source
    .command("remove")
    .alias("rm")
    .description("remove a configured source")
    .argument("<id>")
    .action((id: string, _options, command) => {
      const { paths, global } = commandContext(command);
      const current = loadConfig(paths);
      if (current.sources.length <= 1 && current.sources.some((item) => item.id === id)) {
        throw new PacmanError("Refusing to remove the last configured source.", {
          code: "LAST_SOURCE",
          hint: "Add another source first.",
        });
      }
      const affected = Object.values(loadState(paths).plugins)
        .filter((plugin) => plugin.source === id)
        .map((plugin) => plugin.slug);
      removeSource(paths, id);
      if (global.json) {
        jsonOut({ removed: id, installedPluginsFromSource: affected });
        return;
      }
      success(`Removed source ${id}.`);
      if (affected.length) {
        warning(`Installed plugins from this source remain on disk and will keep working: ${affected.join(", ")}`);
      }
    });

  source
    .command("list")
    .alias("ls")
    .description("list configured sources and cached index metadata")
    .action((_options, command) => {
      const { paths, global } = commandContext(command);
      const config = loadConfig(paths);
      const rows = config.sources.map((item) => {
        const meta = describeCache(paths, item);
        return {
          id: item.id,
          name: item.name,
          location: item.location,
          fetchedAt: meta?.fetchedAt ?? null,
          count: meta?.count ?? null,
          stale: Boolean(meta?.stale),
        };
      });
      if (global.json) {
        jsonOut(rows);
        return;
      }
      if (!rows.length) {
        writeOut("No sources configured.");
        return;
      }
      heading(`Plugin sources (${rows.length})`);
      table(
        ["ID", "NAME", "LOCATION", "ENTRIES", "FETCHED", "STATE"],
        rows.map((row) => [
          row.id,
          row.name,
          row.location,
          row.count === null ? "-" : String(row.count),
          row.fetchedAt ? formatDate(row.fetchedAt) : "-",
          row.stale ? c.yellow("stale") : row.fetchedAt ? c.green("ok") : c.dim("not synced"),
        ]),
      );
    });

  program
    .command("sync")
    .alias("update-index")
    .description("fetch all configured plugin indexes")
    .action(async (_options, command) => {
      const { paths, global } = commandContext(command);
      ensureRootLayout(paths);
      const required = loadConfig(paths, { create: true });
      const result = await syncSources(paths);
      if (global.json) {
        jsonOut({ ...result, sources: required.sources });
        if (result.failed) process.exitCode = 1;
        return;
      }
      printWarnings(result.warnings);
      success(`Synchronized ${result.synced} source(s)${result.failed ? `, ${result.failed} failed` : ""}.`);
      if (result.failed) process.exitCode = 1;
    });
}
