import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { PacmanError } from "./errors.js";

const execFileAsync = promisify(execFile);

export interface GitResult {
  stdout: string;
  stderr: string;
}

const COMMON_CONFIG = [
  "-c",
  "protocol.ext.allow=never",
  "-c",
  "protocol.file.allow=always",
  "-c",
  "advice.detachedHead=false",
];

export function assertSafeGitRef(ref: string): void {
  if (
    !ref ||
    ref.length > 255 ||
    ref.startsWith("-") ||
    /[\s\0~^:?*\[\]\\]/.test(ref) ||
    ref.includes("..") ||
    ref.includes("@{") ||
    ref.endsWith("/") ||
    ref.endsWith(".") ||
    ref.startsWith("/")
  ) {
    throw new PacmanError(`Invalid or unsafe git ref: ${ref}`, { code: "INVALID_GIT_REF" });
  }
}

export function validateRepoArg(repo: string): void {
  if (!repo || repo.startsWith("-") || /[\0\r\n]/.test(repo)) {
    throw new PacmanError(`Invalid repository URL: ${repo}`, { code: "INVALID_REPO" });
  }
  if (/^ext::/i.test(repo)) {
    throw new PacmanError("The ext:: git transport is disabled.", { code: "UNSAFE_REPO" });
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(repo)) {
    const protocol = repo.slice(0, repo.indexOf(":")).toLowerCase();
    if (!["https", "http", "ssh", "git", "file"].includes(protocol)) {
      throw new PacmanError(`Unsupported git transport: ${protocol}`, { code: "UNSAFE_REPO" });
    }
  }
}

export async function git(
  args: string[],
  options: { cwd?: string; timeoutMs?: number } = {},
): Promise<GitResult> {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_TERMINAL_PROMPT: "0",
    GIT_ASKPASS: process.env.GIT_ASKPASS ?? "/bin/false",
    GIT_PAGER: "cat",
    LC_ALL: "C",
  };
  try {
    const result = await execFileAsync("git", [...COMMON_CONFIG, ...args], {
      cwd: options.cwd,
      env,
      timeout: options.timeoutMs ?? 180_000,
      maxBuffer: 16 * 1024 * 1024,
      encoding: "utf8",
      windowsHide: true,
    });
    return {
      stdout: result.stdout.toString(),
      stderr: result.stderr.toString(),
    };
  } catch (error) {
    const err = error as NodeJS.ErrnoException & { stderr?: string; stdout?: string };
    if (err.code === "ENOENT") {
      throw new PacmanError("git is required but was not found in PATH.", {
        code: "GIT_NOT_FOUND",
        hint: "Install git using your Linux distribution package manager.",
      });
    }
    const detail = (err.stderr || err.stdout || err.message || "").trim();
    throw new PacmanError(`git ${args[0] ?? ""} failed${detail ? `: ${detail}` : ""}`, {
      code: "GIT_FAILED",
      cause: error,
    });
  }
}

export async function gitAvailable(): Promise<boolean> {
  try {
    await git(["--version"], { timeoutMs: 5000 });
    return true;
  } catch {
    return false;
  }
}

export async function hasGitRepository(dir: string): Promise<boolean> {
  if (!fs.existsSync(path.join(dir, ".git"))) return false;
  try {
    const result = await git(["rev-parse", "--is-inside-work-tree"], { cwd: dir, timeoutMs: 10_000 });
    return result.stdout.trim() === "true";
  } catch {
    return false;
  }
}

export async function currentCommit(dir: string): Promise<string> {
  const result = await git(["rev-parse", "HEAD"], { cwd: dir, timeoutMs: 10_000 });
  const commit = result.stdout.trim();
  if (!/^[0-9a-f]{7,64}$/i.test(commit)) {
    throw new PacmanError(`Unexpected git commit hash: ${commit}`, { code: "GIT_FAILED" });
  }
  return commit;
}

export async function currentBranch(dir: string): Promise<string | null> {
  try {
    const result = await git(["symbolic-ref", "--quiet", "--short", "HEAD"], {
      cwd: dir,
      timeoutMs: 10_000,
    });
    return result.stdout.trim() || null;
  } catch {
    return null;
  }
}

export async function listTags(dir: string): Promise<Set<string>> {
  try {
    const result = await git(["tag", "--list"], { cwd: dir, timeoutMs: 20_000 });
    return new Set(result.stdout.split("\n").map((line) => line.trim()).filter(Boolean));
  } catch {
    return new Set();
  }
}

export async function resolveCommit(dir: string, ref: string): Promise<string | null> {
  assertSafeGitRef(ref);
  try {
    const result = await git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], {
      cwd: dir,
      timeoutMs: 10_000,
    });
    const commit = result.stdout.trim();
    return commit || null;
  } catch {
    return null;
  }
}

export async function checkout(dir: string, ref: string): Promise<void> {
  assertSafeGitRef(ref);
  await git(["checkout", "--detach", ref], { cwd: dir });
}

export async function clone(repo: string, destination: string): Promise<void> {
  validateRepoArg(repo);
  await git(["clone", "--no-recurse-submodules", "--", repo, destination], {
    timeoutMs: 300_000,
  });
}

export async function fetchAll(dir: string): Promise<void> {
  await git(["fetch", "--tags", "--prune", "origin"], { cwd: dir, timeoutMs: 300_000 });
}

export async function initSnapshot(dir: string): Promise<void> {
  await git(["init", "-q"], { cwd: dir });
  await git(["add", "-A"], { cwd: dir });
  await git(
    [
      "-c",
      "user.name=PacmanNTQQ",
      "-c",
      "user.email=pacntqq@localhost",
      "commit",
      "-q",
      "--no-gpg-sign",
      "-m",
      "Local PacmanNTQQ plugin snapshot",
    ],
    { cwd: dir },
  );
}

export function versionTagCandidates(version: string): string[] {
  const clean = version.trim().replace(/^refs\/tags\//, "");
  const candidates = [clean, `v${clean}`];
  return [...new Set(candidates.filter(Boolean))];
}

export async function pickTag(dir: string, version: string): Promise<string | null> {
  const tags = await listTags(dir);
  for (const candidate of versionTagCandidates(version)) {
    if (tags.has(candidate)) return candidate;
  }
  return null;
}

export async function remoteDefaultBranch(dir: string): Promise<string | null> {
  try {
    const result = await git(["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"], {
      cwd: dir,
      timeoutMs: 10_000,
    });
    const branch = result.stdout.trim().replace(/^origin\//, "");
    return branch || null;
  } catch {
    return null;
  }
}
