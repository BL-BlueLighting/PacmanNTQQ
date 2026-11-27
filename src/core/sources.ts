import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type {
  IndexWarning,
  MergedIndex,
  MergedIndexEntry,
  PluginIndex,
  SourceCacheMeta,
  SourceConfig,
} from "../shared/types.js";
import { PacmanError } from "./errors.js";
import { parseIndexObject, parseIndexText } from "./index-file.js";
import { loadConfig } from "./config.js";
import type { PacmanPaths } from "./paths.js";
import { nowIso, readJsonIfExists, writeJsonAtomic } from "./util.js";

const MAX_INDEX_BYTES = 8 * 1024 * 1024;

export interface SyncResult {
  warnings: string[];
  synced: number;
  failed: number;
}

function cacheFiles(paths: PacmanPaths, source: SourceConfig): { index: string; meta: string } {
  return {
    index: path.join(paths.sourcesCacheDir, `${source.id}.json`),
    meta: path.join(paths.sourcesCacheDir, `${source.id}.meta.json`),
  };
}

function builtinPath(paths: PacmanPaths): string {
  return path.join(paths.packageRoot, "plugins.json");
}

function sourceDisplayLocation(source: SourceConfig, paths: PacmanPaths): string {
  if (source.location === "builtin") return builtinPath(paths);
  return source.location;
}

function localPathFor(source: SourceConfig, paths: PacmanPaths): string | null {
  if (source.location === "builtin") return builtinPath(paths);
  if (source.location.startsWith("file://")) {
    try {
      return fileURLToPath(source.location);
    } catch (error) {
      throw new PacmanError(`Invalid file:// source: ${source.location}`, {
        code: "INVALID_SOURCE",
        cause: error,
      });
    }
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(source.location)) return null;
  return path.resolve(source.location.replace(/^~(?=\/)/, process.env.HOME ?? "~"));
}

async function readSourceText(
  source: SourceConfig,
  paths: PacmanPaths,
  previousMeta: SourceCacheMeta | null,
): Promise<{ text: string; etag?: string; lastModified?: string }> {
  const local = localPathFor(source, paths);
  if (local) {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(local);
    } catch (error) {
      throw new PacmanError(`Source "${source.id}" not found at ${local}`, {
        code: "SOURCE_UNREADABLE",
        cause: error,
      });
    }
    if (stat.size > MAX_INDEX_BYTES) {
      throw new PacmanError(`Source "${source.id}" is larger than ${MAX_INDEX_BYTES} bytes.`);
    }
    return { text: fs.readFileSync(local, "utf8") };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  timer.unref?.();
  try {
    const headers: Record<string, string> = {
      accept: "application/json",
      "user-agent": "pacntqq-index/1",
    };
    if (previousMeta?.etag) headers["if-none-match"] = previousMeta.etag;
    if (previousMeta?.lastModified) headers["if-modified-since"] = previousMeta.lastModified;
    const response = await fetch(source.location, {
      headers,
      redirect: "follow",
      signal: controller.signal,
    });
    if (response.status === 304) {
      throw new PacmanError("not-modified", { code: "NOT_MODIFIED" });
    }
    if (!response.ok) {
      throw new PacmanError(`HTTP ${response.status} ${response.statusText}`, {
        code: "SOURCE_HTTP_ERROR",
      });
    }
    const contentLength = Number(response.headers.get("content-length") ?? "0");
    if (contentLength > MAX_INDEX_BYTES) {
      throw new PacmanError(`Source "${source.id}" is larger than ${MAX_INDEX_BYTES} bytes.`);
    }
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > MAX_INDEX_BYTES) {
      throw new PacmanError(`Source "${source.id}" is larger than ${MAX_INDEX_BYTES} bytes.`);
    }
    return {
      text,
      ...(response.headers.get("etag") ? { etag: response.headers.get("etag")! } : {}),
      ...(response.headers.get("last-modified")
        ? { lastModified: response.headers.get("last-modified")! }
        : {}),
    };
  } catch (error) {
    if (error instanceof PacmanError) throw error;
    const message = controller.signal.aborted
      ? "request timed out"
      : error instanceof Error ? error.message : String(error);
    throw new PacmanError(`Unable to fetch source "${source.id}": ${message}`, {
      code: "SOURCE_FETCH_FAILED",
      cause: error,
    });
  } finally {
    clearTimeout(timer);
  }
}

function parseCachedIndex(
  source: SourceConfig,
  paths: PacmanPaths,
): { index: PluginIndex; meta: SourceCacheMeta } | null {
  const files = cacheFiles(paths, source);
  const meta = readJsonIfExists<SourceCacheMeta>(files.meta);
  const raw = readJsonIfExists<unknown>(files.index);
  if (!meta || !raw) return null;
  try {
    const parsed = parseIndexObject(raw, `cached source ${source.id}`);
    return { index: Object.fromEntries(parsed.entries.map(({ slug, entry }) => [slug, entry])), meta };
  } catch {
    return null;
  }
}

