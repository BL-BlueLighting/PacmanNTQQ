import fs from "node:fs";
import path from "node:path";
import type { PrivacyEvent, RuntimePrivacyConfig } from "../shared/types.js";
import type { Logger } from "../shared/types.js";

export interface PrivacyPreflight {
  ready: boolean;
  events: PrivacyEvent[];
  violation: PrivacyEvent | null;
  offset: number;
  reason?: string;
}

function parseLines(text: string): PrivacyEvent[] {
  const events: PrivacyEvent[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const event = JSON.parse(line) as PrivacyEvent;
      if (event && typeof event === "object" && typeof event.t === "string") {
        events.push(event);
      }
    } catch {
      // Partial writes are retried on the next read.
    }
  }
  return events;
}

function readAll(file: string): { events: PrivacyEvent[]; text: string; size: number } {
  let text = "";
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return { events: [], text: "", size: 0 };
  }
  return { events: parseLines(text), text, size: Buffer.byteLength(text, "utf8") };
}

function sleepSync(ms: number): void {
  try {
    const shared = new Int32Array(new SharedArrayBuffer(4));
    Atomics.wait(shared, 0, 0, ms);
  } catch {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      // Last-resort busy wait if Atomics.wait is unavailable.
    }
  }
}

function pathUnder(child: string, root: string): boolean {
  if (!root) return false;
  const normalizedChild = path.resolve(child);
  const normalizedRoot = path.resolve(root);
  if (normalizedChild === normalizedRoot) return true;
  return normalizedChild.startsWith(`${normalizedRoot}${path.sep}`);
}

function policyProtects(config: RuntimePrivacyConfig, file: string): boolean {
  if (!pathUnder(file, config.realUserHome)) return false;
  for (const allowed of config.allowedPaths) {
    if (pathUnder(file, allowed)) return false;
  }
  return true;
}

export class PrivacyMonitor {
  readonly #config: RuntimePrivacyConfig;
  readonly #logger: Logger;
  readonly #onViolation: (event: PrivacyEvent) => void;
  #offset = 0;
  #remainder = "";
  #timer: NodeJS.Timeout | null = null;
  #watchdog: NodeJS.Timeout | null = null;
  #triggered = false;
  #scanning = false;
  readonly #knownPids = new Set<number>();

  constructor(
    config: RuntimePrivacyConfig,
    logger: Logger,
    onViolation: (event: PrivacyEvent) => void,
  ) {
    this.#config = config;
    this.#logger = logger;
    this.#onViolation = onViolation;
  }

  static preflight(config: RuntimePrivacyConfig, logger: Logger): PrivacyPreflight {
    let latest: ReturnType<typeof readAll> = { events: [], text: "", size: 0 };
    for (let attempt = 0; attempt < 25; attempt += 1) {
      latest = readAll(config.eventLog);
      if (latest.events.some((event) => event.t === "ready")) break;
      if (latest.events.some((event) => event.t === "read" || event.t === "error")) break;
      sleepSync(20);
    }
    const violation = latest.events.find((event) => event.t === "read" || event.t === "error") ?? null;
    const ready = latest.events.some((event) => event.t === "ready");
    if (!ready) {
      logger.warn("Privacy guard did not report ready; plugins will not be loaded.");
    }
    return {
      ready,
      events: latest.events,
      violation,
      offset: latest.size,
      ...(ready ? {} : { reason: "privacy guard did not initialize (is LD_PRELOAD blocked?)" }),
    };
  }

