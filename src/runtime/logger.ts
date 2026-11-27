import type { Logger } from "../shared/types.js";

function format(value: unknown): unknown {
  if (value instanceof Error) return value.stack ?? value.message;
  return value;
}

export function createLogger(scope: string): Logger {
  const prefix = `[PacmanNTQQ][${scope}]`;
  return {
    debug: (...args: unknown[]) => console.debug(prefix, ...args.map(format)),
    info: (...args: unknown[]) => console.log(prefix, ...args.map(format)),
    warn: (...args: unknown[]) => console.warn(prefix, ...args.map(format)),
    error: (...args: unknown[]) => console.error(prefix, ...args.map(format)),
  };
}
