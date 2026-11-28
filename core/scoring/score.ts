/**
 * Scores (docs/04 §10.2–10.6): normalise each metric to 0–10, combine with your weights,
 * and keep the full working so every number can be explained.
 *
 * Risk is "higher = better": 10 means the lowest risk by your criteria.
 * Unrounded values are used for ranking; rounding to 1 dp is for display only (R5).
 */
import { MISSING_TEXT, type MetricId, type MetricValue, type MetricsSnapshot } from "../metrics/metrics.ts";
import { Dec, parseDec } from "../money/decimal.ts";
import { assumedValue, SCORE_IDS, type MetricRule, type ScoreId, type ScoringConfig } from "./config.ts";

const TEN = new Dec(10);

export type PartStatus = "used" | "assumed" | "missing" | "off";

export interface Part {
  metric: MetricId;
  weight: Dec;
  status: PartStatus;
  raw: MetricValue | null;
  /** Normalised 0–10, null when missing/off */
  n: Dec | null;
  /** How n was worked out, e.g. "linear, lower is better, 0.70 → 10, 1.30 → 0" */
  method: string;
  /** Share of the weight actually used, 0–1 (null when not used) */
  effectiveWeight: Dec | null;
  /** effectiveWeight × n; contributions add up to the score exactly */
  contribution: Dec | null;
  /** Why it's missing and what the rule did */
  missingText: string;
  ruleText: string;
}

export interface ScoreResult {
  status: "ok" | "insufficient";
  value: Dec | null;
  /** 0–1 */
  coverage: Dec;
  reason: string;
  assumed: number;
  parts: Part[];
}

export interface TickerScores {
  ticker: string;
  scores: Record<ScoreId, ScoreResult>;
  overall: ScoreResult;
}

const clamp01 = (d: Dec) => Dec.max(0, Dec.min(1, d));

/** Percentile normalisation across the universe: ties share the average rank (04 §10.2). */
function percentileMap(values: { ticker: string; value: Dec }[], direction: "higher" | "lower"): Map<string, { n: Dec; rank: Dec; count: number }> {
  const out = new Map<string, { n: Dec; rank: Dec; count: number }>();
  const N = values.length;
  // ascending for higher-is-better (smallest gets rank 1 → 0), descending for lower-is-better
  const sorted = [...values].sort((a, b) => (direction === "higher" ? a.value.comparedTo(b.value) : b.value.comparedTo(a.value)));
  let i = 0;
  while (i < N) {
    let j = i;
    while (j + 1 < N && (sorted[j + 1] as { value: Dec }).value.eq((sorted[i] as { value: Dec }).value)) j++;
    const rank = new Dec(i + 1 + (j + 1)).div(2); // average of ranks i+1 … j+1
    for (let k = i; k <= j; k++) {
      const s = sorted[k] as { ticker: string };
      out.set(s.ticker, { n: TEN.mul(rank.minus(1)).div(N - 1), rank, count: N });
    }
    i = j + 1;
  }
  return out;
}

function linear(x: Dec, r: MetricRule): Dec {
  const lo = new Dec(r.lo);
  const hi = new Dec(r.hi);
  const f = r.direction === "higher" ? x.minus(lo).div(hi.minus(lo)) : hi.minus(x).div(hi.minus(lo));
  return TEN.mul(clamp01(f));
}

function bands(x: Dec, r: MetricRule): Dec {
  for (const b of r.bands) if (b.upTo === "" || x.lte(b.upTo)) return new Dec(b.score);
  return new Dec(0);
}

function methodText(r: MetricRule): string {
  const dir = r.direction === "higher" ? "higher is better" : "lower is better";
  if (r.method === "linear") return r.direction === "higher" ? `linear, ${dir}: ${r.lo} → 0, ${r.hi} → 10` : `linear, ${dir}: ${r.lo} → 10, ${r.hi} → 0`;
  if (r.method === "percentile") return `rank among companies, ${dir}`;
  return `bands: ${r.bands.map((b) => (b.upTo === "" ? `else → ${b.score}` : `≤ ${b.upTo} → ${b.score}`)).join(", ")}`;
}

function combine(parts: Part[], minCoveragePct: string, labelFor: (p: Part) => string): ScoreResult {
  const on = parts.filter((p) => p.status !== "off");
  const total = on.reduce((s, p) => s.plus(p.weight), new Dec(0));
  const used = on.filter((p) => p.status === "used");
  const ua = on.filter((p) => p.status === "used" || p.status === "assumed");
  const coverage = total.isZero() ? new Dec(0) : used.reduce((s, p) => s.plus(p.weight), new Dec(0)).div(total);
  const assumed = on.filter((p) => p.status === "assumed").length;
  const insufficient = (reason: string): ScoreResult => ({ status: "insufficient", value: null, coverage, reason, assumed, parts });

  if (total.isZero()) return insufficient("no measures switched on (all weights are 0)");
  const required = on.find((p) => p.status === "missing" && p.ruleText.startsWith("required"));
  if (required) return insufficient(`${labelFor(required)} is required but missing`);
  if (ua.length === 0) return insufficient("no data for any measure");
  const min = new Dec(minCoveragePct).div(100);
  if (coverage.lt(min)) return insufficient(`coverage ${coverage.mul(100).toFixed(0, Dec.ROUND_HALF_UP)}% is below your minimum of ${minCoveragePct}%`);

  const wUA = ua.reduce((s, p) => s.plus(p.weight), new Dec(0));
  let value = new Dec(0);
  for (const p of ua) {
    p.effectiveWeight = p.weight.div(wUA);
    p.contribution = p.effectiveWeight.mul(p.n as Dec);
    value = value.plus(p.contribution);
  }
  return { status: "ok", value, coverage, reason: "", assumed, parts };
}