  start(offset: number): void {
    this.#offset = offset;
    this.#remainder = "";
    this.#timer = setInterval(() => this.#poll(), 250);
    this.#timer.unref?.();
    this.#watchdog = setInterval(() => {
      void this.#scanOpenFiles();
    }, 2000);
    this.#watchdog.unref?.();
    void this.#scanOpenFiles();
  }

  stop(): void {
    if (this.#timer) clearInterval(this.#timer);
    if (this.#watchdog) clearInterval(this.#watchdog);
    this.#timer = null;
    this.#watchdog = null;
  }

  #trigger(event: PrivacyEvent): void {
    if (this.#triggered) return;
    this.#triggered = true;
    try {
      this.#onViolation(event);
    } catch (error) {
      this.#logger.error("Privacy violation handler failed:", error);
    }
  }

  #poll(): void {
    if (this.#triggered) return;
    let stat: fs.Stats;
    try {
      stat = fs.statSync(this.#config.eventLog);
    } catch {
      this.#trigger({
        t: "error",
        message: "The privacy guard event log disappeared; failing closed.",
      });
      return;
    }
    if (stat.size < this.#offset) {
      this.#offset = 0;
      this.#remainder = "";
    }
    if (stat.size === this.#offset) return;

    let chunk: Buffer;
    try {
      const fd = fs.openSync(this.#config.eventLog, "r");
      try {
        const size = stat.size - this.#offset;
        chunk = Buffer.alloc(size);
        fs.readSync(fd, chunk, 0, size, this.#offset);
      } finally {
        fs.closeSync(fd);
      }
    } catch (error) {
      this.#logger.warn("Unable to read privacy guard event log:", error);
      return;
    }
    this.#offset += chunk.length;
    const text = this.#remainder + chunk.toString("utf8");
    const lines = text.split("\n");
    this.#remainder = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const event = JSON.parse(line) as PrivacyEvent;
        if (event.t === "read" || event.t === "error") {
          this.#trigger(event);
          return;
        }
      } catch {
        // Ignore malformed/partial events.
      }
    }
  }

  #childPids(pid: number): number[] {
    const output: number[] = [];
    try {
      const file = `/proc/${pid}/task/${pid}/children`;
      const text = fs.readFileSync(file, "utf8").trim();
      if (!text) return output;
      for (const part of text.split(/\s+/)) {
        const child = Number(part);
        if (Number.isInteger(child) && child > 0) output.push(child);
      }
    } catch {
      // Processes can exit at any time.
    }
    return output;
  }

  #collectProcesses(): number[] {
    const seen = new Set<number>();
    const queue = [process.pid];
    for (const known of this.#knownPids) {
      if (known > 0 && fs.existsSync(`/proc/${known}`)) queue.push(known);
    }
    while (queue.length) {
      const pid = queue.shift()!;
      if (seen.has(pid)) continue;
      seen.add(pid);
      this.#knownPids.add(pid);
      for (const child of this.#childPids(pid)) queue.push(child);
    }
    return [...seen];
  }

  #readFdInfo(pid: number, fd: string): number | null {
    try {
      const info = fs.readFileSync(`/proc/${pid}/fdinfo/${fd}`, "utf8");
      const match = /^flags:\s*([0-7]+)/m.exec(info);
      return match ? Number.parseInt(match[1]!, 8) : null;
    } catch {
      return null;
    }
  }

  async #scanOpenFiles(): Promise<void> {
    if (this.#scanning || this.#triggered) return;
    this.#scanning = true;
    try {
      const pids = this.#collectProcesses();
      for (const pid of pids) {
        for (const known of [...this.#knownPids]) {
          if (!fs.existsSync(`/proc/${known}`)) this.#knownPids.delete(known);
        }
        if (this.#triggered) return;
        let fds: string[];
        try {
          fds = await fs.promises.readdir(`/proc/${pid}/fd`);
        } catch {
          continue;
        }
        for (const fd of fds) {
          const flags = this.#readFdInfo(pid, fd);
          if (flags === null) continue;
          const O_WRONLY = 0o1;
          const O_PATH = 0o10000000;
          if ((flags & O_WRONLY) === O_WRONLY) continue;
          if ((flags & O_PATH) === O_PATH) continue;
          let target: string;
          try {
            target = await fs.promises.readlink(`/proc/${pid}/fd/${fd}`);
          } catch {
            continue;
          }
          if (!target.startsWith("/")) continue;
          const deleted = target.endsWith(" (deleted)");
          const cleaned = deleted ? target.slice(0, -" (deleted)".length) : target;
          if (cleaned === this.#config.eventLog) continue;
          if (!policyProtects(this.#config, cleaned)) continue;
          this.#trigger({
            t: "read",
            pid,
            path: cleaned,
            call: "open-fd",
            blocked: false,
          });
          return;
        }
      }
    } finally {
      this.#scanning = false;
    }
  }
}
