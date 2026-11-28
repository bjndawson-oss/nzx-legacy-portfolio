import { describe, expect, it } from "vitest";
import { Dec, parseDec, roundTo } from "./decimal.ts";

describe("fixed-point money helpers (04 §1–2)", () => {
  it("rounds half-up, away from zero, including negatives", () => {
    expect(roundTo(new Dec("2.345"), 2)).toBe("2.35");
    expect(roundTo(new Dec("-2.345"), 2)).toBe("-2.35");
    expect(roundTo(new Dec("2.344999"), 2)).toBe("2.34");
  });

  it("is exact where floating point is not", () => {
    expect(new Dec("0.1").plus("0.2").toFixed()).toBe("0.3");
  });

  it("parses only plain decimal strings", () => {
    expect(parseDec("1234.50")?.toFixed()).toBe("1234.5");
    expect(parseDec("-0.5")?.toFixed()).toBe("-0.5");
    for (const bad of ["1,234.5", "$5", "1e3", "", " ", "1.", ".5", "abc"]) {
      expect(parseDec(bad), bad).toBeNull();
    }
  });
});
