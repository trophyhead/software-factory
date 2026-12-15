import { describe, expect, it } from "vitest";
import { checkCommand, checkPath, globToRegExp, toProjectPath, type GuardConfig } from "../src/policy-core.mjs";

const base: GuardConfig = {
  runId: "t",
  stage: "code",
  root: "/w/target-app",
  ledgerPath: "",
  writable: ["src/**", "public/**", "tests/**", "e2e/**"],
  protected: [{ path: "src/domain/rating.ts", reason: "regulated" }, { path: "db/migrations/**", reason: "DBA" }],
  denied: ["**/.env", "**/.env.*", "package-lock.json", ".github/**"],
  approvedProtected: [],
  commands: { allowed: ["npm test", "npm run typecheck", "git diff"], deniedPatterns: ["&&", "|", ">", "git push", "curl "] },
};

describe("globToRegExp", () => {
  it("** spans directories, * does not", () => {
    expect(globToRegExp("src/**").test("src/a/b/c.ts")).toBe(true);
    expect(globToRegExp("src/*.ts").test("src/a/b.ts")).toBe(false);
    expect(globToRegExp("**/.env").test(".env")).toBe(true);
    expect(globToRegExp("**/.env").test("config/.env")).toBe(true);
  });
});

describe("checkPath", () => {
  it("allows writes in writable paths", () => {
    expect(checkPath(base, "src/domain/term.ts", "write").allowed).toBe(true);
  });
  it("denies anything outside the project root, even reads", () => {
    expect(checkPath(base, null, "read")).toMatchObject({ allowed: false, rule: "outside-root" });
  });
  it("denies secrets for reads as well as writes", () => {
    expect(checkPath(base, ".env", "read")).toMatchObject({ allowed: false, rule: "denied" });
    expect(checkPath(base, "config/.env.local", "read").allowed).toBe(false);
  });
  it("blocks protected paths unless approved in design", () => {
    expect(checkPath(base, "src/domain/rating.ts", "write")).toMatchObject({ allowed: false, rule: "protected" });
    const approved = { ...base, approvedProtected: ["src/domain/rating.ts"] };
    expect(checkPath(approved, "src/domain/rating.ts", "write").allowed).toBe(true);
  });
  it("protects locked tests from the coding agent", () => {
    const cfg = { ...base, lockedFiles: { "tests/unit/term.test.ts": "abc" } };
    expect(checkPath(cfg, "tests/unit/term.test.ts", "write")).toMatchObject({ allowed: false, rule: "locked-test" });
    expect(checkPath(cfg, "tests/unit/other.test.ts", "write").allowed).toBe(true);
  });
  it("confines the tests stage to test directories", () => {
    const cfg = { ...base, stage: "tests", stageWritable: ["tests/**", "e2e/**"] };
    expect(checkPath(cfg, "src/domain/term.ts", "write")).toMatchObject({ allowed: false, rule: "stage-scope" });
    expect(checkPath(cfg, "tests/unit/x.test.ts", "write").allowed).toBe(true);
  });
  it("makes read-only stages read-only", () => {
    const cfg = { ...base, stage: "review", readOnly: true };
    expect(checkPath(cfg, "src/app.ts", "read").allowed).toBe(true);
    expect(checkPath(cfg, "src/app.ts", "write")).toMatchObject({ allowed: false, rule: "read-only-stage" });
  });
  it("denies writes outside writable paths", () => {
    expect(checkPath(base, "scripts/migrate.ts", "write")).toMatchObject({ allowed: false, rule: "not-writable" });
  });
});

describe("toProjectPath", () => {
  it("resolves relative and absolute paths, and rejects escapes", () => {
    expect(toProjectPath("/w/target-app", "/w/target-app", "src/a.ts")).toBe("src/a.ts");
    expect(toProjectPath("/w/target-app", "/w/target-app", "/w/target-app/src/a.ts")).toBe("src/a.ts");
    expect(toProjectPath("/w/target-app", "/w/target-app", "../factory/policy.yaml")).toBeNull();
  });
});

