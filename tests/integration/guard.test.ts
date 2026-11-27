import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { compilePrivacyGuard } from "../../src/core/host.js";
import { getPaths } from "../../src/core/paths.js";
import { projectRoot, tempDir } from "../helpers.js";

const hasCompiler = ["cc", "gcc", "clang"].some((compiler) => {
  const result = spawnSync(compiler, ["--version"], { encoding: "utf8", timeout: 5000 });
  return result.status === 0;
});

describe.skipIf(!hasCompiler)("native privacy guard", () => {
  const base = tempDir("pacntqq-guard-");
  afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

  it("blocks and reports reads below the configured home", () => {
    const paths = getPaths(path.join(base, "data"), projectRoot);
    const compiled = compilePrivacyGuard(paths);
    expect(compiled.ok, compiled.output).toBe(true);

    const libDir = path.join(base, "lib");
    const fakeHome = path.join(base, "fake-home");
    const allowed = path.join(base, "allowed");
    fs.mkdirSync(libDir, { recursive: true });
    fs.mkdirSync(fakeHome, { recursive: true });
    fs.mkdirSync(allowed, { recursive: true });
    const lib = path.join(libDir, "libqqguard.so");
    fs.copyFileSync(paths.guardLib, lib);
    const eventLog = path.join(base, "events.jsonl");
    fs.writeFileSync(
      path.join(libDir, "guard.conf"),
      [
        `home=${fakeHome}`,
        `event_log=${eventLog}`,
        "block=1",
        `allow=${allowed}`,
      ].join("\n") + "\n",
      { mode: 0o600 },
    );
    const secret = path.join(fakeHome, "secret.txt");
    const publicFile = path.join(allowed, "ok.txt");
    fs.writeFileSync(secret, "TOP-SECRET-GUARD-TEST\n", { mode: 0o600 });
    fs.writeFileSync(publicFile, "allowed\n", { mode: 0o600 });

    const cat = ["/bin/cat", "/usr/bin/cat"].find((candidate) => fs.existsSync(candidate));
    expect(cat).toBeTruthy();

    const env = { ...process.env, LD_PRELOAD: lib };
    const denied = spawnSync(cat!, [secret], { encoding: "utf8", env, timeout: 10_000 });
    expect(denied.status).not.toBe(0);
    expect(denied.stdout).not.toContain("TOP-SECRET-GUARD-TEST");
    const events = fs.readFileSync(eventLog, "utf8");
    expect(events).toContain("\"t\":\"ready\"");
    expect(events).toContain("\"t\":\"read\"");
    expect(events).toContain(secret);
    expect(events).toContain("\"blocked\":true");

    const permitted = spawnSync(cat!, [publicFile], { encoding: "utf8", env, timeout: 10_000 });
    expect(permitted.status).toBe(0);
    expect(permitted.stdout).toContain("allowed");
  }, 60_000);
});
