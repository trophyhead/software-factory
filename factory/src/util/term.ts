// Terminal presentation. No dependencies: plain ANSI, degrades when NO_COLOR is set.
const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const wrap = (code: string) => (s: string) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);

export const c = {
  bold: wrap("1"),
  dim: wrap("2"),
  red: wrap("31"),
  green: wrap("32"),
  yellow: wrap("33"),
  blue: wrap("34"),
  magenta: wrap("35"),
  cyan: wrap("36"),
  gray: wrap("90"),
};

export function banner(stage: string, title: string): void {
  const line = "─".repeat(Math.max(10, 72 - stage.length - title.length - 5));
  console.log("");
  console.log(c.cyan(`┌─ ${c.bold(stage.toUpperCase())} · ${title} ${line}`));
}

export function info(msg: string): void {
  console.log(c.cyan("│ ") + msg);
}

export function ok(msg: string): void {
  console.log(c.cyan("│ ") + c.green("✓ ") + msg);
}

export function warn(msg: string): void {
  console.log(c.cyan("│ ") + c.yellow("! ") + msg);
}

export function fail(msg: string): void {
  console.log(c.cyan("│ ") + c.red("✗ ") + msg);
}

export function gate(msg: string): void {
  console.log("");
  console.log(c.magenta(c.bold(`◆ HUMAN GATE — ${msg}`)));
}

export function indent(text: string, prefix = c.cyan("│   ")): string {
  return text
    .split(/\r?\n/)
    .map((l) => prefix + l)
    .join("\n");
}

export function usd(n: number): string {
  return `$${n.toFixed(2)}`;
}
