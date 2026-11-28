import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseIndexObject, parseIndexText } from "../../src/core/index-file.js";
import { normalizeManifest } from "../../src/core/manifest.js";
import { normalizeConfig } from "../../src/core/config.js";
import { buildGuardPolicy } from "../../src/core/privacy.js";
import { getPaths, defaultConfig } from "../../src/core/paths.js";
import { buildLaunchEnvironment, sanitizeLaunchArgs } from "../../src/core/runner.js";
import { sortPluginsForLoading } from "../../src/core/plugin-manager.js";
import type { InstalledPlugin, PluginManifest } from "../../src/shared/types.js";
import { examplePluginDir, projectRoot, tempDir } from "../helpers.js";

describe("plugins.json parsing", () => {
  it("accepts the documented format and optional extensions", () => {
    const parsed = parseIndexObject({
      hello: {
        Name: "Hello",
        Version: "1.0.0",
        Description: "demo",
        Author: "me",
        RepoLink: "https://github.com/me/hello.git",
        Ref: "main",
        Path: "pkg",
      },
    });
    expect(parsed.warnings).toEqual([]);
    expect(parsed.entries).toHaveLength(1);
    expect(parsed.entries[0]?.slug).toBe("hello");
    expect(parsed.entries[0]?.entry.RepoLink).toContain("github.com");
  });

  it("skips invalid entries but keeps valid ones", () => {
    const parsed = parseIndexObject({
      good: { Name: "Good", Version: "1", Description: "", Author: "", RepoLink: "https://x/y.git" },
      "bad/name": { Name: "Bad", Version: "1", RepoLink: "https://x/y.git" },
      unsafe: { Name: "Unsafe", Version: "1", RepoLink: "ext::sh -c evil" },
      traversal: { Name: "Path", Version: "1", RepoLink: "https://x/y.git", Path: "../escape" },
      noRepo: { Name: "No repo", Version: "1" },
    });
    expect(parsed.entries.map((entry) => entry.slug)).toEqual(["good"]);
    expect(parsed.warnings).toHaveLength(4);
  });

  it("rejects non-object roots and invalid JSON", () => {
    expect(() => parseIndexObject([])).toThrow(/JSON object/);
    expect(() => parseIndexText("{", "broken")).toThrow(/valid JSON/);
  });
});

describe("manifest validation", () => {
  const base = {
    slug: "demo",
    name: "Demo",
    version: "1.0.0",
    platform: ["linux"],
    injects: { main: "main.cjs" },
  };

  it("normalizes author and defaults", () => {
    const manifest = normalizeManifest({
      ...base,
      author: { name: "Author", email: "a@b.c" },
      dependencies: ["dep"],
    });
    expect(manifest.author).toBe("Author");
    expect(manifest.apiVersion).toBe("1.0");
    expect(manifest.dependencies).toEqual(["dep"]);
    expect(manifest.injects.main).toBe("main.cjs");
  });

  it("rejects unsafe paths, API 2.x, self dependencies and empty injections", () => {
    expect(() => normalizeManifest({ ...base, injects: { main: "../escape.cjs" } })).toThrow(/Unsafe/);
    expect(() => normalizeManifest({ ...base, apiVersion: "2.0" })).toThrow(/apiVersion/);
    expect(() => normalizeManifest({ ...base, dependencies: ["demo"] })).toThrow(/itself/);
    expect(() => normalizeManifest({ ...base, injects: {} })).toThrow(/at least one/);
  });

  it("rejects invalid slugs and missing slug fallback", () => {
    expect(() => normalizeManifest({ ...base, slug: "../bad" })).toThrow(/Invalid plugin name/);
    expect(() => normalizeManifest({ ...base, slug: undefined })).toThrow(/slug/);
  });
});

