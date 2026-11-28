import { describe, expect, it } from "vitest";
import { findPersonalData } from "./guard.ts";

const file = (path: string, firstLine = "") => ({ path, firstLine });

describe("personal-data guard", () => {
  it("blocks a ledger file by name (Phase 0 exit criterion)", () => {
    const result = findPersonalData([file("ledger.csv")]);
    expect(result).toHaveLength(1);
    expect(result[0]?.path).toBe("ledger.csv");
  });

  it("blocks vault files anywhere in the tree, any case", () => {
    const paths = [
      "public-data/Ledger-2026.csv",
      "somewhere/vault.json",
      "x/holdings.csv",
      "backups/NZX-Legacy-backup-2026-11-26T1930.nzxlp-backup",
      "NZX-Legacy-Vault/settings.json",
      "app/score-log/2026-W48.json",
      "scoring-config.json",
      "private/watchlist.csv",
    ];
    expect(findPersonalData(paths.map((p) => file(p))).map((v) => v.path)).toEqual(paths);
  });

  it("blocks a renamed vault file by its schema header", () => {
    const result = findPersonalData([file("public-data/prices/AIR.csv", "# schema=ledger v1")]);
    expect(result[0]?.reason).toContain("ledger");
  });

  it("blocks downloaded market data, which we may not redistribute", () => {
    const paths = [
      "samples/FSF-dividends-paste.txt",
      "market-data/prices/FSF.csv",
      "anywhere/FSF Historical Data.csv",
    ];
    expect(findPersonalData(paths.map((p) => file(p))).map((v) => v.path)).toEqual(paths);
  });

  it("handles Windows path separators and a UTF-8 BOM", () => {
    expect(findPersonalData([file("data\\ledger.csv")])).toHaveLength(1);
    expect(findPersonalData([file("a.csv", "﻿# schema=snapshots v1")])).toHaveLength(1);
  });

  it("blocks vault market-data files by name or contents (D-20: market data is never published)", () => {
    const blocked = [
      file("x/prices/NZX-ABC.csv", "# schema=prices v1"),
      file("x/dividends/NZX-ABC.csv", "# schema=dividends v1"),
      file("market-decisions.csv"),
      file("corporate-actions.csv"),
      file("import-log.csv"),
      file("Temp/Market_Data_Files/ABC.csv"),
    ];
    expect(findPersonalData(blocked)).toHaveLength(blocked.length);
  });

  it("allows normal source files", () => {
    const ok = [
      file("core/market/store.ts", "/**"),
      file("core/ledger/replay.ts", "import x from 'y';"),
      file(".vscode/settings.json", "{"),
      file("docs/03-data-model.md", "# 03 — Data model"),
    ];
    expect(findPersonalData(ok)).toEqual([]);
  });
});
