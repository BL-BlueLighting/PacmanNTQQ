import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { PacmanConfig, PacmanState } from "../shared/types.js";
import { loadConfig } from "./config.js";
import {
  compilePrivacyGuard,
  hasPrivacyGuard,
  privacyGuardIsCurrent,
  runtimeAssetDir,
} from "./host.js";
import { gitAvailable } from "./git.js";
import { validatePluginForEnable } from "./plugin-manager.js";
import { loadState } from "./state.js";
import { describeCache } from "./sources.js";
import type { PacmanPaths } from "./paths.js";
import { ensureDir, isAlive, readJsonIfExists } from "./util.js";

export type CheckStatus = "ok" | "warn" | "fail";

export interface DoctorCheck {
  id: string;
  title: string;
  status: CheckStatus;
  detail?: string;
}

interface LaunchLockLike {
  pid?: number;
}

function check(status: CheckStatus, id: string, title: string, detail?: string): DoctorCheck {
  return { id, title, status, ...(detail ? { detail } : {}) };
}

function detectCompiler(): string | null {
  const candidates = [process.env.CC, "cc", "gcc", "clang"].filter(
    (value): value is string => Boolean(value),
  );
  for (const candidate of candidates) {
    try {
      const result = spawnSync(candidate, ["--version"], {
        encoding: "utf8",
        timeout: 5000,
      });
      if (result.status === 0) return candidate;
    } catch {
      // Try the next compiler.
    }
  }
  return null;
}

