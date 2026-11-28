import { useEffect, useState } from "react";
import { assumedValue, defaultConfig, SCORE_IDS, SCORE_LABEL, validateConfig, type MetricRule, type ScoreId, type ScoringConfig } from "../../../core/scoring/config.ts";
import { METRIC_INFO } from "../analysis.ts";
import type { FolderVault } from "../vault/folder-vault.ts";
import { loadScoringConfig, saveScoringConfig } from "../vault/market-files.ts";

const MANUAL = new Set(["debt_to_equity", "interest_cover", "payout_ratio", "profitable_years_10", "news_flag"]);

export function ScoringSettingsPage({ vault }: { vault: FolderVault }) {
  const [config, setConfig] = useState<ScoringConfig | null>(null);
  const [saved, setSaved] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadScoringConfig(vault).then((r) => { setConfig(r.config); setSaved(r.saved); }, (e: Error) => setError(e.message));
  }, [vault]);

  if (error) return <section className="card error">{error}</section>;
  if (!config) return <section className="card">Loading…</section>;

  const change = (next: ScoringConfig) => { setConfig(next); setDirty(true); setMessage(null); };
  const setRule = (sid: ScoreId, i: number, c: Partial<MetricRule>) => {
    const next = structuredClone(config);
    next.scores[sid].metrics[i] = { ...next.scores[sid].metrics[i]!, ...c };
    change(next);
  };
  const problems = validateConfig(config);

  const save = async () => {
    try {
      await saveScoringConfig(vault, config);
      setDirty(false);
      setSaved(true);
      setMessage({ ok: true, text: `Saved to ${vault.name}\\scoring-config.json. The Companies tab uses it straight away.` });
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    }
  };

  return (
    <section className="card">
      <h2>Score settings</h2>
      <p className="muted">
        Choose what matters to you. Weights are relative (3 counts three times as much as 1; 0 switches a measure off).
        Linear measures score 0 at one end of the range and 10 at the other. Ranked measures compare companies with each other.
        {saved ? "" : " You're using the starting settings; nothing is saved yet."}
      </p>

      {SCORE_IDS.map((sid) => (
        <div key={sid} className="settings-block">
          <h3>{SCORE_LABEL[sid]}{sid === "risk" && <span className="small muted"> (10 = lower risk)</span>}</h3>
          <label className="inline small">Minimum coverage %
            <input className="short" value={config.scores[sid].minCoveragePct} onChange={(e) => { const n = structuredClone(config); n.scores[sid].minCoveragePct = e.target.value.trim(); change(n); }} />
          </label>
          <table className="grid small">
            <thead><tr><th>Measure</th><th>Weight</th><th>Scored by</th><th>Better when</th><th>Scores 0/10 at</th><th>If missing</th></tr></thead>
            <tbody>
              {config.scores[sid].metrics.map((r, i) => {
                const a = assumedValue(r.missing);
                return (
                  <tr key={r.metric} className={r.weight === "0" ? "muted" : ""}>
                    <td title={METRIC_INFO[r.metric].help}>{METRIC_INFO[r.metric].label}{MANUAL.has(r.metric) && <span className="small muted"> (manual, later)</span>}</td>
                    <td><input className="short" value={r.weight} onChange={(e) => setRule(sid, i, { weight: e.target.value.trim() })} /></td>
                    <td>
                      {r.method === "bands" ? "bands" : (
                        <select value={r.method} onChange={(e) => setRule(sid, i, { method: e.target.value as MetricRule["method"], ...(e.target.value === "linear" && !r.lo ? { lo: "0", hi: "1" } : {}) })}>
                          <option value="linear">linear range</option>
                          <option value="percentile">rank vs others</option>
                        </select>
                      )}
                    </td>
                    <td>
                      <select value={r.direction} onChange={(e) => setRule(sid, i, { direction: e.target.value as MetricRule["direction"] })}>
                        <option value="higher">higher</option>
                        <option value="lower">lower</option>
                      </select>
                    </td>
                    <td className="nowrap">
                      {r.method === "linear" ? (
                        <>
                          <input className="short" value={r.lo} onChange={(e) => setRule(sid, i, { lo: e.target.value.trim() })} /> to{" "}
                          <input className="short" value={r.hi} onChange={(e) => setRule(sid, i, { hi: e.target.value.trim() })} />
                        </>
                      ) : r.method === "bands" ? (
                        <span className="muted">{r.bands.map((b) => (b.upTo ? `≤${b.upTo}→${b.score}` : `else→${b.score}`)).join(", ")}</span>
                      ) : (
                        <span className="muted">needs ≥ 5 companies</span>
                      )}
                    </td>
                    <td className="nowrap">
                      <select value={a !== null ? "assume" : r.missing} onChange={(e) => setRule(sid, i, { missing: e.target.value === "assume" ? "assume:5" : e.target.value })}>
                        <option value="exclude">leave out</option>
                        <option value="assume">assume a score</option>
                        <option value="require">required</option>
                      </select>
                      {a !== null && <input className="short" value={a} onChange={(e) => setRule(sid, i, { missing: `assume:${e.target.value.trim()}` })} />}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ))}

      <div className="settings-block">
        <h3>Overall</h3>
        <p className="small">
          {SCORE_IDS.map((sid) => (
            <label key={sid} className="inline">{SCORE_LABEL[sid]} weight
              <input className="short" value={config.overall.weights[sid]} onChange={(e) => { const n = structuredClone(config); n.overall.weights[sid] = e.target.value.trim(); change(n); }} />
            </label>
          ))}
          <label className="inline">Minimum coverage %
            <input className="short" value={config.overall.minCoveragePct} onChange={(e) => { const n = structuredClone(config); n.overall.minCoveragePct = e.target.value.trim(); change(n); }} />
          </label>
        </p>
        <p className="small">
          <label className="inline">Dividend cut means a fall of more than %
            <input className="short" value={config.cutTolerancePct} onChange={(e) => change({ ...config, cutTolerancePct: e.target.value.trim() })} />
          </label>
          <label className="inline">Flag day-to-day moves of %
            <input className="short" value={config.jumpThresholdPct} onChange={(e) => change({ ...config, jumpThresholdPct: e.target.value.trim() })} />
          </label>
        </p>
      </div>

      {problems.length > 0 && <div className="warn"><p>Fix before saving:</p><ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul></div>}
      {message && <p className={message.ok ? "ok" : "error"}>{message.text}</p>}
      <p>
        <button className="primary" disabled={!dirty || problems.length > 0} onClick={() => void save()}>Save settings</button>{" "}
        <button onClick={() => change(defaultConfig())}>Reset to starting settings</button>
      </p>
    </section>
  );
}
