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
 * The spelling a case-insensitive filesystem (Windows, macOS) treats as the
 * same file: lower case, with trailing dots and spaces dropped from each
 * segment (Windows opens ".env." and ".env " as ".env"). Used for every
 * rule that takes something away: denied, protected, locked.
 */
export function canonicalPath(p) {
  return normalizePath(p)
    .split("/")
    .map((seg) => (seg === "." || seg === ".." ? seg : seg.replace(/[. ]+$/, "")))
    .join("/")
    .toLowerCase();
}

/** Like firstMatch, but on the canonical spelling: for restrictive rules. */
export function firstMatchStrict(path, globs) {
  const p = canonicalPath(path);
  return (globs ?? []).find((g) => globToRegExp(canonicalPath(g)).test(p));
}

/**
 * Resolve a path an agent supplied (absolute or relative to its cwd) into a
 * path relative to the project root, or null if it escapes the root.
 */
export function toProjectPath(root, cwd, p) {
  const abs = isAbsolute(p) ? p : resolve(cwd ?? root, p);
  const raw = relative(root, abs);
  if (raw === "") return ".";
  if (isAbsolute(raw)) return null; // another drive on Windows
  const rel = normalizePath(raw);
  if (rel === ".." || rel.startsWith("../")) return null;
  return rel;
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
  // "file.txt:stream" is an NTFS alternate data stream, and ":" is never part of a project path.
  if (normalizePath(relPath).includes(":")) {
    return deny("path-syntax", `"${relPath}" contains ":" (drive or stream syntax). Use a plain project-relative path.`);
  }
  const denied = firstMatchStrict(relPath, cfg.denied);
  if (denied) {
    return deny("denied", `"${relPath}" matches denied pattern "${denied}" (secrets, lockfiles, CI). No agent may read or write it.`);
  }
  if (op === "read") return allow("read");

  if (cfg.readOnly) {
    return deny("read-only-stage", `The ${cfg.stage} stage is read-only. It may propose changes but not make them.`);
  }
  if (cfg.lockedFiles && Object.keys(cfg.lockedFiles).some((f) => canonicalPath(f) === canonicalPath(relPath))) {
    return deny(
      "locked-test",
      `"${relPath}" is a test written from the approved acceptance criteria and is locked. ` +
        `Change the implementation to satisfy it; do not change the test. If the test itself is wrong, stop and say so.`,
    );
  }
  if (cfg.stageWritable && !firstMatch(relPath, cfg.stageWritable)) {
    return deny("stage-scope", `The ${cfg.stage} stage may only write: ${cfg.stageWritable.join(", ")}.`);
  }
  const prot = (cfg.protected ?? []).find((p) => firstMatchStrict(relPath, [p.path]));
  if (prot) {
    if (firstMatchStrict(relPath, cfg.approvedProtected)) return allow("protected-approved");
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

// Shell syntax that turns one command into several, or hides one inside
// another. Always denied, whatever the policy file lists, so a policy edit
// can't accidentally re-open command chaining.
// "$" covers $(…), $VAR and ${VAR}; "*", "?" and "[" are globs the shell would
// expand into paths the argument check never sees (".en?" → ".env").
const SHELL_META = ["&", ";", "|", ">", "<", "`", "$", "*", "?", "[", "\n", "\r"];

/**
 * A command is allowed only if (1) it contains no shell metacharacters or
 * policy-denied substrings, (2) it starts with an allowlisted command, and
 * (3) every argument that names a path passes the same read check as the
 * Read tool: inside the project root and not on the denied list. Without
 * (3), `cat secrets/x.key` or `git show HEAD:.env` would read what the Read
 * tool refuses.
 *
 * @param {string} [cwd] the agent's working directory, to resolve relative paths
 * @returns {{allowed: boolean, rule: string, reason: string}}
 */
export function checkCommand(cfg, command, cwd) {
  const cmd = String(command).trim();
  for (const pat of SHELL_META) {
    if (cmd.includes(pat)) {
      return deny("command-pattern", `Command contains "${pat.trim() || "a line break"}". Run one plain command at a time.`);
    }
  }
  for (const pat of cfg.commands?.deniedPatterns ?? []) {
    if (cmd.includes(pat)) {
      return deny("command-pattern", `Command contains "${pat.trim()}", which policy denies. Run one plain command at a time.`);
    }
  }
  const ok = (cfg.commands?.allowed ?? []).find((a) => cmd === a || cmd.startsWith(a + " "));
  if (!ok) {
    return deny("command-not-allowed", `"${cmd.split(" ")[0]}…" is not an allowed command. Allowed: ${cfg.commands.allowed.join(", ")}.`);
  }
  for (const arg of pathArguments(cmd.slice(ok.length))) {
    if (arg.startsWith("~")) {
      return deny("outside-root", `"${arg}" is outside the project root. Agents are confined to the target project.`);
    }
    const verdict = checkPath(cfg, toProjectPath(cfg.root, cwd ?? cfg.root, arg), "read");
    if (!verdict.allowed) return { ...verdict, reason: `Argument "${arg}": ${verdict.reason}` };
  }
  return allow("command-allowed");
}

/** The arguments of a command that could name a file, with quotes and flag prefixes stripped. */
export function pathArguments(rest) {
  const out = [];
  for (let tok of rest.trim().split(/\s+/).filter(Boolean)) {
    tok = tok.replace(/^["']|["']$/g, "");
    if (tok.startsWith("-")) {
      const eq = tok.indexOf("=");
      if (eq < 0) continue; // a bare flag
      tok = tok.slice(eq + 1); // --config=path
    }
    if (!tok || tok === "--") continue;
    // git revision:path (HEAD:secrets/x), but not a Windows drive (C:/x)
    if (!/^[A-Za-z]:[\\/]/.test(tok) && tok.includes(":")) tok = tok.slice(tok.lastIndexOf(":") + 1);
    if (tok) out.push(tok);
  }
  return out;
}

function allow(rule) {
  return { allowed: true, rule, reason: "" };
}
function deny(rule, reason) {
  return { allowed: false, rule, reason };
}
