import { describe, expect, it } from "vitest";
import { roundCents } from "../../src/domain/money.js";

describe("roundCents", () => {
  it("rounds half up to two decimals", () => {
    expect(roundCents(1.005)).toBe(1.01);
    expect(roundCents(2.675)).toBe(2.68);
  });

  it("leaves exact cent values unchanged", () => {
    expect(roundCents(10.25)).toBe(10.25);
    expect(roundCents(0)).toBe(0);
  });

  it("rounds negative values symmetrically", () => {
    expect(roundCents(-1.005)).toBe(-1.01);
  });
});
