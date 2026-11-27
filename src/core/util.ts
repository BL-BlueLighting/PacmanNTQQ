import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PacmanError } from "./errors.js";

export function nowIso(): string {
  return new Date().toISOString();
}

export function ensureDir(dir: string, mode = 0o700): string {
  fs.mkdirSync(dir, { recursive: true, mode });
  return dir;
}

export function writeFileAtomic(
  file: string,
  data: string | Uint8Array,
  options: { mode?: number } = {},
): void {
  ensureDir(path.dirname(file));
  const tmp = `${file}.tmp-${process.pid}-${Math.random().toString(36).slice(2)}`;
  const fd = fs.openSync(tmp, "w", options.mode ?? 0o600);
  try {
    fs.writeFileSync(fd, data);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
  try {
    fs.chmodSync(file, options.mode ?? 0o600);
  } catch {
    // Network filesystems may not support chmod.
  }
}

export function writeJsonAtomic(file: string, value: unknown, mode = 0o600): void {
  writeFileAtomic(file, `${JSON.stringify(value, null, 2)}\n`, { mode });
}

export function readJson<T>(file: string): T {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (error) {
    throw new PacmanError(`Unable to read ${file}`, { code: "READ_FAILED", cause: error });
  }
  try {
    return JSON.parse(text) as T;
  } catch (error) {
    throw new PacmanError(`Invalid JSON in ${file}`, { code: "INVALID_JSON", cause: error });
  }
}

export function readJsonIfExists<T>(file: string): T | null {
  if (!fs.existsSync(file)) return null;
  return readJson<T>(file);
}

export function expandHome(input: string): string {
  if (input === "~") return os.homedir();
  if (input.startsWith("~/")) return path.join(os.homedir(), input.slice(2));
  return input;
}

export function isPathInside(parent: string, child: string): boolean {
  const relative = path.relative(path.resolve(parent), path.resolve(child));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

export function assertPathInside(parent: string, child: string, label = "path"): void {
  if (!isPathInside(parent, child)) {
    throw new PacmanError(`${label} escapes its allowed directory: ${child}`);
  }
}

export function safeSlug(value: string): string {
  const slug = value.trim();
  if (
    slug.length === 0 ||
    slug.length > 64 ||
    slug === "." ||
    slug === ".." ||
    slug.includes("/") ||
    slug.includes("\\") ||
    slug.includes("\0") ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(slug)
  ) {
    throw new PacmanError(
      `Invalid plugin name "${value}". Use letters, digits, dots, underscores and dashes (max 64 chars).`,
      { code: "INVALID_SLUG" },
    );
  }
  return slug;
}

/**
 * Ensures a manifest-relative path stays inside the plugin directory and
 * resolves to an existing regular file when requested.
 */
export function resolveInside(
  root: string,
  relative: string,
  options: { mustExist?: boolean; kind?: "file" | "directory" } = {},
): string {
  if (path.isAbsolute(relative)) {
    throw new PacmanError(`Unsafe absolute path in manifest: ${relative}`);
  }
  const resolved = path.resolve(root, relative);
  assertPathInside(root, resolved, "manifest path");
  if (options.mustExist) {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(resolved);
    } catch {
      throw new PacmanError(`File referenced by manifest does not exist: ${relative}`);
    }
    if (options.kind === "file" && !stat.isFile()) {
      throw new PacmanError(`Manifest path is not a file: ${relative}`);
    }
    if (options.kind === "directory" && !stat.isDirectory()) {
      throw new PacmanError(`Manifest path is not a directory: ${relative}`);
    }
  }
  return resolved;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KiB", "MiB", "GiB", "TiB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unit]}`;
}

export function unique<T>(items: Iterable<T>): T[] {
  return [...new Set(items)];
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === "EPERM";
  }
}