function ruleFor(r: MetricRule): { status: PartStatus; n: Dec | null; ruleText: string } {
  const a = assumedValue(r.missing);
  if (a !== null) return { status: "assumed", n: new Dec(a), ruleText: `assumed ${a} (doesn't count towards coverage)` };
  if (r.missing === "require") return { status: "missing", n: null, ruleText: "required: the whole score is Insufficient data" };
  return { status: "missing", n: null, ruleText: "left out; its weight is shared by the others" };
}

/** Scores every snapshot in the universe (percentiles are relative to this set). */
export function scoreUniverse(snapshots: readonly MetricsSnapshot[], config: ScoringConfig): TickerScores[] {
  // percentile tables per score+metric
  const pct = new Map<string, Map<string, { n: Dec; rank: Dec; count: number }>>();
  for (const sid of SCORE_IDS) {
    for (const r of config.scores[sid].metrics) {
      if (r.method !== "percentile") continue;
      const vals = snapshots.flatMap((s) => {
        const v = s.metrics[r.metric]?.value;
        return v == null ? [] : [{ ticker: s.ticker, value: new Dec(v) }];
      });
      pct.set(`${sid}/${r.metric}`, vals.length >= 5 ? percentileMap(vals, r.direction) : new Map());
      if (vals.length < 5) pct.set(`${sid}/${r.metric}#few`, new Map([["count", { n: new Dec(0), rank: new Dec(0), count: vals.length }]]));
    }
  }

  return snapshots.map((snap) => {
    const scores = {} as Record<ScoreId, ScoreResult>;
    for (const sid of SCORE_IDS) {
      const parts: Part[] = config.scores[sid].metrics.map((r): Part => {
        const weight = parseDec(r.weight) ?? new Dec(0);
        const raw = snap.metrics[r.metric] ?? null;
        const base = { metric: r.metric, weight, raw, method: methodText(r), effectiveWeight: null, contribution: null, missingText: "", ruleText: "" };
        if (weight.isZero()) return { ...base, status: "off", n: null };
        let missingText = raw?.missing ? raw.missing.detail : raw ? "" : MISSING_TEXT.manual_not_entered;
        let n: Dec | null = null;
        if (!missingText && raw?.value != null) {
          const x = new Dec(raw.value);
          if (r.method === "linear") n = linear(x, r);
          else if (r.method === "bands") n = bands(x, r);
          else {
            const hit = pct.get(`${sid}/${r.metric}`)?.get(snap.ticker);
            if (hit) {
              n = hit.n;
              base.method = `${base.method}: rank ${hit.rank.toFixed()} of ${hit.count}`;
            } else {
              const few = pct.get(`${sid}/${r.metric}#few`)?.get("count")?.count ?? 0;
              missingText = `only ${few} compan${few === 1 ? "y has" : "ies have"} this measure; ranking needs at least 5`;
            }
          }
        }
        if (n !== null) return { ...base, status: "used", n };
        const rule = ruleFor(r);
        return { ...base, ...rule, missingText };
      });
      scores[sid] = combine(parts, config.scores[sid].minCoveragePct, (p) => p.metric);
    }

    const overallParts: Part[] = SCORE_IDS.map((sid): Part => {
      const weight = parseDec(config.overall.weights[sid]) ?? new Dec(0);
      const s = scores[sid];
      const base = { metric: sid as unknown as MetricId, weight, raw: null, method: "score 0–10", effectiveWeight: null, contribution: null };
      if (weight.isZero()) return { ...base, status: "off", n: null, missingText: "", ruleText: "" };
      if (s.status === "ok") return { ...base, status: "used", n: s.value, missingText: "", ruleText: "" };
      return { ...base, status: "missing", n: null, missingText: `Insufficient data (${s.reason})`, ruleText: "left out; its weight is shared by the others" };
    });
    const overall = combine(overallParts, config.overall.minCoveragePct, (p) => String(p.metric));
    return { ticker: snap.ticker, scores, overall };
  });
}

/** Ranking order (04 §10.6): unrounded overall score high → low, ties A → Z; insufficient listed separately. */
export function rankScores(results: readonly TickerScores[]): { ranked: TickerScores[]; insufficient: TickerScores[] } {
  const ranked = results
    .filter((r) => r.overall.status === "ok")
    .sort((a, b) => (b.overall.value as Dec).comparedTo(a.overall.value as Dec) || (a.ticker < b.ticker ? -1 : 1));
  const insufficient = results.filter((r) => r.overall.status !== "ok").sort((a, b) => (a.ticker < b.ticker ? -1 : 1));
  return { ranked, insufficient };
}

/** Display rounding for scores: 1 dp half-up. */
export const showScore = (d: Dec | null) => (d === null ? "—" : d.toFixed(1, Dec.ROUND_HALF_UP));
