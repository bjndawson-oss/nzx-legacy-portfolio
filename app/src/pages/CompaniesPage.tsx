import { useEffect, useMemo, useState } from "react";
import { SCORE_IDS } from "../../../core/scoring/config.ts";
import { rankScores } from "../../../core/scoring/score.ts";
import { isScored } from "../../../core/watchlist/watchlist.ts";
import { analyse, formatMetric, loadVaultData, showDate, type VaultData } from "../analysis.ts";
import { scoreBadge } from "../components/ScoreWorking.tsx";
import type { FolderVault } from "../vault/folder-vault.ts";
import { CompanyPage } from "./CompanyPage.tsx";

export function CompaniesPage({ vault }: { vault: FolderVault }) {
  const [data, setData] = useState<VaultData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    loadVaultData(vault).then(setData, (e: Error) => setError(e.message));
  }, [vault, reloads]);

  const analysis = useMemo(() => (data ? analyse(data, data.config) : null), [data]);

  if (error) return <section className="card error">{error}</section>;
  if (!data || !analysis) return <section className="card">Working out measures and scores…</section>;
  if (data.tickers.length === 0) return <section className="card">Add companies to your watchlist first.</section>;

  if (selected) {
    const t = data.tickers.find((x) => x.entry.ticker === selected);
    if (t) return <CompanyPage vault={vault} data={data} ticker={t} analysis={analysis} onBack={() => setSelected(null)} onChanged={() => setReloads((n) => n + 1)} />;
  }

  const companies = data.tickers.filter((t) => isScored(t.entry));
  const funds = data.tickers.filter((t) => !isScored(t.entry));
  const { ranked, insufficient } = rankScores(companies.map((t) => analysis.scores.get(t.entry.ticker)!).filter(Boolean));
  const byTicker = new Map(data.tickers.map((t) => [t.entry.ticker, t]));

  const row = (ticker: string, rank: number | null) => {
    const t = byTicker.get(ticker)!;
    const snap = analysis.snapshots.get(ticker)!;
    const s = analysis.scores.get(ticker)!;
    return (
      <tr key={ticker} className="clickable" onClick={() => setSelected(ticker)}>
        <td>{rank ?? ""}</td>
        <td className="mono">{ticker}</td>
        <td>{t.entry.name}</td>
        <td className="nowrap">{snap.price ? <>{snap.price.close} <span className="small muted">{showDate(snap.price.date)}</span></> : <span className="muted">no prices</span>}</td>
        {SCORE_IDS.map((id) => <td key={id}>{scoreBadge(s.scores[id])}</td>)}
        <td>{scoreBadge(s.overall)}</td>
        <td>{snap.warnings.length + (t.error ? 1 : 0) > 0 ? <span className="warn" title={[t.error, ...snap.warnings].filter(Boolean).join("\n")}>⚠ {snap.warnings.length + (t.error ? 1 : 0)}</span> : ""}</td>
      </tr>
    );
  };

  return (
    <>
      <section className="card">
        <h2>Companies</h2>
        <p className="muted">
          <strong>Ranked by your criteria</strong>, not a recommendation. Scores use the data in your vault as at {showDate(analysis.asOf)}.
          Click a company for its chart and the full working behind every number.
        </p>
        <table className="grid">
          <thead>
            <tr><th>#</th><th>Ticker</th><th>Name</th><th>Latest close</th><th>Opportunity</th><th>Risk</th><th>Longevity</th><th>Overall</th><th /></tr>
          </thead>
          <tbody>
            {ranked.map((s, i) => row(s.ticker, i + 1))}
            {insufficient.length > 0 && ranked.length > 0 && (
              <tr><td colSpan={9} className="small muted section-row">Not enough data for an overall score yet</td></tr>
            )}
            {insufficient.map((s) => row(s.ticker, null))}
          </tbody>
        </table>
        {ranked.length === 0 && (
          <div className="notice small">
            <p><strong>Why no overall scores yet?</strong> Most measures need either several years of prices or a dividend history:</p>
            <ul>
              <li>Download longer price history (e.g. from 2010) for companies that only have a month. That fills in price swings, biggest fall, and the price-vs-average measures.</li>
              <li>Paste each company's dividend table under Import data → Dividends. That fills in yield, dividend growth, streak and cuts.</li>
              <li>If you'd rather see partial scores now, lower the minimum coverage under Score settings.</li>
            </ul>
          </div>
        )}
      </section>

      {funds.length > 0 && (
        <section className="card">
          <h2>Funds &amp; ETFs (tracked, not scored)</h2>
          <table className="grid">
            <thead><tr><th>Ticker</th><th>Name</th><th>Latest close</th><th>1 year</th><th>5 years (per year)</th><th>Biggest fall (5y)</th></tr></thead>
            <tbody>
              {funds.map((t) => {
                const snap = analysis.snapshots.get(t.entry.ticker)!;
                const cell = (id: "price_return_1y" | "price_cagr_5y" | "max_drawdown_5y") => {
                  const m = snap.metrics[id];
                  return <td title={m.missing?.detail}>{m.value === null ? <span className="muted">—</span> : formatMetric(m)}</td>;
                };
                return (
                  <tr key={t.entry.ticker} className="clickable" onClick={() => setSelected(t.entry.ticker)}>
                    <td className="mono">{t.entry.ticker}</td>
                    <td>{t.entry.name}</td>
                    <td className="nowrap">{snap.price ? <>{snap.price.close} <span className="small muted">{showDate(snap.price.date)}</span></> : <span className="muted">no prices</span>}</td>
                    {cell("price_return_1y")}
                    {cell("price_cagr_5y")}
                    {cell("max_drawdown_5y")}
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="small muted">Price changes exclude distributions.</p>
        </section>
      )}
    </>
  );
}
