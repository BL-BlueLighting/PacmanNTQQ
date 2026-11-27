import fs from "node:fs";
import path from "node:path";
import type { JsonConfigStore } from "../shared/types.js";

function readObject(file: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Missing or invalid config falls back to defaults.
  }
  return {};
}

function writeObject(file: string, value: Record<string, unknown>): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temp, file);
}

export function createConfigStore(
  dataDir: string,
  defaults: Record<string, unknown> = {},
): JsonConfigStore {
  const file = path.join(dataDir, "config.json");
  return {
    path: file,
    get<T = Record<string, unknown>>(): T {
      return { ...defaults, ...readObject(file) } as T;
    },
    set(value: Record<string, unknown>): void {
      writeObject(file, value);
    },
    patch(value: Record<string, unknown>): Record<string, unknown> {
      const next = { ...this.get(), ...value };
      writeObject(file, next);
      return next;
    },
  } as JsonConfigStore;
}
