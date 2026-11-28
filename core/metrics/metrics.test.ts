// All values below are invented for testing.
import { describe, expect, it } from "vitest";
import { addDays, isWeekend, type IsoDate } from "../dates.ts";
import { adjustPrices, type CorporateAction } from "../market/corporate-actions.ts";
import type { DecisionRecord, StoredDividend, StoredPrice } from "../market/store.ts";
import { computeMetrics, type MetricsInput } from "./metrics.ts";

/** Weekday prices from `start`, one per entry of `closes`. */
function series(start: IsoDate, closes: (string | number)[], volume: string | null = "1000"): StoredPrice[] {
  const out: StoredPrice[] = [];
  let d = start;
  for (const c of closes) {
    while (isWeekend(d)) d = addDays(d, 1);
    const close = typeof c === "number" ? c.toFixed(2) : c;
    out.push({ date: d, open: close, high: close, low: close, close, volume, currency: "NZD", source: "test", fetchedAt: "", flag: "" });
    d = addDays(d, 1);
  }
  return out;
}
const flat = (start: IsoDate, n: number, price = 5) => series(start, Array.from({ length: n }, () => price));
const div = (exDate: IsoDate, amount: string, kind: StoredDividend["kind"] = "ordinary"): StoredDividend => ({
  exDate, payDate: "", amountPerShare: amount, currency: "NZD", kind, imputationCreditPerShare: "", source: "test", confirmedBy: "", fetchedAt: "", note: "",
});
const action = (a: Partial<CorporateAction> & Pick<CorporateAction, "type" | "effectiveDate">): CorporateAction => ({
  ticker: "NZX:AAA", ratioFrom: "", ratioTo: "", amount: "", issuePrice: "", confirmedBy: "", note: "", recordedAt: "", ...a,
});

function run(over: Partial<MetricsInput>) {
  const prices = over.prices ?? [];
  return computeMetrics({
    ticker: "NZX:AAA", asOf: prices.at(-1)?.date ?? "2026-11-27", prices, dividends: [], actions: [], decisions: new Map(),
    listedDate: "", cutTolerancePct: "5", jumpThresholdPct: "15", ...over,
  });
}

describe("corporate-action adjustment (04 §6)", () => {
  it("T-CA-1: 2-for-1 split → 5.00, 5.10, 5.15", () => {
    const prices = [{ date: "2026-01-05", close: "10.00" }, { date: "2026-01-06", close: "10.20" }, { date: "2026-01-07", close: "5.15" }];
    const r = adjustPrices(prices, [action({ type: "split", effectiveDate: "2026-01-07", ratioFrom: "1", ratioTo: "2" })]);
    expect(r.points.map((p) => p.adjusted.toFixed(2))).toEqual(["5.00", "5.10", "5.15"]);
  });

  it("capital return: earlier prices × (P − c) / P using the close before", () => {
    const prices = [{ date: "2026-03-30", close: "8.00" }, { date: "2026-03-31", close: "8.20" }, { date: "2026-04-01", close: "6.36" }];
    const r = adjustPrices(prices, [action({ type: "capital_return", effectiveDate: "2026-04-01", amount: "2.00" })]);
    expect(r.points.map((p) => p.adjusted.toFixed(4))).toEqual(["6.0488", "6.2000", "6.3600"]);
  });

  it("rights issue without an issue price isn't adjusted and is reported", () => {
    const r = adjustPrices([{ date: "2026-01-05", close: "2.00" }], [action({ type: "rights", effectiveDate: "2026-01-06", ratioFrom: "5", ratioTo: "1" })]);
    expect(r.unadjusted).toHaveLength(1);
    expect(r.points[0]!.adjusted.toFixed()).toBe("2");
  });
});