async function guardSelfTest(paths: PacmanPaths, guardLib: string): Promise<DoctorCheck> {
  if (!fs.existsSync(guardLib)) {
    return check("fail", "guard-selftest", "Privacy guard self-test", "guard library not built");
  }
  const root = path.join(paths.tmpDir, `guard-selftest-${process.pid}-${Date.now()}`);
  const libDir = path.join(root, "lib");
  const homeDir = path.join(root, "home");
  const allowedDir = path.join(root, "allowed");
  const eventLog = path.join(root, "events.jsonl");
  try {
    ensureDir(root, 0o700);
    ensureDir(libDir, 0o700);
    ensureDir(homeDir, 0o700);
    ensureDir(allowedDir, 0o700);
    const testLib = path.join(libDir, "libqqguard.so");
    fs.copyFileSync(guardLib, testLib);
    const secret = path.join(homeDir, "secret.txt");
    fs.writeFileSync(secret, "PACNTQQ_GUARD_SELFTEST\n", { mode: 0o600 });
    fs.writeFileSync(
      path.join(libDir, "guard.conf"),
      `home=${homeDir}\nevent_log=${eventLog}\nblock=1\nallow=${allowedDir}\n`,
      { mode: 0o600 },
    );
    const cat = ["/bin/cat", "/usr/bin/cat"].find((candidate) => fs.existsSync(candidate));
    if (!cat) {
      return check("warn", "guard-selftest", "Privacy guard self-test", "cat binary not found");
    }
    const outcome = await new Promise<{ status: number | null; stdout: string }>((resolve) => {
      const child = spawn(cat, [secret], {
        env: { ...process.env, LD_PRELOAD: testLib },
        stdio: ["ignore", "pipe", "ignore"],
      });
      let stdout = "";
      let settled = false;
      const finish = (value: { status: number | null; stdout: string }): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      };
      const timer = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // Ignore.
        }
        finish({ status: -1, stdout });
      }, 5000);
      child.stdout?.on("data", (chunk: Buffer) => {
        stdout += chunk.toString();
      });
      child.on("error", () => finish({ status: -1, stdout: "" }));
      child.on("close", (status) => finish({ status, stdout }));
    });
    const events = fs.existsSync(eventLog) ? fs.readFileSync(eventLog, "utf8") : "";
    const blocked = outcome.status !== 0 && !outcome.stdout.includes("PACNTQQ_GUARD_SELFTEST");
    const reported = events.includes("\"t\":\"read\"");
    if (blocked && reported) {
      return check("ok", "guard-selftest", "Privacy guard self-test", "read denied and reported");
    }
    return check(
      "fail",
      "guard-selftest",
      "Privacy guard self-test",
      `guard did not block/report (exit ${outcome.status}, read=${Boolean(outcome.stdout)}, event=${reported})`,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function checkPermissions(paths: PacmanPaths): DoctorCheck {
  const issues: string[] = [];
  for (const file of [paths.configFile, paths.stateFile]) {
    if (!fs.existsSync(file)) continue;
    const mode = fs.statSync(file).mode & 0o777;
    if (mode & 0o077) issues.push(`${path.basename(file)} mode ${mode.toString(8)}`);
  }
  for (const dir of [paths.root, paths.guardDir, paths.pluginDataDir]) {
    if (!fs.existsSync(dir)) continue;
    const mode = fs.statSync(dir).mode & 0o777;
    if (mode & 0o077) issues.push(`${path.basename(dir)}/ mode ${mode.toString(8)}`);
  }
  return issues.length
    ? check("warn", "permissions", "Data permissions", issues.join(", "))
    : check("ok", "permissions", "Data permissions");
}

function checkRuntimeAssets(paths: PacmanPaths): DoctorCheck {
  const dir = runtimeAssetDir(paths);
  const missing = ["main.cjs", "preload.cjs", "renderer.mjs"].filter(
    (name) => !fs.existsSync(path.join(dir, name)),
  );
  return missing.length
    ? check("fail", "loader-assets", "Loader assets", `missing: ${missing.join(", ")} in ${dir}`)
    : check("ok", "loader-assets", "Loader assets", dir);
}

function checkPlugins(paths: PacmanPaths, state: PacmanState): DoctorCheck {
  const errors: string[] = [];
  for (const plugin of Object.values(state.plugins)) {
    if (!plugin.enabled) continue;
    try {
      validatePluginForEnable(paths, plugin);
    } catch (error) {
      errors.push(`${plugin.slug}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return errors.length
    ? check("fail", "plugins", "Enabled plugins", errors.join(" | "))
    : check("ok", "plugins", "Enabled plugins");
}

function checkSources(paths: PacmanPaths, config: PacmanConfig): DoctorCheck {
  if (!config.sources.length) {
    return check("warn", "sources", "Plugin sources", "no sources configured");
  }
  const details: string[] = [];
  let stale = 0;
  for (const source of config.sources) {
    const meta = describeCache(paths, source);
    if (!meta) details.push(`${source.id}: not synced`);
    else {
      if (meta.stale) stale += 1;
      details.push(`${source.id}: ${meta.count} entries${meta.stale ? " (stale)" : ""}`);
    }
  }
  return check(
    stale ? "warn" : "ok",
    "sources",
    "Plugin sources",
    details.join(", "),
  );
}

function checkHost(paths: PacmanPaths, state: PacmanState): DoctorCheck[] {
  if (!state.host) {
    return [check("fail", "host", "Hosted QQ", "PacmanNTQQ has not been initialized")];
  }
  const checks: DoctorCheck[] = [];
  checks.push(
    fs.existsSync(paths.qqBinary)
      ? check("ok", "host-binary", "Hosted QQ binary", state.host.qqVersion)
      : check("fail", "host-binary", "Hosted QQ binary", paths.qqBinary),
  );
  try {
    const pkg = readJsonIfExists<{ main?: string }>(path.join(paths.hostAppDir, "package.json"));
    checks.push(
      pkg?.main === "./pacntqq/bootstrap.cjs"
        ? check("ok", "host-main", "Hosted QQ entrypoint")
        : check("fail", "host-main", "Hosted QQ entrypoint", `package.json main is ${pkg?.main ?? "missing"}`),
    );
  } catch (error) {
    checks.push(check("fail", "host-main", "Hosted QQ entrypoint", String(error)));
  }
  checks.push(
    fs.existsSync(paths.hostUiDir)
      ? check("ok", "host-loader", "Loader installed", paths.hostUiDir)
      : check("fail", "host-loader", "Loader installed", "host pacntqq directory missing"),
  );
  return checks;
}

function checkLaunchLock(paths: PacmanPaths): DoctorCheck {
  const lock = readJsonIfExists<LaunchLockLike>(paths.launchLockFile);
  if (!lock) return check("ok", "launch-lock", "Running instance", "not running");
  if (typeof lock.pid === "number" && isAlive(lock.pid)) {
    return check("warn", "launch-lock", "Running instance", `pacntqq pid ${lock.pid}`);
  }
  return check("warn", "launch-lock", "Running instance", "stale launch lock (will be cleaned)");
}

export async function runDoctor(paths: PacmanPaths): Promise<DoctorCheck[]> {
  const checks: DoctorCheck[] = [];
  const major = Number(process.versions.node.split(".")[0] ?? 0);
  checks.push(
    major >= 20
      ? check("ok", "node", "Node.js", process.versions.node)
      : check("fail", "node", "Node.js", `${process.versions.node} (need >= 20)`),
  );
  checks.push(
    (await gitAvailable())
      ? check("ok", "git", "git")
      : check("fail", "git", "git", "git not available"),
  );
  const compiler = detectCompiler();
  checks.push(
    compiler
      ? check("ok", "compiler", "C compiler", compiler)
      : check("fail", "compiler", "C compiler", "no cc/gcc/clang found"),
  );

  let config: PacmanConfig;
  let state: PacmanState;
  try {
    config = loadConfig(paths);
    state = loadState(paths);
  } catch (error) {
    checks.push(check("fail", "state", "Configuration", error instanceof Error ? error.message : String(error)));
    return checks;
  }

  checks.push(...checkHost(paths, state));
  checks.push(checkRuntimeAssets(paths));

  if (!privacyGuardIsCurrent(paths) && compiler) {
    const compiled = compilePrivacyGuard(paths);
    checks.push(
      compiled.ok
        ? check("ok", "guard-build", "Privacy guard build", `compiled with ${compiled.compiler}`)
        : check("fail", "guard-build", "Privacy guard build", compiled.output),
    );
  } else if (privacyGuardIsCurrent(paths)) {
    checks.push(check("ok", "guard-build", "Privacy guard build"));
  } else if (hasPrivacyGuard(paths)) {
    checks.push(check("fail", "guard-build", "Privacy guard build", "stale source hash and no compiler"));
  } else {
    checks.push(check("fail", "guard-build", "Privacy guard build", "library missing"));
  }
  if (config.privacy.monitor) checks.push(await guardSelfTest(paths, paths.guardLib));
  else checks.push(check("warn", "guard-selftest", "Privacy guard", "monitoring disabled by config"));
  checks.push(checkPlugins(paths, state));
  checks.push(checkSources(paths, config));
  checks.push(checkPermissions(paths));
  checks.push(checkLaunchLock(paths));
  if (fs.existsSync(paths.privacyLockFile)) {
    checks.push(check("warn", "privacy-lock", "Privacy lock", "active; QQ will not start until unlocked"));
  } else {
    checks.push(check("ok", "privacy-lock", "Privacy lock", "none"));
  }
  return checks;
}

