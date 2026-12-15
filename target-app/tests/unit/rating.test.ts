import { describe, expect, it } from "vitest";
import {
  computePremium,
  deductibleCreditRate,
  statePremiumTaxRate,
} from "../../src/domain/rating.js";

const cyberFactor = { baseRate: 0.0085, minPremium: 2500 };

describe("deductibleCreditRate", () => {
  it("applies tiered credits", () => {
    expect(deductibleCreditRate(250_000)).toBe(0.1);
    expect(deductibleCreditRate(100_000)).toBe(0.1);
    expect(deductibleCreditRate(50_000)).toBe(0.05);
    expect(deductibleCreditRate(49_999)).toBe(0);
  });
});

describe("statePremiumTaxRate", () => {
  it("uses state-specific rates with a 2% default", () => {
    expect(statePremiumTaxRate("FL")).toBe(0.0175);
    expect(statePremiumTaxRate("NY")).toBe(0.036);
    expect(statePremiumTaxRate("TX")).toBe(0.016);
    expect(statePremiumTaxRate("OH")).toBe(0.02);
  });
});

describe("computePremium", () => {
  it("computes base, credit, tax and total", () => {
    const result = computePremium(
      { lineOfBusiness: "cyber", limitAmount: 2_000_000, deductible: 100_000, state: "FL" },
      cyberFactor,
    );
    expect(result.basePremium).toBe(17_000);
    expect(result.deductibleCredit).toBe(1_700);
    expect(result.statePremiumTax).toBe(267.75);
    expect(result.total).toBe(15_567.75);
    expect(result.lines).toHaveLength(4);
  });

  it("applies the minimum premium before tax", () => {
    const result = computePremium(
      { lineOfBusiness: "cyber", limitAmount: 100_000, deductible: 10_000, state: "OH" },
      cyberFactor,
    );
    expect(result.basePremium).toBe(850);
    expect(result.statePremiumTax).toBe(50);
    expect(result.total).toBe(2_550);
  });
});
