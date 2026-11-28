import { useEffect, useState } from "react";
import { daysBetween } from "../../../core/dates.ts";
import { isScored, type WatchEntry } from "../../../core/watchlist/watchlist.ts";
import { today } from "../clock.ts";
import type { FolderVault } from "../vault/folder-vault.ts";
import { loadDividends, loadPrices, loadWatchlist } from "../vault/market-files.ts";

interface Status {
  entry: WatchEntry;
  priceDays: number;
  firstPrice: string | null;
  lastPrice: string | null;
  lastClose: string | null;
  dividends: number;
  unchecked: number;
  lastExDate: string | null;
  error: string | null;
}

const STALE_DAYS = 10;

export function DataStatusPage({ vault }: { vault: FolderVault }) {
  const [rows, setRows] = useState<Status[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const list = await loadWatchlist(vault);
        setRows(
          await Promise.all(
            list.map(async (entry): Promise<Status> => {
              try {
                const [p, d] = await Promise.all([loadPrices(vault, entry.ticker), loadDividends(vault, entry.ticker)]);
                return {
                  entry, priceDays: p.length, firstPrice: p[0]?.date ?? null, lastPrice: p.at(-1)?.date ?? null, lastClose: p.at(-1)?.close ?? null,
                  dividends: d.length, unchecked: d.filter((x) => x.confirmedBy !== "company_announcement" && x.confirmedBy !== "nzx_record").length,
                  lastExDate: d.map((x) => x.exDate).sort().at(-1) ?? null, error: null,
                };
              } catch (e) {
                return { entry, priceDays: 0, firstPrice: null, lastPrice: null, lastClose: null, dividends: 0, unchecked: 0, lastExDate: null, error: (e as Error).message };
              }
            }),
          ),
        );
      } catch (e) {
        setError((e as Error).message);
      }
    })();
  }, [vault]);

  if (error) return <section className="card error">{error}</section>;
  if (!rows) return <section className="card">Checking your vault…</section>;
  const now = today();

  return (
    <section className="card">
      <h2>Data status</h2>
      <p className="muted">What's stored in your vault for each watchlist entry. Prices older than {STALE_DAYS} days are marked stale.</p>
      <table className="grid">
        <thead><tr><th>Ticker</th><th>Name</th><th>Prices</th><th>Latest close</th><th>Dividends</th><th>Status</th></tr></thead>
        <tbody>
          {rows.map((s) => {
            const age = s.lastPrice ? daysBetween(s.lastPrice, now) : null;
            const issues: string[] = [];
            if (s.error) issues.push(s.error);
            if (s.priceDays === 0) issues.push("no prices yet");
            else if (age !== null && age > STALE_DAYS) issues.push(`prices ${age} days old`);
            if (isScored(s.entry) && s.dividends === 0) issues.push("no dividend history yet");
            if (s.unchecked > 0) issues.push(`${s.unchecked} dividend(s) not checked against an announcement`);
            return (
              <tr key={s.entry.ticker}>
                <td className="mono">{s.entry.ticker}</td>
                <td>{s.entry.name}{isScored(s.entry) ? "" : <span className="small muted"> (tracked)</span>}</td>
                <td>{s.priceDays ? `${s.priceDays} days, ${s.firstPrice} → ${s.lastPrice}` : "—"}</td>
                <td>{s.lastClose ? `${s.lastClose} on ${s.lastPrice}` : "—"}</td>
                <td>{s.dividends ? `${s.dividends}, latest ex ${s.lastExDate}` : "—"}</td>
                <td className={s.error ? "error" : issues.length ? "warn" : "ok"}>{issues.length ? issues.join("; ") : "OK"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="small muted">Source: investing.com downloads and pasted tables, stored in {vault.name}. For your personal use only.</p>
    </section>
  );
}
