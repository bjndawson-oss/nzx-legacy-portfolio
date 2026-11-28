// Layout copied from dividends.co.nz; all values invented.
import { describe, expect, it } from "vitest";
import { looksLikeDividendsCoNz, readDividendsCoNzPaste } from "./dividends-co-nz.ts";
import { readInvestingDividendPaste } from "./investing-dividends.ts";

const PASTE = [
  "Ex Dividend Date\tPayable Date\tCash Dividend / Share\tAmount Change\tAdjusted Price\tClose Price",
  "12/11/2026\t18/12/2026\tAUD 0.51NZX notice\t1.10%\t\t",
  "11/05/2026\t01/07/2026\tAUD 0.5NZX notice\t2.00%\t\t",
  "13/11/2024\t20/12/2024\tAUD 0.49NZX notice\t1.14%\t12.5\t12.5",
  "14/11/2016\tN/A\t$0.394\t-2.45%\t9.34\t11.42",
  "13/11/2016\tN/A\t$0.404\t-4.57%\t9.24\t11.27",
].join("\n");

describe("dividends.co.nz paste", () => {
  it("is recognised (and an investing.com paste isn't)", () => {
    expect(looksLikeDividendsCoNz(PASTE)).toBe(true);
    expect(looksLikeDividendsCoNz("Ex-Dividend Date\tDividend\tType\tPayment Date\tYield\nSep 30, 2026\t0.30\tF\tOct 15, 2026\t3.1%")).toBe(false);
  });

  it("reads dates, amounts and currency; link text and extra columns are ignored", () => {
    const r = readDividendsCoNzPaste(PASTE);
    expect(r.errors).toEqual([]);
    expect(r.drafts.map((d) => [d.exDate, d.payDate, d.amountPerShare, d.currency])).toEqual([
      ["2026-11-12", "2026-12-18", "0.51", "AUD"],
      ["2026-05-11", "2026-07-01", "0.5", "AUD"],
      ["2024-11-13", "2024-12-20", "0.49", "AUD"],
      ["2016-11-14", "", "0.394", ""],
      ["2016-11-13", "", "0.404", ""],
    ]);
    expect(r.drafts.every((d) => d.suggestedKind === "unconfirmed" && d.source === "dividends.co.nz-paste")).toBe(true);
  });

  it("flags '$' without a currency, weekend ex-dates, and pairs a day apart as likely duplicates", () => {
    const r = readDividendsCoNzPaste(PASTE);
    const sunday = r.drafts[4]!;
    expect(sunday.likelyDuplicate).toBe(true);
    expect(sunday.warnings.join(" ")).toMatch(/weekend/);
    expect(sunday.warnings.join(" ")).toMatch(/Likely the same dividend as 2016-11-14/);
    expect(r.drafts[3]!.likelyDuplicate).toBeUndefined();
    expect(r.drafts[3]!.warnings[0]).toMatch(/without a currency/);
  });

  it("reports unreadable lines and repeated dates", () => {
    const r = readDividendsCoNzPaste(`${PASTE}\nrubbish line\n12/11/2026\t18/12/2026\tAUD 0.51`);
    expect(r.errors.map((e) => e.message)).toEqual(['Couldn\'t read this line: "rubbish line"', "2026-11-12 appears 2 times in the paste"]);
  });

  it("the investing.com reader still handles its own layout", () => {
    expect(readInvestingDividendPaste("Sep 30, 2026\t0.30\tF\tOct 15, 2026\t3.1%").drafts).toHaveLength(1);
  });
});
