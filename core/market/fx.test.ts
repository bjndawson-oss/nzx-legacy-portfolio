// Rates below are invented.
import { describe, expect, it } from "vitest";
import { frankfurterUrl, mergeFx, parseFrankfurter, parseFxFile, rateOn, serialiseFxFile, type FxRow } from "./fx.ts";

const row = (date: string, rate: string): FxRow => ({ date, rate, source: "test", fetchedAt: "" });

describe("exchange rates", () => {
  it("builds the Frankfurter v2 URL", () => {
    expect(frankfurterUrl("AUD", "NZD", "2024-01-01", "2024-02-01")).toBe("https://api.frankfurter.dev/v2/rates?base=AUD&quotes=NZD&from=2024-01-01&to=2024-02-01");
  });

  it("reads a Frankfurter reply and rejects anything unexpected", () => {
    const ok = parseFrankfurter([{ date: "2024-11-11", base: "AUD", quote: "NZD", rate: 1.1 }, { date: "2024-11-12", base: "AUD", quote: "NZD", rate: 1.1012 }], "AUD", "NZD", "now");
    expect(ok.rows.map((r) => [r.date, r.rate])).toEqual([["2024-11-11", "1.1"], ["2024-11-12", "1.1012"]]);
    expect(ok.problems).toEqual([]);
    expect(parseFrankfurter({ rates: {} }, "AUD", "NZD", "now").problems[0]).toMatch(/wasn't a list/);
    expect(parseFrankfurter([{ date: "2024-11-11", base: "USD", quote: "NZD", rate: 1.7 }], "AUD", "NZD", "now").problems).toHaveLength(1);
    expect(parseFrankfurter([{ date: "2024-11-11", base: "AUD", quote: "NZD", rate: -1 }], "AUD", "NZD", "now").problems).toHaveLength(1);
  });

  it("file round-trip", () => {
    const rows = [row("2024-01-02", "1.08"), row("2024-01-01", "1.0771")];
    expect(parseFxFile(serialiseFxFile(rows)).rows.map((r) => r.date)).toEqual(["2024-01-01", "2024-01-02"]);
  });

  it("merge never overwrites a stored rate", () => {
    const m = mergeFx([row("2024-01-01", "1.08")], [row("2024-01-01", "1.0800"), row("2024-01-02", "1.09"), row("2024-01-01", "1.07")]);
    expect([m.added, m.unchanged, m.conflicts.length]).toEqual([1, 1, 1]);
    expect(m.merged[0]!.rate).toBe("1.08");
  });

  it("rate on a date = latest stored date on or before it, within 7 days (04 §7)", () => {
    const rows = [row("2024-01-01", "1.01"), row("2024-01-05", "1.05"), row("2024-03-01", "1.3")];
    expect(rateOn(rows, "2024-01-05")?.rate).toBe("1.05");
    expect(rateOn(rows, "2024-01-09")?.rate).toBe("1.05");
    expect(rateOn(rows, "2024-01-20")).toBeNull();
    expect(rateOn(rows, "2023-12-31")).toBeNull();
  });
});
