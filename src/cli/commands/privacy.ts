import fs from "node:fs";
import path from "node:path";
import type { Command } from "commander";
import {
  clearPrivacyLock,
  describePrivacyEvent,
  lastPrivacyViolation,
  loadPrivacyLock,
  readPrivacyEvents,
  resetGuardEventLog,
} from "../../core/privacy.js";
import { loadConfig } from "../../core/config.js";
import { loadState, saveState } from "../../core/state.js";
import { PacmanError } from "../../core/errors.js";
import { getGuardPreview } from "../../core/runner.js";
import { ensureDir, nowIso } from "../../core/util.js";
import {
  abortUnlessConfirmed,
  c,
  formatDate,
  heading,
  info,
  item,
  jsonOut,
  success,
  warning,
  writeOut,
} from "../ui.js";
import { commandContext, launchIsRunning } from "../context.js";

function archiveEventLog(root: string, eventLog: string): string | null {
  if (!fs.existsSync(eventLog)) return null;
  const archiveDir = path.join(root, "logs");
  ensureDir(archiveDir, 0o700);
  const stamp = nowIso().replace(/[:.]/g, "-");
  const target = path.join(archiveDir, `privacy-incident-${stamp}.jsonl`);
  fs.copyFileSync(eventLog, target);
  fs.chmodSync(target, 0o600);
  return target;
}

export function registerPrivacyCommands(program: Command): void {
  const privacy = program.command("privacy").description("inspect or clear the privacy lock");

  privacy
    .command("status")
    .description("show privacy lock, guard policy and recent events")
    .action((_options, command) => {
      const { paths, global } = commandContext(command);
      const config = loadConfig(paths);
      const lock = loadPrivacyLock(paths);
      const events = readPrivacyEvents(paths.guardEventLog);
      const violation = lastPrivacyViolation(events);
      let preview = "";
      try {
        preview = getGuardPreview(paths);
      } catch (error) {
        preview = error instanceof Error ? error.message : String(error);
      }
      if (global.json) {
        jsonOut({
          monitor: config.privacy.monitor,
          block: config.privacy.block,
          exitOnViolation: config.privacy.exitOnViolation,
          allowedPaths: config.privacy.allowedPaths,
          lock,
          lastViolation: violation,
          eventLog: paths.guardEventLog,
          recentEvents: events.slice(-20),
        });
        return;
      }
      heading("PacmanNTQQ privacy");
      item("Monitor", config.privacy.monitor ? c.green("enabled") : c.red("disabled"));
      item("Block reads", config.privacy.block ? c.green("yes") : c.yellow("no (observe only)"));
      item("Quit on violation", config.privacy.exitOnViolation ? "yes" : "no");
      item("Event log", paths.guardEventLog);
      writeOut();
      writeOut(c.bold("Guard policy"));
      writeOut(preview.replace(/^/gm, "  "));
      writeOut();
      if (lock) {
        warning("Privacy lock is ACTIVE. Managed QQ will not launch until it is cleared.");
        item("Locked at", formatDate(lock.createdAt));
        item("QQ pid", lock.qqPid);
        item("Event", describePrivacyEvent(lock.event));
        writeOut(c.dim("  Run `pacntqq privacy unlock` after reviewing the event."));
      } else {
        success("No active privacy lock.");
      }
      if (violation) {
        writeOut();
        heading("Most recent guard event");
        writeOut(`  ${describePrivacyEvent(violation)}`);
      }
    });

  privacy
    .command("events")
    .description("show recent privacy guard events")
    .option("--limit <count>", "number of events", "30")
    .action((options, command) => {
      const { paths, global } = commandContext(command);
      const limit = Math.max(1, Math.min(1000, Number(options.limit) || 30));
      const events = readPrivacyEvents(paths.guardEventLog).slice(-limit);
      if (global.json) {
        jsonOut(events);
        return;
      }
      if (!events.length) {
        info("No privacy guard events are recorded.");
        return;
      }
      heading(`Privacy guard events (last ${events.length})`);
      for (const event of events) {
        if (event.t === "read") {
          writeOut(
            `  ${c.red("READ")} pid=${event.pid ?? "?"} ${event.path ?? "?"} ` +
            `(${event.call ?? "?"}${event.blocked ? ", blocked" : ""})`,
          );
        } else if (event.t === "error") {
          writeOut(`  ${c.red("ERR ")} ${event.message ?? "unknown guard error"}`);
        } else {
          writeOut(c.dim(`  ${event.t} pid=${event.pid ?? "?"}`));
        }
      }
    });

  privacy
    .command("unlock")
    .description("clear the privacy lock, archive evidence and disable all plugins")
    .option("--skip-archive", "do not archive the current event log")
    .option("--force", "unlock even if the managed QQ appears to be running")
    .action(async (options, command) => {
      const { paths, global } = commandContext(command);
      const lock = loadPrivacyLock(paths);
      if (!lock) {
        if (global.json) {
          jsonOut({ unlocked: false, reason: "no active privacy lock" });
          return;
        }
        info("No privacy lock is active.");
        return;
      }
      if (launchIsRunning(paths).running && !options.force) {
        throw new PacmanError("Managed QQ is still running.", {
          code: "QQ_RUNNING",
          hint: "Close QQ and retry, or pass --force.",
        });
      }

      if (!global.json) {
        heading("Privacy lock review");
        item("Locked at", formatDate(lock.createdAt));
        item("Reason", describePrivacyEvent(lock.event));
        item("Recorded QQ pid", lock.qqPid);
        writeOut(c.dim("  Unlocking disables every plugin. You must enable them manually afterwards."));
      }
      await abortUnlessConfirmed(
        "I understand the detected access and want to clear the lock?",
        { yes: global.yes },
      );

      const archive = options.skipArchive
        ? null
        : archiveEventLog(paths.root, paths.guardEventLog);
      const state = loadState(paths);
      const disabled: string[] = [];
      for (const plugin of Object.values(state.plugins)) {
        if (plugin.enabled) {
          plugin.enabled = false;
          disabled.push(plugin.slug);
        }
      }
      saveState(paths, state);
      clearPrivacyLock(paths);
      resetGuardEventLog(paths);

      if (global.json) {
        jsonOut({ unlocked: true, archived: archive, disabledPlugins: disabled });
        return;
      }
      success("Privacy lock cleared. All plugins were disabled.");
      if (archive) writeOut(`  Evidence archived to ${archive}`);
      if (disabled.length) {
        warning(`Re-enable only plugins you trust: ${disabled.join(", ")}`);
      } else {
        writeOut(c.dim("  Enable plugins explicitly with `pacntqq enable <plugin>`."));
      }
      writeOut(c.dim("  Next launch: pacntqq run"));
    });
}