async function syncOne(
  source: SourceConfig,
  paths: PacmanPaths,
  options: { offline: boolean },
): Promise<{ warnings: string[]; failed: boolean; notModified?: boolean }> {
  const files = cacheFiles(paths, source);
  const previousMeta = readJsonIfExists<SourceCacheMeta>(files.meta);
  if (options.offline) {
    return { warnings: [], failed: !fs.existsSync(files.index) };
  }

  try {
    let text: string;
    let etag = previousMeta?.etag;
    let lastModified = previousMeta?.lastModified;
    try {
      const result = await readSourceText(source, paths, previousMeta);
      text = result.text;
      etag = result.etag ?? etag;
      lastModified = result.lastModified ?? lastModified;
    } catch (error) {
      if (error instanceof PacmanError && error.code === "NOT_MODIFIED" && previousMeta) {
        writeJsonAtomic(files.meta, { ...previousMeta, fetchedAt: nowIso(), stale: false });
        return { warnings: [], failed: false, notModified: true };
      }
      throw error;
    }

    const parsed = parseIndexText(text, `source "${source.id}"`);
    const index: PluginIndex = Object.fromEntries(parsed.entries.map(({ slug, entry }) => [slug, entry]));
    writeJsonAtomic(files.index, index);
    const meta: SourceCacheMeta = {
      sourceId: source.id,
      location: source.location,
      fetchedAt: nowIso(),
      count: parsed.entries.length,
      stale: false,
      ...(etag ? { etag } : {}),
      ...(lastModified ? { lastModified } : {}),
    };
    writeJsonAtomic(files.meta, meta);
    return { warnings: parsed.warnings, failed: false };
  } catch (error) {
    const hasCache = fs.existsSync(files.index);
    if (hasCache && previousMeta) {
      writeJsonAtomic(files.meta, {
        ...previousMeta,
        fetchedAt: nowIso(),
        stale: true,
      });
    }
    return {
      warnings: [
        `${source.id}: ${error instanceof Error ? error.message : String(error)}` +
        (hasCache ? " (using cached index)" : ""),
      ],
      failed: !hasCache,
    };
  }
}

export async function syncSources(
  paths: PacmanPaths,
  options: { offline?: boolean } = {},
): Promise<SyncResult> {
  const config = loadConfig(paths, { create: true });
  const result: SyncResult = { warnings: [], synced: 0, failed: 0 };
  for (const source of config.sources) {
    const one = await syncOne(source, paths, { offline: Boolean(options.offline) });
    result.warnings.push(...one.warnings);
    if (one.failed) result.failed += 1;
    else result.synced += 1;
  }
  return result;
}

export function readMergedIndex(paths: PacmanPaths): MergedIndex {
  const config = loadConfig(paths);
  const entries = new Map<string, MergedIndexEntry>();
  const warnings: IndexWarning[] = [];

  for (const source of config.sources) {
    const cached = parseCachedIndex(source, paths);
    if (!cached) {
      warnings.push({
        sourceId: source.id,
        message: `No cached index for source "${source.name}". Run \`pacntqq sync\`.`,
      });
      continue;
    }
    if (cached.meta.stale) {
      warnings.push({
        sourceId: source.id,
        message: `Source "${source.name}" is using a stale cached index.`,
      });
    }
    for (const [slug, entry] of Object.entries(cached.index)) {
      if (entries.has(slug)) {
        warnings.push({
          sourceId: source.id,
          message: `Plugin "${slug}" from "${source.name}" overrides an entry from an earlier source.`,
        });
      }
      entries.set(slug, {
        ...entry,
        slug,
        sourceId: source.id,
        sourceName: source.name,
        sourceLocation: sourceDisplayLocation(source, paths),
      });
    }
  }
  return { entries, warnings };
}

export async function loadMergedIndex(
  paths: PacmanPaths,
  options: { refresh?: boolean; offline?: boolean } = {},
): Promise<{ index: MergedIndex; warnings: string[] }> {
  const warnings: string[] = [];
  const needsSync = options.refresh || options.offline === false ||
    !fs.existsSync(paths.sourcesCacheDir) ||
    !fs.readdirSync(paths.sourcesCacheDir).some((name) => name.endsWith(".json") && !name.endsWith(".meta.json"));
  if (needsSync && !options.offline) {
    const result = await syncSources(paths);
    warnings.push(...result.warnings);
  }
  const index = readMergedIndex(paths);
  return { index, warnings };
}

export function resolveRepoLink(entry: MergedIndexEntry): string {
  const link = entry.RepoLink.trim().replace(/^git\+/, "");
  if (
    /^[a-z][a-z0-9+.-]*:\/\//i.test(link) ||
    /^[^/@\s]+@[^:\s]+:.+/.test(link) ||
    path.isAbsolute(link)
  ) {
    if (link.startsWith("file://")) {
      try {
        return fileURLToPath(link);
      } catch {
        return link;
      }
    }
    return link;
  }

  if (/^https?:\/\//i.test(entry.sourceLocation)) {
    try {
      return new URL(link, entry.sourceLocation).toString();
    } catch {
      return link;
    }
  }
  const baseDir = path.dirname(entry.sourceLocation);
  return path.resolve(baseDir, link);
}

export function describeCache(paths: PacmanPaths, source: SourceConfig): SourceCacheMeta | null {
  const files = cacheFiles(paths, source);
  return readJsonIfExists<SourceCacheMeta>(files.meta);
}

