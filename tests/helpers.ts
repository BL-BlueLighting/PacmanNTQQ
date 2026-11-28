import { spawnSync } from "node:child_process";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const cliBundle = path.join(projectRoot, "dist", "pacntqq.cjs");
export const examplePluginDir = path.join(projectRoot, "tests", "fixtures", "hello-plugin");

export interface CliResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

export function tempDir(prefix = "pacntqq-test-"): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function makeFakeHome(base: string): string {
  const home = path.join(base, "home");
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  return home;
}

export interface FakeQQOptions {
  version?: string;
  originalMain?: string;
  binary?: string;
}

export function makeFakeQQ(base: string, options: FakeQQOptions = {}): {
  root: string;
  binary: string;
  appDir: string;
} {
  const root = path.join(base, "fakeqq");
  const appDir = path.join(root, "resources", "app");
  const asarDir = path.join(appDir, "application.asar", "app_launcher");
  fs.mkdirSync(asarDir, { recursive: true });
  fs.writeFileSync(
    path.join(asarDir, "index.js"),
    options.originalMain ?? `"use strict";\nmodule.exports = {};\n`,
  );
  fs.writeFileSync(
    path.join(appDir, "package.json"),
    JSON.stringify(
      {
        name: "QQ",
        version: options.version ?? "9.9.9-test",
        productName: "QQ",
        main: "./application.asar/app_launcher/index.js",
      },
      null,
      2,
    ),
  );
  const binary = path.join(root, "qq");
  fs.writeFileSync(
    binary,
    options.binary ?? "#!/bin/sh\necho fake-qq-launched\n",
    { mode: 0o755 },
  );
  return { root, binary, appDir };
}

export function cliEnv(home: string, extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: home,
    XDG_CONFIG_HOME: path.join(home, ".config"),
    XDG_DATA_HOME: path.join(home, ".local", "share"),
    XDG_CACHE_HOME: path.join(home, ".cache"),
    XDG_STATE_HOME: path.join(home, ".local", "state"),
    NO_COLOR: "1",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    ...extra,
  };
  delete env.NODE_OPTIONS;
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.LD_PRELOAD;
  for (const key of Object.keys(env)) {
    if (key.startsWith("PACNTQQ_") && key !== "PACNTQQ_PACKAGE_ROOT") delete env[key];
  }
  env.PACNTQQ_PACKAGE_ROOT = projectRoot;
  env.PACNTQQ_OFFICIAL_INDEX = path.join(projectRoot, "tests", "fixtures", "official-index.json");
  return env;
}

export function runCli(
  root: string,
  args: string[],
  options: { home: string; env?: NodeJS.ProcessEnv; timeoutMs?: number } = { home: os.tmpdir() },
): CliResult {
  if (!fs.existsSync(cliBundle)) {
    throw new Error(`CLI bundle missing; run npm run build first (${cliBundle})`);
  }
  const result = spawnSync(process.execPath, [cliBundle, "--root", root, ...args], {
    encoding: "utf8",
    env: cliEnv(options.home, options.env),
    timeout: options.timeoutMs ?? 120_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  return {
    status: result.status,
    stdout: result.stdout?.toString() ?? "",
    stderr: result.stderr?.toString() ?? "",
  };
}

export function assertCliOk(result: CliResult, label = "CLI"): void {
  if (result.status !== 0) {
    throw new Error(
      `${label} failed with status ${result.status}\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
    );
  }
}

export function git(dir: string, ...args: string[]): void {
  const result = spawnSync("git", args, {
    cwd: dir,
    encoding: "utf8",
    env: cliEnv(os.tmpdir()),
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  }
}

export interface PluginFixtureOptions {
  slug: string;
  version: string;
  tag?: string;
  description?: string;
  dependencies?: string[];
}

export function makePluginRepo(base: string, options: PluginFixtureOptions): string {
  const dir = path.join(base, options.slug);
  const src = path.join(dir, "src");
  fs.mkdirSync(src, { recursive: true });
  const manifest = {
    apiVersion: "1.0",
    slug: options.slug,
    name: `Test ${options.slug}`,
    version: options.version,
    description: options.description ?? `Test plugin ${options.slug}`,
    author: "tests",
    platform: ["linux"],
    dependencies: options.dependencies ?? [],
    injects: {
      main: "src/main.cjs",
      preload: "src/preload.cjs",
      renderer: "src/renderer.js",
    },
  };
  fs.writeFileSync(path.join(dir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  fs.writeFileSync(
    path.join(src, "main.cjs"),
    `"use strict";\nmodule.exports = { onLoad(ctx) { ctx.log.info("loaded ${options.slug}"); } };\n`,
  );
  fs.writeFileSync(
    path.join(src, "preload.cjs"),
    `"use strict";\nmodule.exports = { onLoad() {} };\n`,
  );
  fs.writeFileSync(
    path.join(src, "renderer.js"),
    `export function onLoad() {}\n`,
  );
  git(dir, "init", "-q");
  git(dir, "config", "user.name", "PacmanNTQQ Tests");
  git(dir, "config", "user.email", "tests@example.invalid");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", `release ${options.version}`);
  if (options.tag !== null) git(dir, "tag", options.tag ?? `v${options.version}`);
  return dir;
}

export function bumpPluginVersion(repo: string, slug: string, version: string): void {
  const manifestFile = path.join(repo, "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8")) as Record<string, unknown>;
  manifest.version = version;
  fs.writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", `release ${slug} ${version}`);
  git(repo, "tag", `v${version}`);
}

export function writeIndex(file: string, plugins: Record<string, unknown>): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(plugins, null, 4)}\n`);
}

export function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, "utf8")) as T;
}

export function exists(file: string): boolean {
  return fs.existsSync(file);
}


export async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}
