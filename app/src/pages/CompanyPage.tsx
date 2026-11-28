import { useState } from "react";
import type { CorporateAction } from "../../../core/market/corporate-actions.ts";
import type { MetricId, MetricValue } from "../../../core/metrics/metrics.ts";
import { SCORE_IDS, SCORE_LABEL } from "../../../core/scoring/config.ts";
import { isScored } from "../../../core/watchlist/watchlist.ts";
import { formatMetric, METRIC_INFO, showDate, type Analysis, type TickerData, type VaultData } from "../analysis.ts";
import { ActionForm, ACTION_LABEL } from "../components/ActionForm.tsx";
import { PriceChart } from "../components/PriceChart.tsx";
import { ScoreWorking, scoreBadge } from "../components/ScoreWorking.tsx";
import type { FolderVault } from "../vault/folder-vault.ts";
import { appendAction } from "../vault/market-files.ts";

const PRICE_MEASURES: MetricId[] = ["price_return_1y", "price_cagr_3y", "price_cagr_5y", "vs_200d_avg", "pos_52w", "price_vs_5y_avg", "volatility_1y", "max_drawdown_5y", "liquidity_90d", "years_listed"];
const DIVIDEND_MEASURES: MetricId[] = ["div_yield_ttm", "div_growth_5y", "div_streak", "div_cuts_10y", "total_return_5y", "total_return_10y"];

function MeasureRow({ m }: { m: MetricValue }) {
  const info = METRIC_INFO[m.id];
  return (
    <tr>
      <td>
        {info.label}
        <div className="small muted">{info.help}</div>
      </td>
      <td className="nowrap">{m.value === null ? <span className="muted">Missing</span> : <strong>{formatMetric(m)}</strong>}</td>
      <td className="small">
        {m.missing && <div className="muted">{m.missing.detail}</div>}
        {m.inputs.map(([k, v]) => (
          <div key={k}><span className="muted">{k}:</span> {v}</div>
        ))}
      </td>
    </tr>
  );
}

export function CompanyPage({ vault, data, ticker: t, analysis, onBack, onChanged }: {
  vault: FolderVault; data: VaultData; ticker: TickerData; analysis: Analysis; onBack: () => void; onChanged: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const snap = analysis.snapshots.get(t.entry.ticker)!;
  const scores = analysis.scores.get(t.entry.ticker);
  const scored = isScored(t.entry);

  // A big move you marked as a capital return or split, with no action recorded yet → suggest its date
  const pending = data.decisions
    .filter((d) => d.ticker === t.entry.ticker && (d.reason === "capital_return" || d.reason === "split"))
    .find((d) => !t.actions.some((a) => a.effectiveDate === d.date));

  const save = async (a: CorporateAction) => {
    await appendAction(vault, a);
    setAdding(false);
    onChanged();
  };

  return (
    <>
      <section className="card">
        <p><button className="link-plain" onClick={onBack}>← All companies</button></p>
        <div className="company-head">
          <h2>{t.entry.ticker.replace("NZX:", "")} · {t.entry.name}</h2>
          {snap.price && (
            <div className="muted">
              Close <strong className="big">{snap.price.close}</strong> {t.entry.currency} on {showDate(snap.price.date)} · source {snap.price.source}
            </div>
          )}
        </div>
        {t.error && <p className="error">{t.error}</p>}
        {snap.warnings.length > 0 && (
          <div className="warn notice-warn">
            <strong>Please check:</strong>
            <ul>{snap.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
            Measures for this {scored ? "company" : "fund"} may be off until these are sorted.
          </div>
        )}
        <PriceChart prices={t.prices} actions={t.actions} ticker={t.entry.ticker} />
      </section>

      {scored && scores && (
        <section className="card">
          <h3>Scores, ranked by your criteria</h3>
          <div className="score-row">
            {SCORE_IDS.map((id) => (
              <div key={id} className="score-tile"><div className="small muted">{SCORE_LABEL[id]}</div>{scoreBadge(scores.scores[id], id)}</div>
            ))}
            <div className="score-tile"><div className="small muted">Overall</div>{scoreBadge(scores.overall, "overall")}</div>
          </div>
          {scores.overall.status !== "ok" && <p className="small muted">Overall: Insufficient data ({scores.overall.reason}).</p>}
          <details>
            <summary>Show the working</summary>
            {SCORE_IDS.map((id) => <ScoreWorking key={id} id={id} score={scores.scores[id]} />)}
            <p className="small muted">
              Overall = your weights across the three scores ({SCORE_IDS.map((id) => `${SCORE_LABEL[id]} ${data.config.overall.weights[id]}`).join(", ")}); a score with insufficient data is left out.
              Snapshot date {showDate(analysis.asOf)}.
            </p>
          </details>
        </section>
      )}
      {!scored && (
        <section className="card small muted">Funds and ETFs are tracked but not scored. Scores compare companies against each other.</section>
      )}

      <section className="card">
        <h3>Price measures</h3>
        <table className="grid"><tbody>{PRICE_MEASURES.map((id) => <MeasureRow key={id} m={snap.metrics[id]} />)}</tbody></table>
        <h3>Dividend measures</h3>
        <p className="small muted">
          {snap.dividendCoverageFrom
            ? `Dividend history stored from ${showDate(snap.dividendCoverageFrom)} (${t.dividends.length} payments). Earlier years count as unknown, not zero.`
            : "No dividend history stored yet. Paste it under Import data → Dividends."}
        </p>
        <table className="grid"><tbody>{DIVIDEND_MEASURES.map((id) => <MeasureRow key={id} m={snap.metrics[id]} />)}</tbody></table>
      </section>

      <section className="card">
        <h3>Corporate actions</h3>
        <p className="small muted">
          Splits, capital returns and similar events change the price without changing what you own. Recording them (from the company's announcement)
          lets the measures compare like with like. Stored prices are never changed.
        </p>
        {snap.effects.length > 0 ? (
          <table className="grid small">
            <thead><tr><th>Date</th><th>Type</th><th>Effect on earlier prices</th><th>Checked against</th><th>Note</th></tr></thead>
            <tbody>
              {snap.effects.map((e) => (
                <tr key={e.action.effectiveDate + e.action.type + e.action.recordedAt}>
                  <td>{showDate(e.action.effectiveDate)}</td>
                  <td>{ACTION_LABEL[e.action.type]}</td>
                  <td className={e.factor ? "" : "warn"}>{e.factor ? e.explanation : `Not applied: ${e.explanation}`}</td>
                  <td>{e.action.confirmedBy.replace("_", " ")}</td>
                  <td>{e.action.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">None recorded.</p>
        )}
        {adding ? (
          <ActionForm ticker={t.entry.ticker} suggestDate={pending?.date ?? ""} onSave={save} onCancel={() => setAdding(false)} />
        ) : (
          <p><button onClick={() => setAdding(true)}>Record a corporate action</button></p>
        )}
      </section>
    </>
  );
}
