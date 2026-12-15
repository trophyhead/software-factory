// policy-core.mjs — the single source of truth for "may this agent touch this?"
//
// Plain JavaScript with zero dependencies on purpose: it is imported both by
// the orchestrator (TypeScript, for the post-stage diff gate) and by
// hooks/guard.mjs, which the agent harness spawns before EVERY tool call and
// therefore has to start in milliseconds. One implementation, two enforcement
// points, no drift.

import { relative, isAbsolute, resolve } from "node:path";

/** Convert a glob (**, *, ?) to an anchored RegExp. */
export function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i];
    if (ch === "*") {
      if (glob[i + 1] === "*") {
        if (glob[i + 2] === "/") {
          re += "(?:.*/)?";
          i += 2;
        } else {
          re += ".*";
          i += 1;
        }
      } else {
        re += "[^/]*";
      }
    } else if (ch === "?") {
      re += "[^/]";
    } else if (".+^${}()|[]\\".includes(ch)) {
      re += "\\" + ch;
    } else {
      re += ch;
    }
  }
  return new RegExp(`^${re}$`);
}

export function normalizePath(p) {
  return String(p).replace(/\\/g, "/").replace(/^\.\//, "");
}

export function firstMatch(path, globs) {
  const p = normalizePath(path);
  return (globs ?? []).find((g) => globToRegExp(g).test(p));
}

/**
 * Resolve a path an agent supplied (absolute or relative to its cwd) into a
 * path relative to the project root, or null if it escapes the root.
 */
export function toProjectPath(root, cwd, p) {
  const abs = isAbsolute(p) ? p : resolve(cwd ?? root, p);
  const rel = relative(root, abs);
  if (rel === "") return ".";
  if (rel.startsWith("..") || isAbsolute(rel)) return null;
  return normalizePath(rel);
}

/**
 * @param {import("./policy-core.mjs").GuardConfig} cfg
 * @param {string|null} relPath  project-relative path, or null if outside root
 * @param {"read"|"write"} op
 * @returns {{allowed: boolean, rule: string, reason: string}}
 */
export function checkPath(cfg, relPath, op) {
  if (relPath === null) {
    return deny("outside-root", "Path is outside the project root. Agents are confined to the target project.");
  }
  const denied = firstMatch(relPath, cfg.denied);
  if (denied) {
    return deny("denied", `"${relPath}" matches denied pattern "${denied}" (secrets, lockfiles, CI). No agent may read or write it.`);
  }
  if (op === "read") return allow("read");

  if (cfg.readOnly) {
    return deny("read-only-stage", `The ${cfg.stage} stage is read-only. It may propose changes but not make them.`);
  }
  if (cfg.lockedFiles && Object.prototype.hasOwnProperty.call(cfg.lockedFiles, relPath)) {
    return deny(
      "locked-test",
      `"${relPath}" is a test written from the approved acceptance criteria and is locked. ` +
        `Change the implementation to satisfy it; do not change the test. If the test itself is wrong, stop and say so.`,
    );
  }
  if (cfg.stageWritable && !firstMatch(relPath, cfg.stageWritable)) {
    return deny("stage-scope", `The ${cfg.stage} stage may only write: ${cfg.stageWritable.join(", ")}.`);
  }
  const prot = (cfg.protected ?? []).find((p) => globToRegExp(p.path).test(relPath));
  if (prot) {
    if (firstMatch(relPath, cfg.approvedProtected)) return allow("protected-approved");
    return deny(
      "protected",
      `"${relPath}" is protected (${prot.reason}) and was not approved for this change during design. ` +
        `Find a solution outside it, or stop and report that approval is needed.`,
    );
  }
  if (!firstMatch(relPath, cfg.writable)) {
    return deny("not-writable", `"${relPath}" is not in the writable paths: ${cfg.writable.join(", ")}.`);
  }
  return allow("writable");
}

/** @returns {{allowed: boolean, rule: string, reason: string}} */
export function checkCommand(cfg, command) {
  const cmd = String(command).trim();
  for (const pat of cfg.commands?.deniedPatterns ?? []) {
    if (cmd.includes(pat)) {
      return deny("command-pattern", `Command contains "${pat.trim()}", which policy denies. Run one plain command at a time.`);
    }
  }
  const ok = (cfg.commands?.allowed ?? []).find((a) => cmd === a || cmd.startsWith(a + " "));
  if (!ok) {
    return deny("command-not-allowed", `"${cmd.split(" ")[0]}…" is not an allowed command. Allowed: ${cfg.commands.allowed.join(", ")}.`);
  }
  return allow("command-allowed");
}

function allow(rule) {
  return { allowed: true, rule, reason: "" };
}
function deny(rule, reason) {
  return { allowed: false, rule, reason };
}
