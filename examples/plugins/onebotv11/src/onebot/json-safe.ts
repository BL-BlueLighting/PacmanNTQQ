/** Conversion helpers for passing arbitrary QQ data through JSON transports. */

const MAX_DEPTH = 24;
const MAX_ARRAY = 10_000;

export function toJsonSafe(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) return value;
  const type = typeof value;
  if (type === "string" || type === "boolean") return value;
  if (type === "number") return Number.isFinite(value as number) ? value : String(value);
  if (type === "bigint") return { $bigint: (value as bigint).toString() };
  if (type === "function" || type === "symbol") return undefined;
  if (depth >= MAX_DEPTH) return "[MaxDepth]";

  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    return { $buffer: Buffer.from(value as Uint8Array).toString("base64") };
  }
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  const object = value as object;
  if (seen.has(object)) return "[Circular]";
  seen.add(object);
  try {
    if (value instanceof Map) {
      return {
        $map: [...value.entries()].slice(0, MAX_ARRAY)
          .map(([key, entry]) => [toJsonSafe(key, depth + 1, seen), toJsonSafe(entry, depth + 1, seen)]),
      };
    }
    if (value instanceof Set) {
      return { $set: [...value.values()].slice(0, MAX_ARRAY).map((entry) => toJsonSafe(entry, depth + 1, seen)) };
    }
    if (Array.isArray(value)) {
      return value.slice(0, MAX_ARRAY).map((entry) => toJsonSafe(entry, depth + 1, seen));
    }
    if (value instanceof Error) {
      return { name: value.name, message: value.message, stack: value.stack };
    }
    const output: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).slice(0, 500)) {
      const entry = toJsonSafe((value as Record<string, unknown>)[key], depth + 1, seen);
      if (entry !== undefined) output[key] = entry;
    }
    return output;
  } finally {
    seen.delete(object);
  }
}

export function reviveJson(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (depth >= MAX_DEPTH) throw new Error("参数嵌套过深");
  if (Array.isArray(value)) return value.map((entry) => reviveJson(entry, depth + 1));
  if (typeof value !== "object") return value;
  const object = value as Record<string, unknown>;
  if (typeof object.$buffer === "string") return Buffer.from(object.$buffer, "base64");
  if (typeof object.$bigint === "string") return BigInt(object.$bigint);
  if (Array.isArray(object.$map)) {
    return new Map(object.$map.map((entry) => {
      if (!Array.isArray(entry) || entry.length !== 2) throw new Error("无效的 $map 参数");
      return [reviveJson(entry[0], depth + 1), reviveJson(entry[1], depth + 1)];
    }));
  }
  if (Array.isArray(object.$set)) {
    return new Set(object.$set.map((entry) => reviveJson(entry, depth + 1)));
  }
  const output: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(object)) output[key] = reviveJson(entry, depth + 1);
  return output;
}
