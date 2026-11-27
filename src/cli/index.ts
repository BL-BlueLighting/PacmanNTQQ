import { Command } from "commander";
import { commandContext } from "./context.js";
import { PacmanError } from "../core/errors.js";
import { projectVersion } from "../core/version.js";
import { registerHostCommands } from "./commands/host.js";
import { registerPluginCommands } from "./commands/plugins.js";
import { registerSourceCommands } from "./commands/sources.js";
import { registerPrivacyCommands } from "./commands/privacy.js";
import { c, writeErr } from "./ui.js";

const program = new Command();

program
  .name("pacntqq")
  .description("PacmanNTQQ: a pacman-style, git-backed plugin manager for an isolated Linux QQNT")
  .version(projectVersion(), "-v, --version")
  .option("--root <dir>", "PacmanNTQQ data directory (default: $XDG_DATA_HOME/pacmanntqq)")
  .option("-y, --yes", "assume yes for all confirmation prompts")
  .option("--json", "emit machine-readable JSON where supported")
  .showHelpAfterError()
  .addHelpText(
    "after",
    [
      "",
      "Safety:",
      "  Plugins are installed disabled and run with your full user privileges.",
      "  Install only plugins whose source you trust.",
      "",
      "QQ / account risk:",
      "  QQ may consider modified clients a violation of its terms. Use a dedicated",
      "  account and the isolated PacmanNTQQ host. Anti-detection is best-effort only.",
      "",
      "Examples:",
      "  pacntqq init --qq /opt/QQ",
      "  pacntqq source add community https://example.org/plugins.json",
      "  pacntqq sync && pacntqq search",
      "  pacntqq install my-plugin --yes",
      "  pacntqq enable my-plugin",
      "  pacntqq run",
      "",
    ].join("\n"),
  );

registerHostCommands(program);
registerPluginCommands(program);
registerSourceCommands(program);
registerPrivacyCommands(program);

program
  .command("where")
  .description("print the current PacmanNTQQ data directory")
  .action((_options, command) => {
    const { paths } = commandContext(command);
    process.stdout.write(`${paths.root}\n`);
  });

program
  .command("completion")
  .description("print a basic bash completion snippet")
  .action(() => {
    process.stdout.write(`complete -W "init run status doctor list search info install remove enable disable update sync source privacy where completion" pacntqq\n`);
  });

function isPacmanError(error: unknown): error is PacmanError {
  return error instanceof PacmanError;
}

async function main(): Promise<void> {
  if (process.platform !== "linux") {
    writeErr(`${c.red("error:")} PacmanNTQQ only supports Linux.`);
    process.exitCode = 1;
    return;
  }
  if (process.argv.length <= 2) {
    program.help();
    return;
  }
  try {
    await program.parseAsync(process.argv);
  } catch (error) {
    if (isPacmanError(error)) {
      writeErr(`${c.red("error:")} ${error.message}`);
      if (error.hint) writeErr(c.dim(`  ${error.hint}`));
      process.exitCode = error.exitCode;
      return;
    }
    if (error instanceof Error) {
      writeErr(`${c.red("error:")} ${error.message}`);
      if (process.env.PACNTQQ_DEBUG) writeErr(error.stack ?? "");
      process.exitCode = 1;
      return;
    }
    writeErr(`${c.red("error:")} ${String(error)}`);
    process.exitCode = 1;
  }
}

void main();

