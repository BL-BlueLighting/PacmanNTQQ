import type { Logger } from "../shared/types.js";

type Listener = (...args: any[]) => void;

interface ListenerEntry {
  plugin: string;
  listener: Listener;
}

export class HookBus {
  readonly #listeners = new Map<string, Set<ListenerEntry>>();
  readonly #logger: Logger;

  constructor(logger: Logger) {
    this.#logger = logger;
  }

  on(plugin: string, event: string, listener: Listener): () => void {
    const entries = this.#listeners.get(event) ?? new Set<ListenerEntry>();
    const entry: ListenerEntry = { plugin, listener };
    entries.add(entry);
    this.#listeners.set(event, entries);
    return () => {
      entries.delete(entry);
      if (!entries.size) this.#listeners.delete(event);
    };
  }

  once(plugin: string, event: string, listener: Listener): () => void {
    const remove = this.on(plugin, event, (...args) => {
      remove();
      listener(...args);
    });
    return remove;
  }

  off(plugin: string, event: string, listener: Listener): void {
    const entries = this.#listeners.get(event);
    if (!entries) return;
    for (const entry of entries) {
      if (entry.plugin === plugin && entry.listener === listener) entries.delete(entry);
    }
    if (!entries.size) this.#listeners.delete(event);
  }

  emit(event: string, ...args: unknown[]): void {
    const entries = this.#listeners.get(event);
    if (!entries) return;
    for (const entry of [...entries]) {
      try {
        entry.listener(...args);
      } catch (error) {
        this.#logger.error(`Hook "${event}" from plugin "${entry.plugin}" failed:`, error);
      }
    }
  }

  removePlugin(plugin: string): void {
    for (const [event, entries] of this.#listeners) {
      for (const entry of entries) {
        if (entry.plugin === plugin) entries.delete(entry);
      }
      if (!entries.size) this.#listeners.delete(event);
    }
  }

  clear(): void {
    this.#listeners.clear();
  }
}
