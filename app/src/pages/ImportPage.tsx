import { useEffect, useState } from "react";
import type { WatchEntry } from "../../../core/watchlist/watchlist.ts";
import type { FolderVault } from "../vault/folder-vault.ts";
import { loadWatchlist } from "../vault/market-files.ts";
import { DividendImport } from "./DividendImport.tsx";
import { FxImport } from "./FxImport.tsx";
import { PriceImport } from "./PriceImport.tsx";

export function ImportPage({ vault }: { vault: FolderVault }) {
  const [watchlist, setWatchlist] = useState<WatchEntry[] | null>(null);
  const [mode, setMode] = useState<"prices" | "dividends" | "fx">("prices");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadWatchlist(vault).then(setWatchlist, (e: Error) => setError(e.message));
  }, [vault]);

  if (error) return <section className="card error">{error}</section>;
  if (!watchlist) return <section className="card">Loading…</section>;
  if (watchlist.length === 0) return <section className="card">Add companies to your watchlist first.</section>;

  return (
    <section className="card">
      <h2>Import data</h2>
      <div className="subtabs">
        <button className={mode === "prices" ? "tab active" : "tab"} onClick={() => setMode("prices")}>Price files</button>
        <button className={mode === "dividends" ? "tab active" : "tab"} onClick={() => setMode("dividends")}>Dividends (paste)</button>
        <button className={mode === "fx" ? "tab active" : "tab"} onClick={() => setMode("fx")}>Exchange rates</button>
      </div>
      {mode === "prices" && <PriceImport vault={vault} watchlist={watchlist} />}
      {mode === "dividends" && <DividendImport vault={vault} watchlist={watchlist} />}
      {mode === "fx" && <FxImport vault={vault} />}
    </section>
  );
}
