import path from "node:path";
import type { Command } from "commander";
import { commandContext, launchIsRunning } from "../context.js";
import {
  compilePrivacyGuard,
  hasPrivacyGuard,
  initializeHost,
  privacyGuardIsCurrent,
} from "../../core/host.js";
import { loadConfig, saveConfig } from "../../core/config.js";
import { ensureRootLayout } from "../../core/paths.js";
import { loadState } from "../../core/state.js";
import { loadPrivacyLock, lastPrivacyViolation, readPrivacyEvents } from "../../core/privacy.js";
import { runManagedQQ } from "../../core/runner.js";
import { syncSources } from "../../core/sources.js";
import { projectVersion } from "../../core/version.js";
import { runDoctor } from "../../core/doctor.js";
import { PacmanError } from "../../core/errors.js";
import { readJsonIfExists } from "../../core/util.js";
import {
  c,
  failure,
  heading,
  info,
  item,
  jsonOut,
  printWarnings,
  success,
  warning,
  writeOut,
} from "../ui.js";

export function registerHostCommands(program: Command): void {
  program
    .command("init")
    .description("copy the installed Linux QQ into a managed host and install the loader")
    .option("--qq <path>", "path to a clean QQ installation (default: auto-detect)")
    .option("--force", "replace an existing managed QQ copy; plugin data is preserved")
    .option("--no-monitor", "explicitly disable the privacy guard (not recommended)")
    .action(async (options, command) => {
      const { paths } = commandContext(command);
      ensureRootLayout(paths);
      const config = loadConfig(paths, { create: true });
      const running = launchIsRunning(paths);
      if (running.running) {
        throw new PacmanError(
          `Cannot reinitialize while the managed QQ is running (pid ${running.pid}).`,
          { code: "QQ_RUNNING", hint: "Close QQ first." },
        );
      }

      info("Preparing the managed QQ copy. This can copy several hundred MiB...");
      const result = await initializeHost(paths, {
        ...(options.qq || config.qqSource
          ? { qqPath: options.qq ?? config.qqSource }
          : {}),
        force: Boolean(options.force),
      });
      config.qqSource = result.source.rootDir;
      if (options.monitor === false) {
        config.privacy.monitor = false;
        warning(
          "Privacy monitoring is disabled by request. PacmanNTQQ will not auto-disable on unexpected reads.",
        );
      }
      saveConfig(paths, config);

      success(
        `Managed QQ ${result.state.host?.qqVersion ?? result.source.packageJson.version ?? "unknown"} installed at ${paths.qqDir}`,
      );

      const guard = compilePrivacyGuard(paths);
      if (guard.ok) {
        success(`Privacy guard compiled with ${guard.compiler ?? "cc"}.`);
      } else if (config.privacy.monitor) {
        warning("Privacy guard compilation failed. QQ will refuse to launch until this is fixed.");
        writeOut(c.dim(guard.output ?? ""));
        writeOut(c.dim("  Install a C compiler, then run `pacntqq doctor`."));
      } else {
        warning("Privacy guard compilation failed (monitoring is disabled).");
      }

      const sync = await syncSources(paths);
      printWarnings(sync.warnings);
      if (sync.failed) {
        warning("Some plugin sources could not be synchronized; cached data may still work.");
      }

      if (loadPrivacyLock(paths)) {
        warning("A privacy lock is active. Run `pacntqq privacy status` before launching.");
      }

      writeOut();
      success("PacmanNTQQ initialized.");
      writeOut(`  Next: ${c.cyan("pacntqq sync")}`);
      writeOut(`        ${c.cyan("pacntqq search")}`);
      writeOut(`        ${c.cyan("pacntqq install <plugin>")}`);
      writeOut(`        ${c.cyan("pacntqq enable <plugin>")}`);
      writeOut(`        ${c.cyan("pacntqq run")}`);
      writeOut(c.dim("  Your normal QQ installation and ~/.config/QQ were not modified."));
    });

  program
    .command("run")
    .description("launch the managed QQ with the loader and privacy guard")
    .argument("[qqArgs...]", "extra arguments for QQ; put QQ flags after --")
    .option("-q, --quiet", "hide the launch banner")
    .allowUnknownOption(true)
    .action(async (qqArgs: string[], options, command) => {
      const { paths, global } = commandContext(command);
      if (global.json) {
        throw new PacmanError("`run` cannot be used with --json because QQ owns the terminal.");
      }
      const result = await runManagedQQ(paths, {
        qqArgs,
        quiet: Boolean(options.quiet),
      });
      process.exitCode = result.exitCode;
    });

  program
    .command("status")
    .description("show host, loader, privacy and plugin status")
    .action((_options, command) => {
      const { paths, global } = commandContext(command);
      const config = loadConfig(paths);
      const state = loadState(paths);
      const startup = loadPrivacyLock(paths);
      const running = launchIsRunning(paths);
      const events = readPrivacyEvents(paths.guardEventLog);
      const violation = lastPrivacyViolation(events);
      const hostPackage = readJsonIfExists<{ main?: string }>(
        path.join(paths.hostAppDir, "package.json"),
      );

      const infoObject = {
        root: paths.root,
        initialized: Boolean(state.host),
        qq: state.host
          ? {
              version: state.host.qqVersion,
              path: paths.qqDir,
              source: state.host.sourcePath,
              loaderVersion: state.host.loaderVersion,
              entrypointPatched: hostPackage?.main === "./pacntqq/bootstrap.cjs",
            }
          : null,
        plugins: {
          installed: Object.keys(state.plugins).length,
          enabled: Object.values(state.plugins).filter((plugin) => plugin.enabled).length,
        },
        privacy: {
          monitor: config.privacy.monitor,
          block: config.privacy.block,
          exitOnViolation: config.privacy.exitOnViolation,
          guardBuilt: hasPrivacyGuard(paths),
          guardCurrent: privacyGuardIsCurrent(paths),
          locked: Boolean(startup),
          lock: startup,
          lastViolation: violation,
        },
        sources: config.sources,
        running,
        loaderVersion: projectVersion(),
      };

      if (global.json) {
        jsonOut(infoObject);
        return;
      }

      heading("PacmanNTQQ status");
      item("Data root", paths.root);
      item("Loader version", projectVersion());
      if (state.host) {
        item("QQ version", state.host.qqVersion);
        item("Managed QQ", paths.qqDir);
        item("Daily QQ untouched", c.green("yes (isolated HOME/profile)"));
        item("Host source", state.host.sourcePath);
        item("Installed plugins", Object.keys(state.plugins).length);
        item("Enabled plugins", Object.values(state.plugins).filter((plugin) => plugin.enabled).length);
      } else {
        item("Initialized", c.yellow("no"));
      }
      item("Privacy monitor", config.privacy.monitor ? c.green("enabled") : c.red("disabled"));
      item("Privacy blocking", config.privacy.block ? c.green("enabled") : c.yellow("observe only"));
      item(
        "Guard library",
        privacyGuardIsCurrent(paths)
          ? c.green("built")
          : hasPrivacyGuard(paths)
            ? c.yellow("stale (will rebuild)")
            : c.yellow("missing"),
      );
      item("Running", running.running ? c.green(`yes (pid ${running.pid})`) : "no");
      if (startup) {
        warning("PacmanNTQQ is privacy-locked and will not launch until unlocked.");
        if (startup.event) {
          const event = startup.event;
          warning(`Last event: ${event.path ?? event.message ?? event.t}`);
        }
      }
      if (!state.host) {
        writeOut(c.dim("Run `pacntqq init --qq /opt/QQ` to initialize."));
      }
    });

  program
    .command("doctor")
    .description("diagnose host, guard, plugins and data permissions")
    .action(async (_options, command) => {
      const { paths, global } = commandContext(command);
      const checks = await runDoctor(paths);
      const failed = checks.filter((check) => check.status === "fail");
      if (global.json) {
        jsonOut({ ok: failed.length === 0, checks });
        if (failed.length) process.exitCode = 1;
        return;
      }
      heading("PacmanNTQQ doctor");
      for (const check of checks) {
        const label = check.status === "ok"
          ? c.green("ok  ")
          : check.status === "warn"
            ? c.yellow("warn")
            : c.red("fail");
        writeOut(`  ${label}  ${check.title}${check.detail ? c.dim(` — ${check.detail}`) : ""}`);
      }
      writeOut();
      if (failed.length) {
        failure(`${failed.length} check(s) failed.`);
        process.exitCode = 1;
      } else {
        success("All blocking checks passed.");
      }
    });
}
