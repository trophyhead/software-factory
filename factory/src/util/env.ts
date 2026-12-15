/**
 * Allowlisted environments. The developer's shell may hold cloud keys, tracker
 * tokens and database URLs. Nothing the factory spawns on an agent's behalf
 * sees them: not the agent harness, and not the checks that execute code the
 * agents wrote (typecheck, unit, browser tests, migrations).
 */
const OS_VARS = [
  "PATH", "PATHEXT", "SYSTEMROOT", "SystemRoot", "WINDIR", "windir", "COMSPEC", "ComSpec", "SYSTEMDRIVE",
  "HOME", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA",
  "ProgramFiles", "ProgramFiles(x86)", "CommonProgramFiles", "TEMP", "TMP", "TMPDIR",
  "USER", "USERNAME", "LOGNAME", "SHELL", "LANG", "LC_ALL", "TERM", "TZ",
  "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "OS",
];

function osOnly(src: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(src)) if (v !== undefined && OS_VARS.includes(k)) env[k] = v;
  return env;
}

/**
 * The agent harness: the OS variables plus its own auth (ANTHROPIC_*,
 * CLAUDE_CODE_*, and AWS_* only when the harness is configured for Bedrock).
 */
export function agentEnv(src: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const bedrock = Boolean(src.CLAUDE_CODE_USE_BEDROCK);
  const env: NodeJS.ProcessEnv = { ...osOnly(src), NO_COLOR: "1" };
  for (const [k, v] of Object.entries(src)) {
    if (v === undefined) continue;
    if (k.startsWith("ANTHROPIC_") || k.startsWith("CLAUDE_CODE_") || (bedrock && k.startsWith("AWS_"))) env[k] = v;
  }
  return env;
}

/**
 * The orchestrator's own checks run code an agent wrote, so they get even less:
 * the OS variables, plus only what the run itself provides (the per-run
 * DATABASE_URL, CI=1). No harness credentials, no cloud keys, no tracker tokens.
 */
export function checkEnv(extra: Record<string, string> = {}, src: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return { ...osOnly(src), ...extra };
}
