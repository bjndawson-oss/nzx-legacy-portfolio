import { describe, expect, it } from "vitest";
import { isScored, newEntry, normaliseTicker, parseTickerList, parseWatchlist, serialiseWatchlist, type WatchEntry } from "./watchlist.ts";

// Example tickers only (not anyone's holdings).
const sample: WatchEntry[] = [
  { ...newEntry("NZX:ZZB", "fund"), name: "Example Fund" },
  { ...newEntry("NZX:AAA"), name: 'Alpha "A" Ltd, NZ', listedDate: "2001-05-01" },
  newEntry("ASX:BBB"),
];

describe("watchlist", () => {
  it("normalises tickers", () => {
    expect(normaliseTicker("gne")).toBe("NZX:GNE");
    expect(normaliseTicker(" fsf.nz ")).toBe("NZX:FSF");
    expect(normaliseTicker("asx:cba")).toBe("ASX:CBA");
    expect(normaliseTicker("not a ticker!")).toBeNull();
    expect(normaliseTicker("")).toBeNull();
  });

  it("reads a pasted list, removing duplicates and reporting junk", () => {
    const r = parseTickerList("AAA, bbb ccc\nAAA; ??");
    expect(r.tickers).toEqual(["NZX:AAA", "NZX:BBB", "NZX:CCC"]);
    expect(r.problems).toHaveLength(1);
  });

  it("round-trips through the CSV file exactly (incl. quotes and commas in names)", () => {
    const text = serialiseWatchlist(sample);
    expect(text.split("\n")[0]).toBe("# schema=watchlist v1");
    const back = parseWatchlist(text);
    expect(back.problems).toEqual([]);
    expect(back.entries.map((e) => e.ticker)).toEqual(["ASX:BBB", "NZX:AAA", "NZX:ZZB"]); // companies first, then funds
    expect(back.entries.find((e) => e.ticker === "NZX:AAA")).toEqual(sample[1]);
    expect(serialiseWatchlist(back.entries)).toBe(text);
  });

  it("only scores active NZX companies", () => {
    expect(isScored(newEntry("NZX:AAA"))).toBe(true);
    expect(isScored(newEntry("NZX:AAA", "fund"))).toBe(false);
    expect(isScored(newEntry("ASX:AAA"))).toBe(false);
    expect(isScored({ ...newEntry("NZX:AAA"), status: "delisted" })).toBe(false);
  });

  it("reports bad rows with line numbers instead of dropping them silently", () => {
    const text = [
      "# schema=watchlist v1",
      "ticker,name,kind,currency,listed_date,status,notes",
      "NZX:AAA,Alpha,company,NZD,,active,",
      "bad ticker,x,company,NZD,,active,",
      "NZX:CCC,Gamma,share,NZD,,active,",
      "NZX:AAA,Dup,company,NZD,,active,",
    ].join("\n");
    const r = parseWatchlist(text);
    expect(r.entries.map((e) => e.ticker)).toEqual(["NZX:AAA"]);
    expect(r.problems.map((p) => p.line)).toEqual([4, 5, 6]);
  });

  it("refuses files that aren't watchlists, or are from a newer app version", () => {
    expect(parseWatchlist("ticker,name\nNZX:AAA,x").problems[0]?.message).toContain("Not a watchlist");
    expect(parseWatchlist("# schema=watchlist v9\n").problems[0]?.message).toContain("version 9");
  });
});
