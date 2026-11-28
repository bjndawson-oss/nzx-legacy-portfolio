import { Dec } from "../../../core/money/decimal.ts";
import { SCORE_LABEL, type ScoreId } from "../../../core/scoring/config.ts";
import { showScore, type ScoreResult } from "../../../core/scoring/score.ts";
import { formatMetric, METRIC_INFO } from "../analysis.ts";

const pct = (d: Dec) => `${d.mul(100).toFixed(0, Dec.ROUND_HALF_UP)}%`;

export function scoreBadge(s: ScoreResult, id?: ScoreId | "overall") {
  if (s.status !== "ok") return <span className="muted" title={s.reason}>Insufficient data</span>;
  return (
    <span title={`coverage ${pct(s.coverage)}${s.assumed ? `, ${s.assumed} assumed` : ""}`}>
      <strong>{showScore(s.value)}</strong>
      {id === "risk" && <span className="small muted"> (10 = lower risk)</span>}
      {s.coverage.lt(1) && <span className="small muted"> · {pct(s.coverage)} data</span>}
    </span>
  );
}

/** The full working for one score: every measure, how it became 0–10, and what it contributed. */
export function ScoreWorking({ id, score }: { id: ScoreId; score: ScoreResult }) {
  const shown = score.parts.filter((p) => p.status !== "off");
  const off = score.parts.filter((p) => p.status === "off");
  return (
    <div className="working">
      <h4>
        {SCORE_LABEL[id]}: {scoreBadge(score, id)}
      </h4>
      {score.status !== "ok" && <p className="warn small">Insufficient data: {score.reason}. Measures with data are still shown below.</p>}
      <table className="grid small">
        <thead>
          <tr><th>Measure</th><th>Value</th><th>How it's scored</th><th>0–10</th><th>Weight</th><th>Share</th><th>Adds</th></tr>
        </thead>
        <tbody>
          {shown.map((p) => (
            <tr key={p.metric}>
              <td title={METRIC_INFO[p.metric]?.help}>{METRIC_INFO[p.metric]?.label ?? p.metric}</td>
              <td>
                {p.raw && p.raw.value !== null ? formatMetric(p.raw) : <span className="muted">Missing: {p.missingText}</span>}
                {p.raw?.value !== null && p.status !== "used" && <div className="muted">Not scored: {p.missingText}</div>}
              </td>
              <td className="muted">{p.status === "used" ? p.method : p.ruleText}</td>
              <td>{p.n ? p.n.toFixed(1, Dec.ROUND_HALF_UP) : "—"}{p.status === "assumed" && <span className="muted"> (assumed)</span>}</td>
              <td>{p.weight.toFixed()}</td>
              <td>{p.effectiveWeight ? pct(p.effectiveWeight) : "—"}</td>
              <td>{p.contribution ? p.contribution.toFixed(2, Dec.ROUND_HALF_UP) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small muted">
        Coverage {pct(score.coverage)} of the weight has real data (minimum set in Score settings).
        {off.length > 0 && ` Switched off (weight 0): ${off.map((p) => METRIC_INFO[p.metric]?.label ?? p.metric).join(", ")}.`}
        {score.status === "ok" && " Shown values are rounded; contributions may differ from the total by up to 0.05 because of rounding."}
      </p>
    </div>
  );
}