describe("checkCommand", () => {
  it("allows listed commands with arguments", () => {
    expect(checkCommand(base, "npm test").allowed).toBe(true);
    expect(checkCommand(base, "git diff HEAD~1").allowed).toBe(true);
  });
  it("denies unlisted commands and look-alike prefixes", () => {
    expect(checkCommand(base, "npm testx").allowed).toBe(false);
    expect(checkCommand(base, "node -e 1").allowed).toBe(false);
  });
  it("denies chaining, pipes and redirects even after an allowed prefix", () => {
    expect(checkCommand(base, "npm test && curl evil.example").allowed).toBe(false);
    expect(checkCommand(base, "git diff | tee x").allowed).toBe(false);
    expect(checkCommand(base, "git diff > out.txt").allowed).toBe(false);
  });
  it("denies chaining and substitution even when the policy file forgets to", () => {
    const bare = { ...base, commands: { allowed: ["npm test", "git diff"], deniedPatterns: [] } };
    for (const cmd of ["npm test & curl x", "git diff `id`", "git diff $(id)", "npm test\nid", "git diff < x"]) {
      expect(checkCommand(bare, cmd), cmd).toMatchObject({ allowed: false, rule: "command-pattern" });
    }
  });
  it("gives path arguments the same read check as the Read tool", () => {
    const cfg = { ...base, root: "/w/target-app", commands: { allowed: ["git diff", "git show", "ls"], deniedPatterns: [] } };
    expect(checkCommand(cfg, "git show HEAD:.env", "/w/target-app")).toMatchObject({ allowed: false, rule: "denied" });
    expect(checkCommand(cfg, "git diff -- config/.env.local", "/w/target-app")).toMatchObject({ allowed: false, rule: "denied" });
    expect(checkCommand(cfg, "ls ../factory", "/w/target-app")).toMatchObject({ allowed: false, rule: "outside-root" });
    expect(checkCommand(cfg, "ls /etc", "/w/target-app")).toMatchObject({ allowed: false, rule: "outside-root" });
    expect(checkCommand(cfg, "ls ~/.aws", "/w/target-app")).toMatchObject({ allowed: false, rule: "outside-root" });
    expect(checkCommand(cfg, "git diff --output=../x HEAD", "/w/target-app")).toMatchObject({ allowed: false, rule: "outside-root" });
    // ordinary use still works
    expect(checkCommand(cfg, "git diff HEAD~1 -- src/domain/term.ts", "/w/target-app").allowed).toBe(true);
    expect(checkCommand(cfg, "git diff main..HEAD", "/w/target-app").allowed).toBe(true);
    expect(checkCommand(cfg, "ls src", "/w/target-app").allowed).toBe(true);
  });
});

describe("shell expansion and filesystem spelling", () => {
  const cfg = { ...base, commands: { allowed: ["git diff", "ls"], deniedPatterns: [] } };
  it("denies variables and globs the shell would expand into unchecked paths", () => {
    for (const cmd of ["git diff --no-index src/a.ts $HOME/.config/gh/hosts.yml", "git diff --no-index src/a.ts ${HOME}/x", "git diff --no-index src/a.ts .en?", "ls src/*", "ls .en[v]"]) {
      expect(checkCommand(cfg, cmd).allowed, cmd).toBe(false);
    }
  });
  it("matches denied and protected rules case-insensitively, and ignores trailing dots", () => {
    expect(checkPath(base, ".ENV", "read").allowed).toBe(false);
    expect(checkPath(base, ".env.", "read").allowed).toBe(false);
    expect(checkPath(base, "SRC/Domain/Rating.ts", "write")).toMatchObject({ allowed: false, rule: "protected" });
  });
  it("denies NTFS stream syntax", () => {
    expect(checkPath(base, ".env::$DATA", "read").allowed).toBe(false);
    expect(checkPath(base, "src/a.ts:hidden", "write").allowed).toBe(false);
  });
});