describe("price metrics (04 §10.1)", () => {
  it("everything missing with no prices", () => {
    const s = run({ prices: [] });
    expect(s.price).toBeNull();
    expect(s.metrics.volatility_1y.missing?.reason).toBe("no_prices");
  });

  it("23 days (a one-month download) → history-based metrics are missing with reasons", () => {
    const s = run({ prices: flat("2026-10-28", 23) });
    expect(s.metrics.volatility_1y.missing?.detail).toBe("22 daily returns available; need 200");
    expect(s.metrics.pos_52w.missing?.reason).toBe("too_little_history");
    expect(s.metrics.max_drawdown_5y.missing?.reason).toBe("too_little_history");
    expect(s.metrics.liquidity_90d.value).toBe("5000.00");
    expect(s.metrics.years_listed.qualifier).toBe("at least");
  });

  it("pos_52w: position between the 52-week low and high", () => {
    const closes = [...Array.from({ length: 100 }, () => 4), ...Array.from({ length: 100 }, () => 8), ...Array.from({ length: 60 }, () => 5)];
    const s = run({ prices: series("2025-12-01", closes) });
    expect(s.metrics.pos_52w.value).toBe("0.250000");
  });

  it("volatility of a flat price is 0; needs 200 returns", () => {
    expect(run({ prices: flat("2025-11-03", 270) }).metrics.volatility_1y.value).toBe("0.000000");
    expect(run({ prices: flat("2026-03-02", 195) }).metrics.volatility_1y.missing?.reason).toBe("too_little_history");
  });

  it("volatility: alternating ±1% moves", () => {
    const closes: string[] = [];
    let p = 100;
    for (let i = 0; i < 253; i++) {
      closes.push(p.toFixed(6));
      p = i % 2 === 0 ? p * 1.01 : p / 1.01;
    }
    const v = Number(run({ prices: series("2025-11-03", closes) }).metrics.volatility_1y.value);
    // daily log returns ±0.00995 → sd ≈ 0.00997, × √252 ≈ 0.158
    expect(v).toBeCloseTo(0.158, 2);
  });

  it("max drawdown: 10 → 6 is a 40% fall; recovery date shown", () => {
    const closes = [...Array.from({ length: 300 }, () => 10), ...Array.from({ length: 300 }, () => 6), ...Array.from({ length: 300 }, () => 10)];
    const s = run({ prices: series("2023-04-03", closes) });
    expect(s.metrics.max_drawdown_5y.value).toBe("0.400000");
    expect(s.metrics.max_drawdown_5y.inputs.find(([k]) => k === "Recovered to the peak")?.[1]).toMatch(/days after the peak/);
  });

  it("liquidity is missing when volume is absent on > 20% of days", () => {
    expect(run({ prices: series("2026-07-01", Array.from({ length: 90 }, () => 5), null) }).metrics.liquidity_90d.missing?.reason).toBe("volume_missing");
  });

  it("years listed uses the listed date when known", () => {
    const s = run({ prices: flat("2026-10-28", 23), listedDate: "2006-11-27", asOf: "2026-11-27" });
    expect(Number(s.metrics.years_listed.value)).toBeCloseTo(20, 1);
    expect(s.metrics.years_listed.qualifier).toBe("");
  });

  it("an unadjustable corporate action makes metrics crossing it missing", () => {
    const prices = flat("2025-06-02", 380);
    const s = run({ prices, actions: [action({ type: "rights", effectiveDate: "2026-06-01", ratioFrom: "5", ratioTo: "1" })] });
    expect(s.metrics.volatility_1y.missing?.reason).toBe("unadjusted_corporate_action");
    expect(s.metrics.liquidity_90d.missing).toBeNull();
  });
});

describe("dividend metrics", () => {
  const prices = flat("2019-01-01", 2050, 4.4);
  const asOf = prices.at(-1)!.date;

  it("no dividends loaded → missing, never zero", () => {
    const s = run({ prices, asOf });
    expect(s.metrics.div_yield_ttm.missing?.reason).toBe("no_dividend_data");
    expect(s.metrics.div_streak.missing?.reason).toBe("no_dividend_data");
  });

  it("yield: ordinary dividends in the last 12 months ÷ price; specials left out", () => {
    const d = [div("2023-03-01", "0.10"), div(addDays(asOf, -200), "0.10"), div(addDays(asOf, -30), "0.12"), div(addDays(asOf, -20), "0.50", "special")];
    expect(run({ prices, asOf, dividends: d }).metrics.div_yield_ttm.value).toBe("0.050000");
  });

  it("yield: dividend history shorter than a year → missing", () => {
    expect(run({ prices, asOf, dividends: [div(addDays(asOf, -100), "0.1")] }).metrics.div_yield_ttm.missing?.reason).toBe("dividend_coverage_short");
  });

  it("growth, streak and cuts over complete calendar years", () => {
    // coverage from 2018-01-01: complete years 2018–2025 (asOf is in 2026)
    const per: Record<number, string> = { 2018: "0.10", 2019: "0.10", 2020: "0.10", 2021: "0.08", 2022: "0.12", 2023: "0.15", 2024: "0.18", 2025: "0.20" };
    const dividends = Object.entries(per).flatMap(([y, a]) => [div(`${y}-03-01`, a)]);
    dividends.unshift(div("2018-01-01", "0", "special"));
    const s = run({ prices, asOf: "2026-11-27", dividends });
    expect(s.metrics.div_growth_5y.value).toBe("0.148698"); // (0.20 / 0.10)^(1/5) − 1
    expect(s.metrics.div_streak.value).toBe("8");
    expect(s.metrics.div_streak.qualifier).toBe("at least");
    expect(s.metrics.div_cuts_10y.value).toBe("1"); // 2021
  });

  it("dividend growth needs 6 complete years", () => {
    const s = run({ prices, asOf: "2026-11-27", dividends: [div("2022-03-01", "0.1"), div("2023-03-01", "0.1")] });
    expect(s.metrics.div_growth_5y.missing?.detail).toBe("3 complete year(s) stored; need 6");
  });
});

