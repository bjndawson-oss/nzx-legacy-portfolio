import { describe, expect, it } from "vitest";
import type { MetricId, MetricValue, MetricsSnapshot } from "../metrics/metrics.ts";
import { defaultConfig, parseConfig, serialiseConfig, validateConfig, type MetricRule, type ScoringConfig } from "./config.ts";
import { rankScores, scoreUniverse, showScore } from "./score.ts";

function snap(ticker: string, values: Partial<Record<MetricId, string | null>>): MetricsSnapshot {
  const metrics = {} as Record<MetricId, MetricValue>;
  for (const [id, v] of Object.entries(values) as [MetricId, string | null][]) {
    metrics[id] = { id, value: v, unit: "ratio", inputs: [], missing: v === null ? { reason: "too_little_history", detail: "not enough price history" } : null, qualifier: "" };
  }
  return { ticker, asOf: "2026-11-27", price: null, dividendCoverageFrom: null, metrics, warnings: [], effects: [] };
}

const lin = (metric: MetricId, weight: string, direction: "higher" | "lower", lo: string, hi: string, missing = "exclude"): MetricRule => ({
  metric, weight, method: "linear", direction, lo, hi, bands: [], missing,
});

/** T-SCORE-1 setup: div_yield w=3 (n=6.0), price_vs_5y w=2 (n=8.0), div_growth w=1 missing. */
function tScoreConfig(minCoverage: string, growthMissing = "exclude"): ScoringConfig {
  const c = defaultConfig();
  c.scores.opportunity = {
    minCoveragePct: minCoverage,
    metrics: [lin("div_yield_ttm", "3", "higher", "0", "0.08"), lin("price_vs_5y_avg", "2", "lower", "0.70", "1.30"), lin("div_growth_5y", "1", "higher", "-0.05", "0.10", growthMissing)],
  };
  return c;
}
const tScoreSnap = () => snap("NZX:AAA", { div_yield_ttm: "0.048", price_vs_5y_avg: "0.82", div_growth_5y: null });

describe("combining metrics (04 §10.3)", () => {
  it("T-SCORE-1: missing metric excluded, weight spread over the rest", () => {
    const [r] = scoreUniverse([tScoreSnap()], tScoreConfig("60"));
    const s = r!.scores.opportunity;
    expect(s.status).toBe("ok");
    expect(s.value!.toFixed()).toBe("6.8");
    expect(s.coverage.mul(100).toFixed(1)).toBe("83.3");
    expect(s.parts.map((p) => p.contribution?.toFixed() ?? null)).toEqual(["3.6", "3.2", null]);
  });

  it("T-SCORE-2: coverage below the minimum → Insufficient data", () => {
    const [r] = scoreUniverse([tScoreSnap()], tScoreConfig("90"));
    expect(r!.scores.opportunity.status).toBe("insufficient");
    expect(r!.scores.opportunity.reason).toContain("coverage 83%");
  });

  it("T-SCORE-3: assume:0 counts in the score but not in coverage", () => {
    const [r] = scoreUniverse([tScoreSnap()], tScoreConfig("60", "assume:0"));
    const s = r!.scores.opportunity;
    expect(showScore(s.value)).toBe("5.7");
    expect(s.coverage.mul(100).toFixed(1)).toBe("83.3");
    expect(s.assumed).toBe(1);
  });

  it("T-SCORE-4: all metrics missing → Insufficient data, never 0", () => {
    const [r] = scoreUniverse([snap("NZX:AAA", { div_yield_ttm: null, price_vs_5y_avg: null, div_growth_5y: null })], tScoreConfig("0"));
    expect(r!.scores.opportunity.status).toBe("insufficient");
    expect(r!.scores.opportunity.value).toBeNull();
  });

  it("contributions add up to the score exactly", () => {
    const c = tScoreConfig("0");
    c.scores.opportunity.metrics[2] = lin("div_growth_5y", "1", "higher", "-0.05", "0.10");
    const [r] = scoreUniverse([snap("NZX:AAA", { div_yield_ttm: "0.0333", price_vs_5y_avg: "0.97", div_growth_5y: "0.0123" })], c);
    const s = r!.scores.opportunity;
    const sum = s.parts.reduce((a, p) => a.plus(p.contribution ?? 0), s.value!.minus(s.value!));
    expect(sum.eq(s.value!)).toBe(true);
  });

  it("weight 0 metrics are off: not in the score or the coverage", () => {
    const c = tScoreConfig("60");
    c.scores.opportunity.metrics[2] = lin("div_growth_5y", "0", "higher", "-0.05", "0.10");
    const [r] = scoreUniverse([tScoreSnap()], c);
    expect(r!.scores.opportunity.coverage.toFixed()).toBe("1");
    expect(r!.scores.opportunity.parts[2]!.status).toBe("off");
  });

  it("require: a missing required metric makes the score insufficient", () => {
    const [r] = scoreUniverse([tScoreSnap()], tScoreConfig("0", "require"));
    expect(r!.scores.opportunity.status).toBe("insufficient");
    expect(r!.scores.opportunity.reason).toContain("required");
  });

  it("linear values are clamped to 0–10", () => {
    const c = tScoreConfig("0");
    const [r] = scoreUniverse([snap("NZX:AAA", { div_yield_ttm: "0.2", price_vs_5y_avg: "1.5", div_growth_5y: null })], c);
    expect(r!.scores.opportunity.parts.map((p) => p.n?.toFixed() ?? null)).toEqual(["10", "0", null]);
  });
});

