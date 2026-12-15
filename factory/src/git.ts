import { rmSync } from "node:fs";
import { join } from "node:path";
import { exec, mustExec } from "./util/exec.js";

const BOT = ["-c", "user.name=software-factory[bot]", "-c", "user.email=software-factory@users.noreply.github.com"];

export async function head(repo: string, ref = "HEAD"): Promise<string> {
  return (await mustExec("git", ["rev-parse", ref], { cwd: repo })).trim();
}

export async function currentUser(repo: string): Promise<string> {
  const r = await exec("git", ["config", "user.name"], { cwd: repo });
  return r.stdout.trim() || process.env.USER || process.env.USERNAME || "developer";
}

export async function addWorktree(repo: string, path: string, branch: string, base: string): Promise<void> {
  await mustExec("git", ["worktree", "add", "-b", branch, path, base], { cwd: repo });
}

export async function removeWorktree(repo: string, path: string): Promise<void> {
  await exec("git", ["worktree", "remove", "--force", path], { cwd: repo });
}

/** Every file that differs from `since` — committed, staged, unstaged or untracked. Repo-relative. */
export async function changedFiles(worktree: string, since: string): Promise<string[]> {
  const tracked = await mustExec("git", ["diff", "--name-only", since], { cwd: worktree });
  const untracked = await mustExec("git", ["ls-files", "--others", "--exclude-standard"], { cwd: worktree });
  return [...new Set([...tracked.split(/\r?\n/), ...untracked.split(/\r?\n/)].map((s) => s.trim()).filter(Boolean))];
}

export async function commitAll(worktree: string, message: string): Promise<string | undefined> {
  await mustExec("git", ["add", "-A"], { cwd: worktree });
  const staged = await exec("git", ["diff", "--cached", "--quiet"], { cwd: worktree });
  if (staged.code === 0) return undefined; // nothing to commit
  await mustExec("git", [...BOT, "commit", "-q", "-m", message], { cwd: worktree });
  return head(worktree);
}

export async function diff(worktree: string, since: string, maxChars = 60_000): Promise<string> {
  const d = await mustExec("git", ["diff", since, "--", "."], { cwd: worktree });
  return d.length > maxChars ? d.slice(0, maxChars) + `\n… (diff truncated at ${maxChars} chars)` : d;
}

export async function diffStat(worktree: string, since: string): Promise<string> {
  return (await mustExec("git", ["diff", "--stat", since], { cwd: worktree })).trim();
}

export async function restorePaths(worktree: string, since: string, paths: string[]): Promise<void> {
  for (const p of paths) {
    const existed = await exec("git", ["cat-file", "-e", `${since}:${p}`], { cwd: worktree });
    if (existed.code === 0) {
      await exec("git", ["checkout", since, "--", p], { cwd: worktree });
    } else {
      await exec("git", ["rm", "-q", "-f", "--cached", "--ignore-unmatch", p], { cwd: worktree });
      rmSync(join(worktree, p), { force: true });
    }
  }
}

export async function resetWorktree(worktree: string, to: string): Promise<void> {
  await mustExec("git", ["reset", "-q", "--hard", to], { cwd: worktree });
  await mustExec("git", ["clean", "-q", "-fd"], { cwd: worktree });
}

export async function log(worktree: string, since: string): Promise<string> {
  return (await mustExec("git", ["log", "--oneline", `${since}..HEAD`], { cwd: worktree })).trim();
}