describe("configuration and launch hardening", () => {
  it("normalizes duplicate sources and allowed paths", () => {
    const config = normalizeConfig({
      schemaVersion: 1,
      privacy: { monitor: false, block: false, allowedPaths: ["/tmp/ok", "/tmp/ok", "/"] },
      launch: { extraArgs: ["--x"], env: { SAFE: "1", "bad-key": "x" } },
      sources: [
        { id: "a", name: "A", location: "builtin" },
        { id: "a", name: "duplicate", location: "/tmp/x" },
      ],
    });
    expect(config.privacy.monitor).toBe(false);
    expect(config.privacy.allowedPaths).toEqual(["/tmp/ok"]);
    expect(config.sources).toHaveLength(1);
    expect(config.launch.env).toEqual({ SAFE: "1" });
  });

  it("points the default official source at this repository", () => {
    const location = defaultConfig().sources[0]?.location ?? "";
    expect(location).toContain("BL-BlueLighting/PacmanNTQQ");
    expect(location).toMatch(/plugins\.json$/);
  });

  it("migrates legacy builtin official sources to the repository URL", () => {
    const config = normalizeConfig({
      schemaVersion: 1,
      sources: [{ id: "official", name: "Official", location: "builtin" }],
    });
    expect(config.sources[0]?.location).toContain("BL-BlueLighting/PacmanNTQQ");
  });

  it("strips debug flags from QQ arguments", () => {
    const args = sanitizeLaunchArgs(
      [
        "--no-sandbox",
        "--inspect=0.0.0.0:9230",
        "--remote-debugging-port",
        "9222",
        "--js-flags=--inspect",
        "--js-flags",
        "--max-old-space-size=4096",
        "x",
      ],
      true,
    );
    expect(args).toEqual(["--no-sandbox", "--js-flags", "--max-old-space-size=4096", "x"]);
  });

  it("uses an isolated HOME/profile and rejects launch env overrides", () => {
    const root = tempDir();
    try {
      const paths = getPaths(root, projectRoot);
      const config = defaultConfig();
      config.launch.env = { HOME: "/tmp/evil", SAFE_VALUE: "yes" };
      const env = buildLaunchEnvironment(paths, config, true);
      expect(env.HOME).toBe(paths.qqHome);
      expect(env.XDG_CONFIG_HOME).toBe(path.join(paths.qqHome, ".config"));
      expect(env.TMPDIR).toBe(paths.qqTmp);
      expect(env.SAFE_VALUE).toBe("yes");
      expect(env.NODE_OPTIONS).toBeUndefined();
      expect(env.ELECTRON_RUN_AS_NODE).toBeUndefined();
      expect(env.LD_PRELOAD).toContain(paths.guardLib);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("never allows the whole HOME or / as a guard exception", () => {
    const root = tempDir();
    try {
      const paths = getPaths(root, projectRoot);
      const config = defaultConfig();
      const allowedInsideHome = path.join(os.homedir(), ".config", "pacntqq-test-allowed");
      config.privacy.allowedPaths = [os.homedir(), "/", "/tmp/safe", allowedInsideHome];
      const policy = buildGuardPolicy(paths, config);
      expect(policy.allowedPaths).not.toContain(os.homedir());
      expect(policy.allowedPaths).not.toContain("/");
      expect(policy.allowedPaths).toContain(paths.pluginsDir);
      expect(policy.allowedPaths).toContain(paths.qqHome);
      expect(policy.allowedPaths).not.toContain(root);
      expect(policy.allowedPaths).not.toContain("/tmp/safe");
      expect(policy.allowedPaths).toContain(allowedInsideHome);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("dependency ordering", () => {
  function plugin(slug: string, dependencies: string[]): InstalledPlugin {
    const manifest: PluginManifest = {
      slug,
      name: slug,
      version: "1.0.0",
      platform: ["linux"],
      dependencies,
      injects: { main: "main.cjs" },
    };
    return {
      slug,
      name: slug,
      version: "1.0.0",
      description: "",
      author: "",
      repo: "/tmp/repo",
      source: "test",
      ref: null,
      commit: "0123456789abcdef",
      installedAt: new Date(0).toISOString(),
      enabled: true,
      manifest,
    };
  }

  it("sorts dependencies before dependents", () => {
    const sorted = sortPluginsForLoading([
      plugin("app", ["lib", "ui"]),
      plugin("ui", ["lib"]),
      plugin("lib", []),
    ]);
    expect(sorted.map((entry) => entry.slug)).toEqual(["lib", "ui", "app"]);
  });

  it("rejects cycles", () => {
    expect(() =>
      sortPluginsForLoading([plugin("a", ["b"]), plugin("b", ["a"])]),
    ).toThrow(/Circular/);
  });
});

describe("example plugin fixture", () => {
  it("has valid manifest paths", () => {
    const manifest = normalizeManifest(JSON.parse(fs.readFileSync(path.join(examplePluginDir, "manifest.json"), "utf8")));
    for (const relative of Object.values(manifest.injects)) {
      if (!relative) continue;
      expect(fs.existsSync(path.join(examplePluginDir, relative))).toBe(true);
    }
  });
});