describe("normalisation", () => {
  const riskOnly = (): ScoringConfig => {
    const c = defaultConfig();
    c.scores.risk = { minCoveragePct: "0", metrics: [{ metric: "volatility_1y", weight: "1", method: "percentile", direction: "lower", lo: "", hi: "", bands: [], missing: "exclude" }] };
    return c;
  };

  it("percentile: lower is better, ties share the average rank", () => {
    const vols = ["0.1", "0.2", "0.2", "0.3", "0.4", "0.5"];
    const res = scoreUniverse(vols.map((v, i) => snap(`NZX:T${i}`, { volatility_1y: v })), riskOnly());
    expect(res.map((r) => r.scores.risk.value!.toFixed())).toEqual(["10", "7", "7", "4", "2", "0"]);
  });

  it("percentile: fewer than 5 companies → missing (too few to rank)", () => {
    const res = scoreUniverse(["0.1", "0.2", "0.3", "0.4"].map((v, i) => snap(`NZX:T${i}`, { volatility_1y: v })), riskOnly());
    expect(res[0]!.scores.risk.status).toBe("insufficient");
    expect(res[0]!.scores.risk.parts[0]!.missingText).toContain("at least 5");
  });

  it("bands: payout ratio example", () => {
    const c = defaultConfig();
    const payout = c.scores.longevity.metrics.find((m) => m.metric === "payout_ratio")!;
    c.scores.longevity = { minCoveragePct: "0", metrics: [{ ...payout, weight: "1" }] };
    const score = (v: string) => scoreUniverse([snap("NZX:A", { payout_ratio: v })], c)[0]!.scores.longevity.value!.toFixed();
    expect([score("0.3"), score("0.5"), score("0.85"), score("1.2")]).toEqual(["6", "10", "6", "2"]);
  });
});

describe("overall score and ranking", () => {
  it("overall: 2 of 3 equal weights is below the default 67% minimum", () => {
    const c = defaultConfig();
    c.scores.opportunity = { minCoveragePct: "0", metrics: [lin("pos_52w", "1", "lower", "0", "1")] };
    c.scores.risk = { minCoveragePct: "0", metrics: [lin("max_drawdown_5y", "1", "lower", "0.10", "0.60")] };
    c.scores.longevity = { minCoveragePct: "0", metrics: [lin("years_listed", "1", "higher", "2", "30")] };
    const [r] = scoreUniverse([snap("NZX:A", { pos_52w: "0.25", max_drawdown_5y: "0.35", years_listed: null })], c);
    expect(r!.overall.status).toBe("insufficient");
    c.overall.minCoveragePct = "60";
    const [r2] = scoreUniverse([snap("NZX:A", { pos_52w: "0.25", max_drawdown_5y: "0.35", years_listed: null })], c);
    expect(r2!.overall.value!.toFixed()).toBe("6.25"); // (7.5 + 5) / 2
  });

  it("ranking: high → low, ties A → Z, insufficient listed separately", () => {
    const c = defaultConfig();
    c.overall.minCoveragePct = "30";
    c.scores.opportunity = { minCoveragePct: "0", metrics: [lin("pos_52w", "1", "lower", "0", "1")] };
    const res = scoreUniverse(
      [snap("NZX:C", { pos_52w: "0.5" }), snap("NZX:B", { pos_52w: "0.5" }), snap("NZX:A", { pos_52w: "0.1" }), snap("NZX:D", { pos_52w: null })],
      c,
    );
    const { ranked, insufficient } = rankScores(res);
    expect(ranked.map((r) => r.ticker)).toEqual(["NZX:A", "NZX:B", "NZX:C"]);
    expect(insufficient.map((r) => r.ticker)).toEqual(["NZX:D"]);
  });
});

describe("scoring config file", () => {
  it("defaults are valid and round-trip", () => {
    const c = defaultConfig();
    expect(validateConfig(c)).toEqual([]);
    expect(parseConfig(serialiseConfig(c)).config).toEqual(c);
  });
  it("broken files are reported, not replaced", () => {
    expect(parseConfig("{not json").problems[0]).toContain("valid JSON");
    const c = defaultConfig();
    c.scores.risk.metrics[1]!.hi = "0.05";
    expect(parseConfig(serialiseConfig(c)).problems[0]).toContain("high must be above low");
  });
});