describe("dividends in another currency (e.g. AUD dividends, NZD price)", () => {
  const prices = flat("2019-01-01", 2050, 4.4);
  const aud = (exDate: IsoDate, amount: string) => ({ ...div(exDate, amount), currency: "AUD" });
  const asOf = prices.at(-1)!.date;

  it("yield and total return need exchange rates → missing with a clear reason", () => {
    const s = run({ prices, asOf, dividends: [aud("2020-03-01", "0.1"), aud("2026-03-01", "0.1")] });
    expect(s.metrics.div_yield_ttm.missing?.reason).toBe("currency_mismatch");
    expect(s.metrics.div_yield_ttm.missing?.detail).toContain("AUD but the price is in NZD");
  });

  it("with exchange rates, foreign dividends are converted at the ex-date rate", () => {
    const exA = addDays(asOf, -200);
    const exB = addDays(asOf, -30);
    const fx = new Map([["AUD", [
      { date: addDays(exA, -2), rate: "1.10", source: "t", fetchedAt: "" },
      { date: addDays(exB, -1), rate: "1.20", source: "t", fetchedAt: "" },
    ]]]);
    const s = run({ prices, asOf, fx, dividends: [aud("2020-03-01", "0.1"), aud(exA, "0.10"), aud(exB, "0.0916666666666666666666666666666667")] });
    // 0.10 × 1.10 + 0.0916… × 1.20 = 0.11 + 0.11 = 0.22 → ÷ 4.40 = 0.05
    expect(s.metrics.div_yield_ttm.value).toBe("0.050000");
    expect(s.metrics.div_yield_ttm.inputs[0]![1]).toContain("× 1.10");
  });

  it("a missing rate near the ex-date is reported", () => {
    const fx = new Map([["AUD", [{ date: "2020-01-01", rate: "1.1", source: "t", fetchedAt: "" }]]]);
    const s = run({ prices, asOf, fx, dividends: [aud("2020-03-01", "0.1"), aud(addDays(asOf, -30), "0.1")] });
    expect(s.metrics.div_yield_ttm.missing?.detail).toMatch(/no AUD→NZD exchange rate stored near/);
  });

  it("growth and cuts compare years in one currency; a switch further back is ignored", () => {
    const dividends = [div("2016-03-01", "0.8"), div("2017-03-01", "0.8")];
    for (let y = 2018; y <= 2025; y++) dividends.push(aud(`${y}-03-01`, y === 2021 ? "0.3" : "0.5"));
    const s = run({ prices, asOf, dividends });
    expect(s.metrics.div_growth_5y.value).toBe("0.000000");
    expect(s.metrics.div_cuts_10y.value).toBe("1");
    expect(s.metrics.div_cuts_10y.inputs[0]![1]).toBe("2019–2025 (7 years)");
    expect(s.metrics.div_streak.value).toBe("9");
  });

  it("growth across a currency switch is missing", () => {
    const dividends = [div("2019-03-01", "0.8"), div("2020-03-01", "0.8")];
    for (let y = 2021; y <= 2025; y++) dividends.push(aud(`${y}-03-01`, "0.5"));
    expect(run({ prices, asOf, dividends }).metrics.div_growth_5y.missing?.reason).toBe("currency_mismatch");
  });
});

describe("warnings for unexplained big moves", () => {
  const prices = series("2026-03-02", [...Array.from({ length: 20 }, () => "8.20"), ...Array.from({ length: 10 }, () => "6.36")]);
  const jumpDate = prices[20]!.date;
  const decision = (reason: DecisionRecord["reason"]): Map<IsoDate, DecisionRecord> =>
    new Map([[jumpDate, { ticker: "NZX:AAA", date: jumpDate, decision: "keep", reason, note: "", decidedAt: "" }]]);

  it("unreviewed move → warning", () => {
    expect(run({ prices }).warnings[0]).toContain("isn't explained yet");
  });
  it("kept as a real move → no warning", () => {
    expect(run({ prices, decisions: decision("real_move") }).warnings).toEqual([]);
  });
  it("marked as capital return but not recorded → asks you to record it", () => {
    expect(run({ prices, decisions: decision("capital_return") }).warnings[0]).toContain("record it under Corporate actions");
  });
  it("recorded capital return → no warning and the series is adjusted", () => {
    const s = run({ prices, decisions: decision("capital_return"), actions: [action({ type: "capital_return", effectiveDate: jumpDate, amount: "1.84" })] });
    expect(s.warnings).toEqual([]);
    expect(s.metrics.price_return_1y.missing?.reason).toBe("too_little_history");
  });
});
