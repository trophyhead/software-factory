import { createInterface } from "node:readline/promises";
import { c } from "./term.js";

/**
 * Developer input. Interactive by default; in scripted mode (recorded demos,
 * CI) answers come from a file and are echoed with a [scripted] marker so the
 * transcript never pretends a human typed them.
 */
export class Asker {
  private i = 0;
  constructor(private readonly scripted?: string[]) {}

  get isScripted(): boolean {
    return this.scripted !== undefined;
  }

  async ask(question: string): Promise<string> {
    if (this.scripted) {
      const a = this.scripted[this.i++];
      if (a === undefined) throw new Error("Scripted answers exhausted; the design dialogue needed more input than the script provides.");
      console.log(`${c.magenta("? ")}${question}`);
      console.log(`${c.magenta("> ")}${a}  ${c.gray("[scripted]")}`);
      return a;
    }
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
      return (await rl.question(`${c.magenta("? ")}${question}\n${c.magenta("> ")}`)).trim();
    } finally {
      rl.close();
    }
  }
}
