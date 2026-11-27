import fs from "node:fs";
import path from "node:path";
import { PacmanError } from "./errors.js";
import { findPackageRoot } from "./paths.js";

export interface PackageInfo {
  name: string;
  version: string;
  root: string;
}

let cached: PackageInfo | null = null;

export function packageInfo(): PackageInfo {
  if (cached) return cached;
  const root = findPackageRoot();
  const file = path.join(root, "package.json");
  try {
    const pkg = JSON.parse(fs.readFileSync(file, "utf8")) as { name?: string; version?: string };
    if (!pkg.version) throw new Error("missing version");
    cached = { name: pkg.name ?? "pacmanntqq", version: pkg.version, root };
    return cached;
  } catch (error) {
    throw new PacmanError(`Unable to read package metadata from ${file}`, {
      code: "PACKAGE_METADATA",
      cause: error,
    });
  }
}

export function projectVersion(): string {
  return packageInfo().version;
}
