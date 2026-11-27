export class PacmanError extends Error {
  readonly code: string;
  readonly hint?: string;
  readonly exitCode: number;

  constructor(message: string, options: { code?: string; hint?: string; cause?: unknown; exitCode?: number } = {}) {
    super(message, { cause: options.cause });
    this.name = "PacmanError";
    this.code = options.code ?? "PACNTQQ_ERROR";
    this.hint = options.hint;
    this.exitCode = options.exitCode ?? 1;
  }
}

export function toError(value: unknown): Error {
  if (value instanceof Error) return value;
  return new Error(typeof value === "string" ? value : JSON.stringify(value));
}

export function errorMessage(value: unknown): string {
  return toError(value).message;
}

export function assert(condition: unknown, message: string, hint?: string): asserts condition {
  if (!condition) throw new PacmanError(message, { hint });
}
