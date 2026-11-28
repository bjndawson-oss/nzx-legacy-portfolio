import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readInvestingDividendPaste } from "./investing-dividends.ts";

// Made-up paste in the site's odd multi-line layout (safe to commit).
const PASTE = [
  "Ex-Dividend Date\tDividend\tType\tPayment Date\tYield",
  "Mar 20, 2026\t0.5882353\t",
  "O",
  "Apr 10, 2026\t12.30%",
  "Apr 02, 2026\t1.50\t",
  "B",
  "Apr 16, 2026\t40.00%",
  "Oct 03, 2024\t0.30\t",
  "F",
  "Oct 17, 2024\t9.10%",
  "Mar 21, 2024\t0.12\t",
  "I",
  "Apr 05, 2024\t20.50%",
].join("\n");

describe("investing.com dividend paste reader", () => {
  it("reads every record from the multi-line layout, keeping amounts as written", () => {
    const r = readInvestingDividendPaste(PASTE);
    expect(r.ok).toBe(true);
    expect(r.drafts.map((d) => [d.exDate, d.payDate, d.amountPerShare, d.siteType])).toEqual([
      ["2026-03-20", "2026-04-10", "0.5882353", "O"],
      ["2026-04-02", "2026-04-16", "1.50", "B"],
      ["2024-10-03", "2024-10-17", "0.30", "F"],
      ["2024-03-21", "2024-04-05", "0.12", "I"],
    ]);
  });

  it("treats F and I as ordinary, and asks the owner to confirm anything else", () => {
    const kinds = readInvestingDividendPaste(PASTE).drafts.map((d) => d.suggestedKind);
    expect(kinds).toEqual(["unconfirmed", "unconfirmed", "ordinary", "ordinary"]);
  });

  it("warns when an amount looks scaled by a tax gross-up", () => {
    const [scaled] = readInvestingDividendPaste(PASTE).drafts;
    expect(scaled?.warnings.join(" ")).toContain("0.50 ÷ 0.85");
  });

  it("detects the 0.72 (28% company tax) gross-up too", () => {
    const r = readInvestingDividendPaste("Jan 10, 2025\t0.4166667\tF\tJan 20, 2025\t1%"); // 0.30 ÷ 0.72
    expect(r.drafts[0]?.warnings.join(" ")).toContain("0.30 ÷ 0.72");
  });

  it("ignores the Yield column and copes with a missing type letter", () => {
    const r = readInvestingDividendPaste("Jan 10, 2025 0.10 Jan 20, 2025 --");
    expect(r.ok).toBe(true);
    expect(r.drafts[0]).toMatchObject({ siteType: "", suggestedKind: "unconfirmed" });
  });

  it("reports text it can't read instead of skipping it", () => {
    const r = readInvestingDividendPaste(PASTE + "\nsomething odd here\nJan 10, 2025\t0.10\tF\tJan 20, 2025\t1%");
    expect(r.ok).toBe(false);
    expect(r.errors[0]?.message).toContain("something odd here");
    expect(r.drafts).toHaveLength(5);
  });

  it("flags a payment date before the ex-date, rejects bad amounts, and ignores exact duplicates", () => {
    const backwards = readInvestingDividendPaste("Jan 20, 2025\t0.10\tF\tJan 10, 2025\t1%");
    expect(backwards.drafts[0]?.warnings[0]).toContain("before the ex-date");

    const zero = readInvestingDividendPaste("Jan 20, 2025\t0\tF\tJan 30, 2025\t1%");
    expect(zero.ok).toBe(false);

    const dup = readInvestingDividendPaste("Jan 20, 2025\t0.10\tF\tJan 30, 2025\t1%\nJan 20, 2025\t0.100\tF\tJan 30, 2025\t1%");
    expect(dup.drafts).toHaveLength(1);
    expect(dup.errors[0]?.message).toContain("appears twice");
  });

  it("says so when nothing was found", () => {
    expect(readInvestingDividendPaste("hello").ok).toBe(false);
    expect(readInvestingDividendPaste("").errors[0]?.message).toContain("No dividends found");
  });
});

const REAL = new URL("../../samples/FSF-dividends-paste.txt", import.meta.url);
describe.skipIf(!existsSync(REAL))("real FSF dividend paste (local only)", () => {
  it("reads all 27 records with the four scaled amounts flagged", () => {
    const r = readInvestingDividendPaste(readFileSync(REAL, "utf8"));
    expect(r.ok).toBe(true);
    expect(r.drafts).toHaveLength(27);
    expect(r.drafts.filter((d) => d.warnings.some((w) => w.includes("looks scaled")))).toHaveLength(4);
  });
});
