/**
 * Your scoring settings (docs/04b §4). Stored privately in the vault as scoring-config.json.
 * Numbers are decimal strings so they round-trip exactly.
 */
import type { MetricId } from "../metrics/metrics.ts";
import { parseDec } from "../money/decimal.ts";

export const SCORING_CONFIG_FILE = "scoring-config.json";

export type ScoreId = "opportunity" | "risk" | "longevity";
export const SCORE_IDS: readonly ScoreId[] = ["opportunity", "risk", "longevity"];
export const SCORE_LABEL: Record<ScoreId, string> = { opportunity: "Opportunity", risk: "Risk", longevity: "Longevity" };

export type Method = "linear" | "percentile" | "bands";
export type Direction = "higher" | "lower";

export interface Band {
  /** Upper bound (inclusive), or "" for "everything else" */
  upTo: string;
  score: string;
}

export interface MetricRule {
  metric: MetricId;
  weight: string;
  method: Method;
  direction: Direction;
  lo: string;
  hi: string;
  bands: Band[];
  /** "exclude" | "require" | "assume:<n 0–10>" */
  missing: string;
}

export interface ScoreConfig {
  minCoveragePct: string;
  metrics: MetricRule[];
}

export interface ScoringConfig {
  version: 1;
  scores: Record<ScoreId, ScoreConfig>;
  overall: { weights: Record<ScoreId, string>; minCoveragePct: string };
  cutTolerancePct: string;
  jumpThresholdPct: string;
}

const rule = (metric: MetricId, weight: string, method: Method, direction: Direction, lo = "", hi = "", bands: Band[] = []): MetricRule => ({
  metric, weight, method, direction, lo, hi, bands, missing: "exclude",
});

/** Starting settings from docs/04b §4.2. Manual metrics start at weight 0 (off). */
export function defaultConfig(): ScoringConfig {
  return {
    version: 1,
    scores: {
      opportunity: {
        minCoveragePct: "60",
        metrics: [
          rule("div_yield_ttm", "3", "linear", "higher", "0.00", "0.08"),
          rule("price_vs_5y_avg", "2", "linear", "lower", "0.70", "1.30"),
          rule("pos_52w", "1", "linear", "lower", "0.00", "1.00"),
          rule("div_growth_5y", "2", "linear", "higher", "-0.05", "0.10"),
          rule("news_flag", "0", "linear", "higher", "-2", "2"),
        ],
      },
      risk: {
        minCoveragePct: "60",
        metrics: [
          rule("volatility_1y", "3", "percentile", "lower"),
          rule("max_drawdown_5y", "2", "linear", "lower", "0.10", "0.60"),
          rule("liquidity_90d", "1", "percentile", "higher"),
          rule("debt_to_equity", "0", "linear", "lower", "0.0", "2.0"),
          rule("interest_cover", "0", "linear", "higher", "1.5", "10"),
        ],
      },
      longevity: {
        minCoveragePct: "60",
        metrics: [
          rule("years_listed", "2", "linear", "higher", "2", "30"),
          rule("div_streak", "3", "linear", "higher", "0", "15"),
          rule("div_cuts_10y", "2", "linear", "lower", "0", "4"),
          rule("total_return_10y", "1", "linear", "higher", "-0.02", "0.12"),
          rule("profitable_years_10", "0", "linear", "higher", "5", "10"),
          rule("payout_ratio", "0", "bands", "higher", "", "", [
            { upTo: "0.3", score: "6" },
            { upTo: "0.7", score: "10" },
            { upTo: "0.9", score: "6" },
            { upTo: "", score: "2" },
          ]),
        ],
      },
    },
    overall: { weights: { opportunity: "1", risk: "1", longevity: "1" }, minCoveragePct: "67" },
    cutTolerancePct: "5",
    jumpThresholdPct: "15",
  };
}

/** Parses an assume rule; returns the assumed 0–10 value or null. */
export function assumedValue(missing: string): string | null {
  const m = /^assume:(.+)$/.exec(missing);
  return m && m[1] !== undefined ? m[1] : null;
}

/** Everything wrong with a config, in plain English (empty = OK). */
export function validateConfig(c: ScoringConfig): string[] {
  const p: string[] = [];
  const num = (s: string, what: string, min?: number, max?: number) => {
    const d = parseDec(s);
    if (d === null) p.push(`${what}: "${s}" isn't a number`);
    else if ((min !== undefined && d.lt(min)) || (max !== undefined && d.gt(max))) p.push(`${what} must be between ${min} and ${max}`);
  };
  for (const id of SCORE_IDS) {
    const s = c.scores[id];
    num(s.minCoveragePct, `${id} minimum coverage`, 0, 100);
    for (const r of s.metrics) {
      const where = `${id} / ${r.metric}`;
      num(r.weight, `${where} weight`, 0, 1000);
      if (r.method === "linear") {
        num(r.lo, `${where} low`);
        num(r.hi, `${where} high`);
        const lo = parseDec(r.lo);
        const hi = parseDec(r.hi);
        if (lo && hi && !hi.gt(lo)) p.push(`${where}: high must be above low`);
      }
      if (r.method === "bands") {
        if (r.bands.length === 0) p.push(`${where}: add at least one band`);
        r.bands.forEach((b, i) => {
          if (b.upTo !== "") num(b.upTo, `${where} band ${i + 1} limit`);
          num(b.score, `${where} band ${i + 1} score`, 0, 10);
        });
      }
      const a = assumedValue(r.missing);
      if (r.missing !== "exclude" && r.missing !== "require" && a === null) p.push(`${where}: unknown missing rule "${r.missing}"`);
      if (a !== null) num(a, `${where} assumed value`, 0, 10);
    }
  }
  for (const id of SCORE_IDS) num(c.overall.weights[id], `overall weight for ${id}`, 0, 1000);
  num(c.overall.minCoveragePct, "overall minimum coverage", 0, 100);
  num(c.cutTolerancePct, "dividend cut tolerance", 0, 100);
  num(c.jumpThresholdPct, "suspicious jump %", 1, 100);
  return p;
}

/** Reads scoring-config.json. Unknown or broken files are reported, never silently replaced. */
export function parseConfig(text: string): { config: ScoringConfig | null; problems: string[] } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { config: null, problems: ["scoring-config.json isn't valid JSON"] };
  }
  const c = raw as ScoringConfig;
  if (typeof c !== "object" || c === null || c.version !== 1 || !c.scores || !c.overall) return { config: null, problems: ["scoring-config.json isn't a version 1 scoring config"] };
  for (const id of SCORE_IDS) if (!c.scores[id] || !Array.isArray(c.scores[id].metrics)) return { config: null, problems: [`scoring-config.json is missing the ${id} score`] };
  const d = defaultConfig();
  const config: ScoringConfig = { ...d, ...c, overall: { ...d.overall, ...c.overall, weights: { ...d.overall.weights, ...c.overall.weights } } };
  const problems = validateConfig(config);
  return problems.length ? { config: null, problems } : { config, problems: [] };
}

export function serialiseConfig(c: ScoringConfig): string {
  return JSON.stringify(c, null, 2) + "\n";
}
