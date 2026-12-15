import { describe, expect, it } from "vitest";
import { computeExpirationDate, isValidDate, termDays } from "../../src/domain/term.js";

describe("computeExpirationDate", () => {
  it("returns the date one year later", () => {
    expect(computeExpirationDate("2026-01-15")).toBe("2027-01-15");
    expect(computeExpirationDate("2026-06-30")).toBe("2027-06-30");
  });

  it("handles a year-end effective date", () => {
    expect(computeExpirationDate("2026-12-31")).toBe("2027-12-31");
  });
});

describe("termDays", () => {
  it("counts days between dates", () => {
    expect(termDays("2026-01-15", "2027-01-15")).toBe(365);
    expect(termDays("2026-01-01", "2026-01-31")).toBe(30);
  });
});

describe("isValidDate", () => {
  it("accepts real calendar dates only", () => {
    expect(isValidDate("2026-02-28")).toBe(true);
    expect(isValidDate("2026-02-30")).toBe(false);
    expect(isValidDate("02/28/2026")).toBe(false);
  });
});
