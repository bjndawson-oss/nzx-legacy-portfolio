import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { importInvestingPrices } from "./investing-prices.ts";

// Small made-up files in investing.com's layout (safe to commit — not real market data).
const HEADER = '"Date","Price","Open","High","Low","Vol.","Change %"';
const csv = (...lines: string[]) => "﻿" + [HEADER, ...lines].join("\n");

describe("investing.com price importer", () => {
  it("reads quoted DD/MM/YYYY rows, newest first, into oldest-first rows", () => {
    const r = importInvestingPrices(
      csv('"07/01/2025","10.20","10.00","10.30","9.90","56.68K","2.00%"', '"06/01/2025","10.00","10.10","10.10","9.95","1.52M","0.00%"'),
    );
    expect(r.ok).toBe(true);
    expect(r.rows.map((x) => x.date)).toEqual(["2025-01-06", "2025-01-07"]);
    expect(r.rows[0]).toMatchObject({ close: "10.00", volume: "1520000", source: "investing.com-csv" });
    expect(r.rows[1]?.volume).toBe("56680");
  });

  it("keeps prices exactly as written and strips thousands separators", () => {
    const r = importInvestingPrices(csv('"06/01/2025","1,234.50","1,230.00","1,240.00","1,229.00","0.97K",""'));
    expect(r.rows[0]).toMatchObject({ close: "1234.50", open: "1230.00", volume: "970" });
  });

  it("drops weekend rows and reports each one", () => {
    const r = importInvestingPrices(
      csv('"06/01/2025","10.00","10","10","10","5K",""', '"05/01/2025","11.50","11.50","11.50","11.50","",""', '"04/01/2025","11.50","11.50","11.50","11.50","",""'),
    );
    expect(r.rows.map((x) => x.date)).toEqual(["2025-01-06"]);
    expect(r.dropped.map((d) => [d.date, d.reason])).toEqual([
      ["2025-01-04", "weekend"],
      ["2025-01-05", "weekend"],
    ]);
  });

  it("drops holiday filler rows (no volume, flat, same close as previous day)", () => {
    const r = importInvestingPrices(
      csv('"03/01/2025","3.49","3.49","3.49","3.49","",""', '"02/01/2025","3.49","3.47","3.50","3.46","18.30K",""'),
    );
    expect(r.rows.map((x) => x.date)).toEqual(["2025-01-02"]);
    expect(r.dropped[0]).toMatchObject({ date: "2025-01-03", reason: "holiday_filler" });
  });

  it("keeps but flags a no-volume flat row whose price differs from the day before", () => {
    const r = importInvestingPrices(
      csv('"07/01/2025","4.45","4.45","4.45","4.45","",""', '"06/01/2025","4.60","4.61","4.62","4.57","92.61K",""'),
    );
    expect(r.rows).toHaveLength(2);
    expect(r.rows[1]?.volume).toBeNull();
    expect(r.flags).toEqual([expect.objectContaining({ date: "2025-01-07", kind: "no_volume_flat" })]);
  });

  it("flags a large move (like a capital return) for the owner to explain", () => {
    const r = importInvestingPrices(
      csv('"02/04/2026","6.42","6.40","6.50","6.40","106K",""', '"01/04/2026","6.40","6.30","6.45","6.30","115K",""', '"31/03/2026","8.00","7.95","8.00","7.95","206K",""'),
    );
    expect(r.flags).toEqual([expect.objectContaining({ date: "2026-04-01", kind: "large_move" })]);
    expect(r.flags[0]?.detail).toContain("-20.00%");
  });

  it("labels a spike that goes straight back as likely bad data", () => {
    const r = importInvestingPrices(
      csv('"07/02/2023","2.79","2.80","2.85","2.79","44K",""', '"06/02/2023","3.25","3.25","3.30","3.25","16K",""', '"03/02/2023","2.80","2.86","2.86","2.80","1.9K",""'),
    );
    expect(r.flags.map((f) => [f.date, f.kind])).toEqual([["2023-02-06", "likely_bad_data"]]);
    expect(r.rows).toHaveLength(3); // never removed automatically
  });

  it("respects a custom large-move threshold", () => {
    const text = csv('"07/01/2025","10.60","10","10.6","10","1K",""', '"06/01/2025","10.00","10","10","10","1K",""');
    expect(importInvestingPrices(text).flags).toHaveLength(0);
    expect(importInvestingPrices(text, { largeMoveThreshold: "0.05" }).flags).toHaveLength(1);
  });

  it("flags low/high that don't contain open/close", () => {
    const r = importInvestingPrices(csv('"06/01/2025","10.50","10.00","10.20","9.90","1K",""'));
    expect(r.flags[0]?.kind).toBe("inconsistent_ohlc");
  });

  it("drops identical duplicates but refuses conflicting ones", () => {
    const same = importInvestingPrices(csv('"06/01/2025","10","10","10","10","1K",""', '"06/01/2025","10","10","10","10","1K",""'));
    expect(same.ok).toBe(true);
    expect(same.dropped[0]?.reason).toBe("duplicate");

    const conflict = importInvestingPrices(csv('"06/01/2025","10","10","10","10","1K",""', '"06/01/2025","11","11","11","11","1K",""'));
    expect(conflict.ok).toBe(false);
    expect(conflict.rows).toHaveLength(0);
    expect(conflict.errors).toHaveLength(2);
  });

  it("reports bad lines with line numbers instead of skipping them silently", () => {
    const r = importInvestingPrices(
      csv('"31/02/2025","10","10","10","10","1K",""', '"06/01/2025","abc","10","10","10","1K",""', '"07/01/2025","10","10","10","10","lots",""', '"08/01/2025","10","10","10","10","1K",""'),
    );
    expect(r.ok).toBe(false);
    expect(r.errors.map((e) => e.line)).toEqual([2, 3, 4]);
    expect(r.rows).toHaveLength(1);
  });

  it("rejects a file that isn't an investing.com price export", () => {
    const r = importInvestingPrices("date,close\n2025-01-06,10");
    expect(r.ok).toBe(false);
    expect(r.errors[0]?.message).toContain("missing column");
  });
});

// Runs only on the owner's PC, where the real (non-redistributable) download lives in samples/.
const REAL = new URL("../../samples/FSF Historical Data.csv", import.meta.url);
describe.skipIf(!existsSync(REAL))("real FSF download (local only)", () => {
  it("imports cleanly and catches the known problems", () => {
    const r = importInvestingPrices(readFileSync(REAL, "utf8"));
    expect(r.ok).toBe(true);
    expect(r.rows.every((x) => ![0, 6].includes(new Date(`${x.date}T00:00:00Z`).getUTCDay()))).toBe(true);
    expect(r.dropped.filter((d) => d.reason === "weekend").length).toBeGreaterThan(100);
    const byDate = Object.fromEntries(r.flags.map((f) => [f.date, f.kind]));
    expect(byDate["2026-04-01"]).toBe("large_move"); // capital return
    expect(byDate["2023-02-06"]).toBe("likely_bad_data"); // Waitangi Day stray row
  });
});
