import path from "node:path";
import type { PluginIndex, PluginIndexEntry } from "../shared/types.js";
import { PacmanError } from "./errors.js";
import { safeSlug } from "./util.js";

export interface ParsedIndex {
  entries: Array<{ slug: string; entry: PluginIndexEntry }>;
  warnings: string[];
}

function stringField(
  raw: Record<string, unknown>,
  key: string,
  options: { required?: boolean; fallback?: string },
): string {
  const value = raw[key];
  if (typeof value === "string" && value.trim()) return value.trim();
  if (options.required) {
    throw new PacmanError(`plugins.json entry is missing required field "${key}".`, {
      code: "INVALID_INDEX",
    });
  }
  return options.fallback ?? "";
}

function optionalField(raw: Record<string, unknown>, key: string): string | undefined {
  const value = raw[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function validateRepoLink(link: string): void {
  if (link.includes("\0") || /[\r\n]/.test(link)) {
    throw new PacmanError("RepoLink contains control characters.", { code: "INVALID_INDEX" });
  }
  if (/^ext::/i.test(link)) {
    throw new PacmanError("The ext:: git transport is not allowed.", { code: "UNSAFE_REPO" });
  }
}

export function parseIndexObject(input: unknown, sourceLabel = "index"): ParsedIndex {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new PacmanError(`${sourceLabel} must contain a JSON object keyed by plugin name.`, {
      code: "INVALID_INDEX",
    });
  }

  const entries: ParsedIndex["entries"] = [];
  const warnings: string[] = [];

  for (const [rawSlug, rawEntry] of Object.entries(input as Record<string, unknown>)) {
    try {
      if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) {
        throw new PacmanError("Plugin entry must be an object.");
      }
      const slug = safeSlug(rawSlug);
      const raw = rawEntry as Record<string, unknown>;
      const entry: PluginIndexEntry = {
        Name: stringField(raw, "Name", { fallback: rawSlug }),
        Version: stringField(raw, "Version", { required: true }),
        Description: stringField(raw, "Description", { fallback: "" }),
        Author: stringField(raw, "Author", { fallback: "" }),
        RepoLink: stringField(raw, "RepoLink", { required: true }),
      };
      validateRepoLink(entry.RepoLink);
      const ref = optionalField(raw, "Ref");
      if (ref !== undefined) entry.Ref = ref;
      const subdir = optionalField(raw, "Path");
      if (subdir !== undefined) {
        if (path.isAbsolute(subdir) || subdir.split(/[\\/]+/).includes("..")) {
          throw new PacmanError("Plugin Path must be relative and cannot contain '..'.");
        }
        entry.Path = subdir;
      }
      const homepage = optionalField(raw, "Homepage");
      if (homepage !== undefined) entry.Homepage = homepage;
      const license = optionalField(raw, "License");
      if (license !== undefined) entry.License = license;
      entries.push({ slug, entry });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      warnings.push(`${sourceLabel}: skipped "${rawSlug}": ${message}`);
    }
  }

  return { entries, warnings };
}

export function parseIndexText(text: string, sourceLabel: string): ParsedIndex {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new PacmanError(`${sourceLabel} is not valid JSON.`, { code: "INVALID_INDEX", cause: error });
  }
  return parseIndexObject(parsed, sourceLabel);
}

export function indexToObject(index: PluginIndex): Record<string, PluginIndexEntry> {
  return Object.fromEntries(Object.entries(index).sort(([a], [b]) => a.localeCompare(b)));
}
