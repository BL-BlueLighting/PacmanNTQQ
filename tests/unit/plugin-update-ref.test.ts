import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { getPaths, ensureRootLayout } from "../../src/core/paths.js";
import { installPlugin, updatePlugin } from "../../src/core/plugin-manager.js";
import { loadState } from "../../src/core/state.js";
import type { MergedIndexEntry } from "../../src/shared/types.js";
import { bumpPluginVersion, makePluginRepo, projectRoot, tempDir } from "../helpers.js";

describe("plugin branch refs", () => {
  const base = tempDir("pacntqq-branch-ref-");
  afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

  it("updates Ref branches from origin/<ref>, not a stale local branch", async () => {
    const repo = makePluginRepo(path.join(base, "repos"), {
      slug: "branch-plugin",
      version: "1.0.0",
    });
    const branch = spawnSync("git", ["symbolic-ref", "--short", "HEAD"], {
      cwd: repo,
      encoding: "utf8",
    }).stdout.trim();
    expect(branch).toBeTruthy();

    const paths = getPaths(path.join(base, "data"), projectRoot);
    ensureRootLayout(paths);
    const entry: MergedIndexEntry = {
      Name: "Branch Plugin",
      Version: "1.0.0",
      Description: "branch ref fixture",
      Author: "tests",
      RepoLink: repo,
      Ref: branch,
      slug: "branch-plugin",
      sourceId: "test",
      sourceName: "Test",
      sourceLocation: path.join(base, "index.json"),
    };
    const install = await installPlugin(paths, { kind: "index", entry });
    expect(install.plugin.ref).toBe(branch);
    const oldCommit = install.plugin.commit;

    bumpPluginVersion(repo, "branch-plugin", "1.1.0");
    const updated = await updatePlugin(paths, "branch-plugin", {
      entry: { ...entry, Version: "1.1.0" },
    });
    expect(updated.plugin.commit).not.toBe(oldCommit);
    expect(updated.plugin.version).toBe("1.1.0");
    expect(loadState(paths).plugins["branch-plugin"]?.version).toBe("1.1.0");
  }, 60_000);
});
