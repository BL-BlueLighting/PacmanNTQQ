import fs from "node:fs";
import path from "node:path";
import type { NormalizedManifest, PluginManifest } from "../shared/types.js";
import { API_VERSION } from "../shared/constants.js";
import { PacmanError } from "./errors.js";
import { safeSlug } from "./util.js";

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function isSafeRelativePath(value: string): boolean {
  if (!value || path.isAbsolute(value) || value.includes("\0")) return false;
  return !value.split(/[\\/]+/).some((segment) => segment === "..");
}

function normalizeAuthor(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const author = value as Record<string, unknown>;
    const name = asString(author.name);
    if (name) return name;
  }
  return "";
}

function normalizeApiVersion(value: unknown): string {
  const raw = value === undefined || value === null ? API_VERSION : String(value);
  if (!/^1(\.|$)/.test(raw)) {
    throw new PacmanError(`Unsupported plugin apiVersion "${raw}" (PacmanNTQQ API is 1.x).`, {
      code: "INCOMPATIBLE_API",
    });
  }
  return raw;
}

function normalizeInjectionPath(
  value: unknown,
  field: string,
): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !isSafeRelativePath(value)) {
    throw new PacmanError(`Unsafe ${field} injection path in manifest.`, {
      code: "UNSAFE_MANIFEST_PATH",
    });
  }
  return value;
}

function normalizeInjectionObject(value: unknown): NormalizedManifest["injects"] {
  if (value === undefined || value === null) {
    return { main: null, preload: null, renderer: null };
  }
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new PacmanError("manifest.injects must be an object.", { code: "INVALID_MANIFEST" });
  }
  const injects = value as Record<string, unknown>;
  return {
    main: normalizeInjectionPath(injects.main, "main"),
    preload: normalizeInjectionPath(injects.preload, "preload"),
    renderer: normalizeInjectionPath(injects.renderer, "renderer"),
  };
}

export function normalizeManifest(
  input: unknown,
  fallback: { slug?: string; version?: string; name?: string; description?: string; author?: string } = {},
): NormalizedManifest {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new PacmanError("manifest.json must contain a JSON object.", { code: "INVALID_MANIFEST" });
  }
  const raw = input as PluginManifest;
  const slugSource = asString(raw.slug) ?? fallback.slug;
  if (!slugSource) {
    throw new PacmanError("Plugin manifest is missing a slug.", { code: "INVALID_MANIFEST" });
  }
  const slug = safeSlug(slugSource);
  const version = asString(raw.version) ?? fallback.version ?? "0.0.0";
  const name = asString(raw.name) ?? fallback.name ?? slug;
  const description = asString(raw.description) ?? fallback.description ?? "";
  const author = normalizeAuthor(raw.author) || fallback.author || "";

  const platformRaw = raw.platform;
  let platform = ["linux"];
  if (platformRaw !== undefined) {
    if (!Array.isArray(platformRaw) || platformRaw.some((item) => typeof item !== "string")) {
      throw new PacmanError("manifest.platform must be an array of strings.", { code: "INVALID_MANIFEST" });
    }
    platform = platformRaw as string[];
  }

  const parseDeps = (value: unknown, field: string): string[] => {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
      throw new PacmanError(`manifest.${field} must be an array of plugin names.`, {
        code: "INVALID_MANIFEST",
      });
    }
    const deps = [...new Set((value as string[]).map((item) => safeSlug(item)))];
    if (deps.includes(slug)) {
      throw new PacmanError(`Plugin "${slug}" cannot depend on itself.`, { code: "INVALID_MANIFEST" });
    }
    return deps;
  };

  const injects = normalizeInjectionObject(raw.injects);
  if (!injects.main && !injects.preload && !injects.renderer) {
    throw new PacmanError("Plugin manifest must declare at least one entry in injects.", {
      code: "INVALID_MANIFEST",
    });
  }

  let webRoot: string | null = null;
  if (raw.web?.root !== undefined) {
    if (typeof raw.web.root !== "string" || !isSafeRelativePath(raw.web.root)) {
      throw new PacmanError("Unsafe manifest.web.root path.", { code: "UNSAFE_MANIFEST_PATH" });
    }
    webRoot = raw.web.root;
  }

  return {
    apiVersion: normalizeApiVersion(raw.apiVersion),
    slug,
    name,
    version,
    description,
    author,
    platform,
    dependencies: parseDeps(raw.dependencies, "dependencies"),
    optionalDependencies: parseDeps(raw.optionalDependencies, "optionalDependencies"),
    injects,
    webRoot,
    raw,
  };
}

export function readManifest(
  pluginDir: string,
  fallback: { slug?: string; version?: string; name?: string; description?: string; author?: string } = {},
): NormalizedManifest {
  const file = path.join(pluginDir, "manifest.json");
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new PacmanError(`Unable to read plugin manifest: ${file}`, {
      code: "INVALID_MANIFEST",
      cause: error,
    });
  }
  const manifest = normalizeManifest(raw, fallback);
  if (!manifest.platform.includes("linux")) {
    throw new PacmanError(
      `Plugin "${manifest.slug}" does not support Linux (platform: ${manifest.platform.join(", ")}).`,
      { code: "INCOMPATIBLE_PLATFORM" },
    );
  }
  return manifest;
}

export function validateInjectionFiles(pluginDir: string, manifest: NormalizedManifest): void {
  const injects = manifest.injects;
  for (const [kind, relative] of Object.entries(injects) as Array<[string, string | null]>) {
    if (!relative) continue;
    const file = path.resolve(pluginDir, relative);
    const relativePath = path.relative(pluginDir, file);
    if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
      throw new PacmanError(`Unsafe ${kind} entry path for plugin "${manifest.slug}".`, {
        code: "UNSAFE_MANIFEST_PATH",
      });
    }
    let stat: fs.Stats;
    try {
      stat = fs.statSync(file);
    } catch {
      throw new PacmanError(
        `Plugin "${manifest.slug}" declares a ${kind} entry that does not exist: ${relative}`,
        { code: "MISSING_ENTRY" },
      );
    }
    if (!stat.isFile()) {
      throw new PacmanError(
        `Plugin "${manifest.slug}" ${kind} entry is not a regular file: ${relative}`,
        { code: "MISSING_ENTRY" },
      );
    }
  }
}
