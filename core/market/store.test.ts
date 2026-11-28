import { describe, expect, it } from "vitest";
import {
  findPreviousImport,
  latestDecisions,
  matchFileToTicker,
  mergeDividends,
  mergePrices,
  parseDecisions,
  parseDividendFile,
  parseImportLog,
  parsePriceFile,
  priceFilePath,
  serialiseDecisions,
  serialiseDividendFile,
  serialiseImportLog,
  serialisePriceFile,
  type StoredDividend,
  type StoredPrice,
} from "./store.ts";

const price = (date: string, close: string, extra: Partial<StoredPrice> = {}): StoredPrice => ({
  date, open: close, high: close, low: close, close, volume: "1000", currency: "NZD", source: "investing.com-csv", fetchedAt: "2026-11-28T17:00:00+13:00", flag: "", ...extra,
});
const div = (exDate: string, amount: string, kind: StoredDividend["kind"] = "ordinary"): StoredDividend => ({
  exDate, payDate: "", amountPerShare: amount, currency: "NZD", kind, imputationCreditPerShare: "", source: "investing.com-paste", confirmedBy: "", fetchedAt: "t", note: "",
});

describe("file names and tickers", () => {
  it("uses Windows-safe file names", () => {
    expect(priceFilePath("NZX:ABC")).toBe("prices/NZX-ABC.csv");
  });

  it("matches downloaded files to watchlist tickers", () => {
    const list = ["NZX:ABC", "NZX:AB", "NZX:XYZ"];
    expect(matchFileToTicker("ABC Historical Data.csv", list)).toBe("NZX:ABC");
    expect(matchFileToTicker("ABC Historical Data (1).csv", list)).toBe("NZX:ABC");
    expect(matchFileToTicker("abc.nz.csv", list)).toBe("NZX:ABC");
    expect(matchFileToTicker("NZX-XYZ prices.csv", list)).toBe("NZX:XYZ");
    expect(matchFileToTicker("AB Historical Data.csv", list)).toBe("NZX:AB"); // not confused with ABC
    expect(matchFileToTicker("Holiday photos.csv", list)).toBeNull();
  });
});

describe("price store", () => {
  it("round-trips through the vault file format", () => {
    const rows = [price("2026-01-06", "10.00"), price("2026-01-05", "9.50", { volume: null, flag: "kept: real move" })];
    const text = serialisePriceFile(rows);
    expect(text.split("\n")[0]).toBe("# schema=prices v1");
    const back = parsePriceFile(text);
    expect(back.problems).toEqual([]);
    expect(back.rows.map((r) => r.date)).toEqual(["2026-01-05", "2026-01-06"]);
    expect(back.rows[0]).toEqual(rows[1]);
  });

  it("merges an overlapping download: adds only new days", () => {
    const r = mergePrices([price("2026-01-05", "9.50"), price("2026-01-06", "10.00")], [price("2026-01-06", "10.0"), price("2026-01-07", "10.20")]);
    expect(r.added).toEqual(["2026-01-07"]);
    expect(r.unchanged).toBe(1); // 10.0 equals 10.00
    expect(r.conflicts).toEqual([]);
    expect(r.merged.map((x) => x.date)).toEqual(["2026-01-05", "2026-01-06", "2026-01-07"]);
  });

  it("never silently overwrites a changed old value — reports a conflict and keeps the existing row", () => {
    const existing = [price("2026-01-06", "10.00")];
    const r = mergePrices(existing, [price("2026-01-06", "11.00")]);
    expect(r.conflicts).toHaveLength(1);
    expect(r.merged[0]?.close).toBe("10.00");
  });
});

describe("dividend store", () => {
  it("round-trips, keeping a missing imputation credit as blank (missing, not zero)", () => {
    const rows = [div("2026-03-27", "0.24"), div("2026-03-27", "0.16", "special")];
    const back = parseDividendFile(serialiseDividendFile(rows));
    expect(back.problems).toEqual([]);
    expect(back.rows).toHaveLength(2);
    expect(back.rows[0]?.imputationCreditPerShare).toBe("");
  });

  it("allows an ordinary and a special on the same ex-date, and flags changed amounts", () => {
    const existing = [div("2026-03-27", "0.24")];
    const r = mergeDividends(existing, [div("2026-03-27", "0.16", "special"), div("2026-03-27", "0.240"), div("2025-10-01", "0.35")]);
    expect(r.added.map((d) => `${d.exDate} ${d.kind}`)).toEqual(["2026-03-27 special", "2025-10-01 ordinary"]);
    expect(r.unchanged).toBe(1);
    const changed = mergeDividends(existing, [div("2026-03-27", "0.40")]);
    expect(changed.conflicts).toHaveLength(1);
    expect(changed.merged[0]?.amountPerShare).toBe("0.24");
  });
});

describe("decisions and import log", () => {
  it("keeps every decision but uses the latest one per date", () => {
    const rows = [
      { ticker: "NZX:ABC", date: "2023-02-06", decision: "keep" as const, reason: "unknown" as const, note: "", decidedAt: "1" },
      { ticker: "NZX:ABC", date: "2023-02-06", decision: "exclude" as const, reason: "bad_data" as const, note: "public holiday", decidedAt: "2" },
      { ticker: "NZX:XYZ", date: "2023-02-06", decision: "keep" as const, reason: "real_move" as const, note: "", decidedAt: "3" },
    ];
    const back = parseDecisions(serialiseDecisions(rows)).rows;
    expect(back).toEqual(rows);
    expect(latestDecisions(back, "NZX:ABC").get("2023-02-06")?.decision).toBe("exclude");
  });

  it("recognises a file that was already imported", () => {
    const log = parseImportLog(serialiseImportLog([
      { importedAt: "t1", kind: "prices", ticker: "NZX:ABC", fileName: "ABC Historical Data.csv", fileSize: "100", fileModified: "5", rowsAdded: 10, rowsUnchanged: 0, conflicts: 0, excluded: 1 },
    ]));
    expect(findPreviousImport(log, "ABC Historical Data.csv", "100", "5")?.rowsAdded).toBe(10);
    expect(findPreviousImport(log, "ABC Historical Data.csv", "101", "5")).toBeNull();
  });
});
