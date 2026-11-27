import readline from "node:readline/promises";
import { PacmanError } from "../core/errors.js";

const useColor = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR && process.env.TERM !== "dumb";

function paint(code: string, text: string): string {
  return useColor ? `[${code}m${text}[0m` : text;
}

export const c = {
  bold: (text: string) => paint("1", text),
  dim: (text: string) => paint("2", text),
  red: (text: string) => paint("31", text),
  green: (text: string) => paint("32", text),
  yellow: (text: string) => paint("33", text),
  blue: (text: string) => paint("34", text),
  cyan: (text: string) => paint("36", text),
};

export function writeOut(message = ""): void {
  process.stdout.write(`${message}\n`);
}

export function writeErr(message = ""): void {
  process.stderr.write(`${message}\n`);
}

export function heading(message: string): void {
  writeOut(c.bold(message));
}

export function item(label: string, value: string | number | boolean | null | undefined): void {
  writeOut(`  ${c.dim(label.padEnd(18))} ${value ?? ""}`);
}

export function success(message: string): void {
  writeOut(`${c.green("✓")} ${message}`);
}

export function warning(message: string): void {
  writeErr(`${c.yellow("!")} ${message}`);
}

export function failure(message: string): void {
  writeErr(`${c.red("✗")} ${message}`);
}

export function info(message: string): void {
  writeOut(`${c.blue("→")} ${message}`);
}

export function printWarnings(messages: Iterable<string>): void {
  for (const message of messages) warning(message);
}

function visibleLength(value: string): number {
  return value.replace(/\u001b\[[0-9;]*m/g, "").length;
}

function padVisible(value: string, width: number): string {
  return value + " ".repeat(Math.max(0, width - visibleLength(value)));
}

export function table(headers: string[], rows: string[][]): void {
  if (!rows.length) return;
  const widths = headers.map((header, index) =>
    Math.max(visibleLength(header), ...rows.map((row) => visibleLength(row[index] ?? ""))),
  );
  writeOut(c.dim(headers.map((header, index) => padVisible(header, widths[index] ?? 0)).join("  ")));
  writeOut(c.dim(widths.map((width) => "-".repeat(width)).join("  ")));
  for (const row of rows) {
    writeOut(row.map((cell, index) => padVisible(cell, widths[index] ?? 0)).join("  "));
  }
}

export function jsonOut(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

export async function confirm(
  message: string,
  options: { assumeYes?: boolean; defaultYes?: boolean } = {},
): Promise<boolean> {
  if (options.assumeYes) return true;
  if (!process.stdin.isTTY) {
    throw new PacmanError("This action needs confirmation, but stdin is not interactive.", {
      code: "CONFIRMATION_REQUIRED",
      hint: "Pass --yes to confirm non-interactively.",
    });
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const suffix = options.defaultYes ? " [Y/n] " : " [y/N] ";
    const answer = (await rl.question(`${message}${suffix}`)).trim().toLowerCase();
    if (!answer) return Boolean(options.defaultYes);
    return answer === "y" || answer === "yes";
  } finally {
    rl.close();
  }
}

export async function abortUnlessConfirmed(
  message: string,
  opts: { yes?: boolean; defaultYes?: boolean } = {},
): Promise<void> {
  const accepted = await confirm(message, { assumeYes: opts.yes, defaultYes: opts.defaultYes });
  if (!accepted) {
    throw new PacmanError("Aborted.", { code: "ABORTED", exitCode: 130 });
  }
}

export function formatDate(iso: string | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString();
}

export function truncate(value: string, length = 8): string {
  return value.length <= length ? value : value.slice(0, length);
}
