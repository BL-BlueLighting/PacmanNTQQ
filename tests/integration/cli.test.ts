import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  assertCliOk,
  bumpPluginVersion,
  makeFakeHome,
  makeFakeQQ,
  makePluginRepo,
  readJson,
  runCli,
  tempDir,
  writeIndex,
} from "../helpers.js";

const hasCompiler = ["cc", "gcc", "clang"].some((compiler) => {
  const result = spawnSync(compiler, ["--version"], { encoding: "utf8", timeout: 5000 });
  return result.status === 0;
});

interface State {
  host: { qqVersion: string } | null;
  plugins: Record<string, { slug: string; version: string; enabled: boolean; commit: string; ref: string | null }>;
}

describe.skipIf(!hasCompiler)("pacntqq CLI lifecycle", () => {
  const base = tempDir("pacntqq-cli-");
  const home = makeFakeHome(base);
  const root = path.join(base, "data");
  const fakeQQ = makeFakeQQ(base, { version: "9.9.9-cli" });
  let sourceIndex = "";

  beforeAll(() => {
    const init = runCli(root, ["init", "--qq", fakeQQ.root, "--yes"], { home });
    assertCliOk(init, "init");
    sourceIndex = path.join(base, "source", "plugins.json");
    const pluginRepo = makePluginRepo(path.join(base, "repos"), {
      slug: "test-plugin",
      version: "1.0.0",
    });
    writeIndex(sourceIndex, {
      "test-plugin": {
        Name: "Test Plugin",
        Version: "1.0.0",
        Description: "integration fixture",
        Author: "tests",
        RepoLink: pluginRepo,
      },
    });
  }, 120_000);

  afterAll(() => {
    fs.rmSync(base, { recursive: true, force: true });
  });

  it("installs the loader into a private QQ copy", () => {
    const state = readJson<State>(path.join(root, "state.json"));
    expect(state.host?.qqVersion).toBe("9.9.9-cli");
    const hostedPackage = readJson<{ main: string }>(
      path.join(root, "qq", "resources", "app", "package.json"),
    );
    expect(hostedPackage.main).toBe("./pacntqq/bootstrap.cjs");
    expect(fs.existsSync(path.join(root, "qq", "resources", "app", "pacntqq", "loader", "main.cjs"))).toBe(true);
    expect(fs.existsSync(path.join(root, "guard", "libqqguard.so"))).toBe(true);
    expect(fs.existsSync(path.join(home, ".config", "QQ"))).toBe(false);
  });

  it("searches the bundled index and installs disabled by default", () => {
    const search = runCli(root, ["search", "hello"], { home });
    assertCliOk(search, "search");
    expect(search.stdout).toContain("pacman-hello");

    const install = runCli(root, ["install", "pacman-hello", "--yes"], { home });
    assertCliOk(install, "install");
    expect(install.stdout).toContain("disabled");
    const state = readJson<State>(path.join(root, "state.json"));
    expect(state.plugins["pacman-hello"]?.enabled).toBe(false);
    expect(fs.existsSync(path.join(root, "plugins", "pacman-hello", ".git"))).toBe(true);

    const enable = runCli(root, ["enable", "pacman-hello"], { home });
    assertCliOk(enable, "enable");
    expect(readJson<State>(path.join(root, "state.json")).plugins["pacman-hello"]?.enabled).toBe(true);

    const disable = runCli(root, ["disable", "pacman-hello"], { home });
    assertCliOk(disable, "disable");
    expect(readJson<State>(path.join(root, "state.json")).plugins["pacman-hello"]?.enabled).toBe(false);
  }, 60_000);

  it("passes the doctor checks", () => {
    const doctor = runCli(root, ["doctor", "--json"], { home, timeoutMs: 60_000 });
    assertCliOk(doctor, "doctor");
    const parsed = JSON.parse(doctor.stdout) as {
      ok: boolean;
      checks: Array<{ id: string; status: string; detail?: string }>;
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.checks.find((check) => check.id === "guard-selftest")?.status).toBe("ok");
  }, 60_000);

  it("adds a custom source, installs a tagged version and updates it via git", () => {
    const add = runCli(root, ["source", "add", "localtest", sourceIndex, "--name", "Local Test"], { home });
    assertCliOk(add, "source add");
    expect(add.stdout).toContain("Added source localtest");

    const install = runCli(root, ["install", "test-plugin", "--yes"], { home });
    assertCliOk(install, "install test-plugin");
    let state = readJson<State>(path.join(root, "state.json"));
    expect(state.plugins["test-plugin"]?.version).toBe("1.0.0");
    expect(state.plugins["test-plugin"]?.ref).toBe("v1.0.0");
    expect(state.plugins["test-plugin"]?.enabled).toBe(false);

    assertCliOk(runCli(root, ["enable", "test-plugin"], { home }), "enable test-plugin");

    const repo = path.join(base, "repos", "test-plugin");
    bumpPluginVersion(repo, "test-plugin", "1.1.0");
    writeIndex(sourceIndex, {
      "test-plugin": {
        Name: "Test Plugin",
        Version: "1.1.0",
        Description: "integration fixture",
        Author: "tests",
        RepoLink: repo,
      },
    });

    const update = runCli(root, ["update", "test-plugin"], { home });
    assertCliOk(update, "update test-plugin");
    expect(update.stdout).toContain("1.0.0 -> 1.1.0");
    state = readJson<State>(path.join(root, "state.json"));
    expect(state.plugins["test-plugin"]?.version).toBe("1.1.0");
    expect(state.plugins["test-plugin"]?.enabled).toBe(true);
    expect(state.plugins["test-plugin"]?.ref).toBe("v1.1.0");
  }, 60_000);

  it("removes plugins and optional data", () => {
    const dataDir = path.join(root, "plugin-data", "test-plugin");
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, "keep.txt"), "x");

    const remove = runCli(root, ["remove", "test-plugin", "--purge", "--yes"], { home });
    assertCliOk(remove, "remove");
    const state = readJson<State>(path.join(root, "state.json"));
    expect(state.plugins["test-plugin"]).toBeUndefined();
    expect(fs.existsSync(path.join(root, "plugins", "test-plugin"))).toBe(false);
    expect(fs.existsSync(dataDir)).toBe(false);

    const list = runCli(root, ["list"], { home });
    assertCliOk(list, "list");
    expect(list.stdout).not.toContain("test-plugin");
  }, 30_000);

  it("reports status as JSON", () => {
    const status = runCli(root, ["status", "--json"], { home });
    assertCliOk(status, "status");
    const parsed = JSON.parse(status.stdout) as {
      initialized: boolean;
      qq: { entrypointPatched: boolean } | null;
      privacy: { guardBuilt: boolean; locked: boolean };
    };
    expect(parsed.initialized).toBe(true);
    expect(parsed.qq?.entrypointPatched).toBe(true);
    expect(parsed.privacy.guardBuilt).toBe(true);
    expect(parsed.privacy.locked).toBe(false);
  });
});
