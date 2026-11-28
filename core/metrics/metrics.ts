/**
 * Metric definitions from docs/04 §10.1, calculated from the prices and dividends in your vault.
 *
 * Every metric returns either a value with the inputs used (so the working can show them), or
 * "missing" with a reason. Missing is never treated as zero.
 *
 * Statistics (volatility, drawdown, CAGR) use JavaScript numbers (04 §1.2) and are converted to a
 * 6 dp decimal string, half-up, straight away. Prices and dividends stay decimal.
 *
 * Dividend coverage (D-25): the earliest ex-date stored for the ticker. Before that date "no dividend"
 * is missing, not zero, because the pasted table may not go back further.
 * DPS (dividends per share for a year) = ordinary + PIE distributions. Specials and capital returns are
 * left out of yield, growth, streak and cuts (one-offs), but included in total return.
 */
import { addDays, addYears, daysBetween, weekdaysBetween, type IsoDate } from "../dates.ts";
import { adjustDividend, adjustPrices, type ActionEffect, type CorporateAction } from "../market/corporate-actions.ts";
import { rateOn, type FxRow } from "../market/fx.ts";
import type { DecisionRecord, StoredDividend, StoredPrice } from "../market/store.ts";
import { Dec, roundTo } from "../money/decimal.ts";

export type MetricId =
  | "div_yield_ttm"
  | "price_vs_5y_avg"
  | "pos_52w"
  | "div_growth_5y"
  | "volatility_1y"
  | "max_drawdown_5y"
  | "liquidity_90d"
  | "years_listed"
  | "div_streak"
  | "div_cuts_10y"
  | "total_return_10y"
  | "total_return_5y"
  // display-only price measures (not in the starting score set)
  | "price_return_1y"
  | "price_cagr_3y"
  | "price_cagr_5y"
  | "vs_200d_avg"
  // manual metrics (you enter these later; never calculated here)
  | "debt_to_equity"
  | "interest_cover"
  | "payout_ratio"
  | "profitable_years_10"
  | "news_flag";

export type MissingReason =
  | "no_prices"
  | "too_little_history"
  | "no_recent_price"
  | "no_dividend_data"
  | "dividend_coverage_short"
  | "flat_prices"
  | "zero_base"
  | "volume_missing"
  | "unadjusted_corporate_action"
  | "currency_mismatch"
  | "manual_not_entered";

export const MISSING_TEXT: Record<MissingReason, string> = {
  no_prices: "no prices stored",
  too_little_history: "not enough price history",
  no_recent_price: "no price within 5 trading days of the snapshot date",
  no_dividend_data: "no dividend history loaded",
  dividend_coverage_short: "dividend history doesn't go back far enough",
  flat_prices: "price didn't move in the period",
  zero_base: "starting value is zero",
  volume_missing: "trading volume missing on too many days",
  unadjusted_corporate_action: "a corporate action in the period couldn't be adjusted for",
  currency_mismatch: "dividends and price are in different currencies (exchange rates aren't loaded yet)",
  manual_not_entered: "manual figure not entered yet",
};

export type Unit = "ratio" | "fraction" | "years" | "count" | "nzd";

export interface MetricValue {
  id: MetricId;
  /** Decimal string, or null when missing */
  value: string | null;
  unit: Unit;
  /** Inputs used, as label/value pairs, for the working panel */
  inputs: [string, string][];
  missing: { reason: MissingReason; detail: string } | null;
  /** e.g. "at least" when based on the first price date */
  qualifier: string;
}

export interface MetricsSnapshot {
  ticker: string;
  asOf: IsoDate;
  /** Latest close on or before asOf */
  price: { date: IsoDate; close: string; source: string } | null;
  dividendCoverageFrom: IsoDate | null;
  metrics: Record<MetricId, MetricValue>;
  /** Things you should look at: unexplained big moves, actions not recorded, … */
  warnings: string[];
  effects: ActionEffect[];
}

export interface MetricsInput {
  ticker: string;
  asOf: IsoDate;
  prices: readonly StoredPrice[];
  dividends: readonly StoredDividend[];
  actions: readonly CorporateAction[];
  /** Latest decision per date for this ticker */
  decisions: ReadonlyMap<IsoDate, DecisionRecord>;
  listedDate: IsoDate | "";
  cutTolerancePct: string;
  jumpThresholdPct: string;
  /** Exchange rates by dividend currency, each converting that currency into the price currency (sorted by date) */
  fx?: ReadonlyMap<string, readonly FxRow[]>;
}

const MANUAL: MetricId[] = ["debt_to_equity", "interest_cover", "payout_ratio", "profitable_years_10", "news_flag"];

const stat = (x: number): string => roundTo(new Dec(x), 6);

function ok(id: MetricId, value: string, unit: Unit, inputs: [string, string][], qualifier = ""): MetricValue {
  return { id, value, unit, inputs, missing: null, qualifier };
}
function miss(id: MetricId, unit: Unit, reason: MissingReason, detail = "", inputs: [string, string][] = []): MetricValue {
  return { id, value: null, unit, inputs, missing: { reason, detail: detail || MISSING_TEXT[reason] }, qualifier: "" };
}
const pct = (d: Dec | number, dp = 1) => `${(typeof d === "number" ? new Dec(d) : d).mul(100).toFixed(dp, Dec.ROUND_HALF_UP)}%`;

interface Pt {
  date: IsoDate;
  close: string;
  adj: Dec;
  volume: string | null;
}

export function computeMetrics(input: MetricsInput): MetricsSnapshot {
  const D = input.asOf;
  const adjusted = adjustPrices(input.prices.map((p) => ({ date: p.date, close: p.close })), input.actions);
  const volumeByDate = new Map(input.prices.map((p) => [p.date, p.volume]));
  const series: Pt[] = adjusted.points.filter((p) => p.date <= D).map((p) => ({ date: p.date, close: p.close, adj: p.adjusted, volume: volumeByDate.get(p.date) ?? null }));
  const last = series.at(-1);
  const lastRaw = last ? input.prices.find((p) => p.date === last.date) : undefined;

  const divs = input.dividends.filter((d) => d.exDate <= D);
  const coverageFrom = input.dividends.length ? input.dividends.map((d) => d.exDate).sort()[0] ?? null : null;
  const adjDiv = (d: StoredDividend) => adjustDividend(d.exDate, new Dec(d.amountPerShare), input.actions);
  const isRegular = (d: StoredDividend) => d.kind === "ordinary" || d.kind === "pie_distribution";
  const priceCurrency = lastRaw?.currency ?? "";
  /**
   * A dividend in the price's currency (today's share basis). Dividends in another currency are converted
   * at the rate on their ex-date (04 §7); without a rate the result says why.
   */
  const inPriceCurrency = (d: StoredDividend): { amount: Dec; via: string } | { problem: string } => {
    const amount = adjDiv(d);
    if (!d.currency || !priceCurrency || d.currency === priceCurrency) return { amount, via: "" };
    const rows = input.fx?.get(d.currency);
    if (!rows || rows.length === 0) return { problem: `dividends are in ${d.currency} but the price is in ${priceCurrency}; load ${d.currency}→${priceCurrency} exchange rates under Import data → Exchange rates` };
    const r = rateOn(rows, d.exDate);
    if (!r) return { problem: `no ${d.currency}→${priceCurrency} exchange rate stored near ${d.exDate}; update exchange rates under Import data` };
    return { amount: amount.mul(r.rate), via: `${d.currency} ${amount.toFixed()} × ${r.rate} (${r.date})` };
  };

  /** Unadjustable actions inside [from, to] make a metric missing. */
  const crossesUnadjusted = (from: IsoDate, to: IsoDate): MetricValue["missing"] => {
    const hit = adjusted.unadjusted.find((e) => e.action.effectiveDate > from && e.action.effectiveDate <= to);
    return hit ? { reason: "unadjusted_corporate_action", detail: `${hit.action.type.replace("_", " ")} on ${hit.action.effectiveDate}: ${hit.explanation}` } : null;
  };
  const guard = (id: MetricId, unit: Unit, from: IsoDate | undefined, fn: () => MetricValue): MetricValue => {
    if (!last) return miss(id, unit, "no_prices");
    const m = from ? crossesUnadjusted(from, last.date) : null;
    return m ? { ...miss(id, unit, m.reason, m.detail) } : fn();
  };
  const window = (fromExclusive: IsoDate) => series.filter((p) => p.date > fromExclusive);

  const m = {} as Record<MetricId, MetricValue>;

  // ---- dividend yield (trailing 12 months)
  m.div_yield_ttm = guard("div_yield_ttm", "fraction", addDays(D, -365), () => {
    const l = last as Pt;
    if (weekdaysBetween(l.date, D) > 5) return miss("div_yield_ttm", "fraction", "no_recent_price", `latest price is ${l.date}`);
    if (!coverageFrom) return miss("div_yield_ttm", "fraction", "no_dividend_data");
    if (coverageFrom > addDays(D, -365)) return miss("div_yield_ttm", "fraction", "dividend_coverage_short", `dividends stored from ${coverageFrom}; need a full year`);
    const inYear = divs.filter((d) => isRegular(d) && d.exDate > addDays(D, -365));
    let sum = new Dec(0);
    const lines: string[] = [];
    for (const d of inYear) {
      const c = inPriceCurrency(d);
      if ("problem" in c) return miss("div_yield_ttm", "fraction", "currency_mismatch", c.problem);
      sum = sum.plus(c.amount);
      lines.push(c.via ? `${d.exDate} ${c.via} = ${c.amount.toFixed(4, Dec.ROUND_HALF_UP)}` : `${d.exDate} ${d.amountPerShare}`);
    }
    return ok("div_yield_ttm", roundTo(sum.div(l.adj), 6), "fraction", [
      [`Dividends per share, last 12 months${priceCurrency ? ` (${priceCurrency})` : ""}`, `${sum.toFixed(4, Dec.ROUND_HALF_UP)} (${inYear.length} payment${inYear.length === 1 ? "" : "s"}${lines.length ? `: ${lines.join("; ")}` : ""})`],
      ["Price", `${l.close} on ${l.date}`],
    ]);
  });

  // ---- price vs own 5-year average of month-end closes (completed months only)
  m.price_vs_5y_avg = guard("price_vs_5y_avg", "ratio", addYears(D, -5), () => {
    const l = last as Pt;
    const currentMonth = D.slice(0, 7);
    const monthEnds = new Map<string, Pt>();
    for (const p of series) if (p.date.slice(0, 7) < currentMonth) monthEnds.set(p.date.slice(0, 7), p);
    const used = [...monthEnds.values()].slice(-60);
    if (used.length < 48) return miss("price_vs_5y_avg", "ratio", "too_little_history", `${used.length} month-ends stored; need 48`);
    const mean = used.reduce((s, p) => s.plus(p.adj), new Dec(0)).div(used.length);
    return ok("price_vs_5y_avg", roundTo(l.adj.div(mean), 6), "ratio", [
      ["Price", `${l.close} on ${l.date}`],
      ["Average month-end close", `${mean.toFixed(4, Dec.ROUND_HALF_UP)} over ${used.length} months (${used[0]?.date.slice(0, 7)} to ${used.at(-1)?.date.slice(0, 7)})`],
    ]);
  });

  // ---- position in 52-week range
  m.pos_52w = guard("pos_52w", "fraction", addDays(D, -365), () => {
    const l = last as Pt;
    const yr = window(addDays(D, -365));
    if (yr.length < 200) return miss("pos_52w", "fraction", "too_little_history", `${yr.length} price days in the last year; need 200`);
    const lo = yr.reduce((a, p) => (p.adj.lt(a.adj) ? p : a));
    const hi = yr.reduce((a, p) => (p.adj.gt(a.adj) ? p : a));
    if (hi.adj.eq(lo.adj)) return miss("pos_52w", "fraction", "flat_prices");
    return ok("pos_52w", roundTo(l.adj.minus(lo.adj).div(hi.adj.minus(lo.adj)), 6), "fraction", [
      ["Price", `${l.close} on ${l.date}`],
      ["52-week low", `${lo.adj.toFixed(4, Dec.ROUND_HALF_UP)} on ${lo.date}`],
      ["52-week high", `${hi.adj.toFixed(4, Dec.ROUND_HALF_UP)} on ${hi.date}`],
    ]);
  });

  // ---- volatility (annualised, last 252 daily returns)
  m.volatility_1y = guard("volatility_1y", "fraction", addDays(D, -400), () => {
    const recent = window(addDays(D, -400)).slice(-253);
    const rets: number[] = [];
    for (let i = 1; i < recent.length; i++) rets.push(Math.log((recent[i] as Pt).adj.div((recent[i - 1] as Pt).adj).toNumber()));
    if (rets.length < 200) return miss("volatility_1y", "fraction", "too_little_history", `${rets.length} daily returns available; need 200`);
    const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
    const sd = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1));
    return ok("volatility_1y", stat(sd * Math.sqrt(252)), "fraction", [
      ["Daily returns used", `${rets.length} (${recent[0]?.date} to ${recent.at(-1)?.date})`],
      ["Daily standard deviation", pct(sd, 3)],
      ["Annualised", "× √252"],
    ]);
  });

  // ---- maximum drawdown over 5 years, with recovery
  m.max_drawdown_5y = guard("max_drawdown_5y", "fraction", addYears(D, -5), () => {
    const w = series.filter((p) => p.date >= addYears(D, -5));
    const first = w[0];
    if (!first) return miss("max_drawdown_5y", "fraction", "no_recent_price", "no prices in the last 5 years");
    if (first.date > addDays(addYears(D, -3), 7)) return miss("max_drawdown_5y", "fraction", "too_little_history", `prices from ${first.date}; need 3 years`);
    let peak = first;
    let worst = { dd: 0, peak: first, trough: first };
    for (const p of w) {
      if (p.adj.gt(peak.adj)) peak = p;
      const dd = 1 - p.adj.div(peak.adj).toNumber();
      if (dd > worst.dd) worst = { dd, peak, trough: p };
    }
    const recovered = w.find((p) => p.date > worst.trough.date && p.adj.gte(worst.peak.adj));
    const inputs: [string, string][] = [
      ["Period", `${first.date} to ${(last as Pt).date}${first.date > addDays(addYears(D, -5), 7) ? " (less than 5 years stored)" : ""}`],
      ["Peak", `${worst.peak.adj.toFixed(4, Dec.ROUND_HALF_UP)} on ${worst.peak.date}`],
      ["Lowest point after it", `${worst.trough.adj.toFixed(4, Dec.ROUND_HALF_UP)} on ${worst.trough.date}`],
      ["Recovered to the peak", recovered ? `${recovered.date} (${daysBetween(worst.peak.date, recovered.date)} days after the peak)` : "not yet"],
    ];
    return ok("max_drawdown_5y", stat(worst.dd), "fraction", inputs);
  });

  // ---- liquidity: median daily trading value over the last 90 trading days
  m.liquidity_90d = guard("liquidity_90d", "nzd", undefined, () => {
    const w = series.slice(-90);
    if (w.length < 20) return miss("liquidity_90d", "nzd", "too_little_history", `${w.length} trading days; need 20`);
    const withVol = w.filter((p) => p.volume !== null && Number(p.volume) > 0);
    if (w.length - withVol.length > w.length * 0.2) return miss("liquidity_90d", "nzd", "volume_missing", `volume missing on ${w.length - withVol.length} of ${w.length} days`);
    const values = withVol.map((p) => new Dec(p.close).mul(p.volume as string)).sort((a, b) => a.comparedTo(b));
    const mid = Math.floor(values.length / 2);
    const median = values.length % 2 ? (values[mid] as Dec) : (values[mid - 1] as Dec).plus(values[mid] as Dec).div(2);
    return ok("liquidity_90d", roundTo(median, 2), "nzd", [["Trading days used", `${withVol.length} (${w[0]?.date} to ${w.at(-1)?.date})`], ["Daily value", "close × shares traded, middle value"]]);
  });

  // ---- years listed
  m.years_listed = guard("years_listed", "years", undefined, () => {
    const from = input.listedDate || (series[0] as Pt).date;
    const years = new Dec(daysBetween(from, D)).div("365.25");
    return ok("years_listed", roundTo(years, 6), "years", [[input.listedDate ? "Listed" : "First stored price", from]], input.listedDate ? "" : "at least");
  });

  // ---- dividend history by calendar year
  const lastCompleteYear = Number(D.slice(0, 4)) - 1;
  const firstCompleteYear = coverageFrom ? (coverageFrom.slice(5) === "01-01" ? Number(coverageFrom.slice(0, 4)) : Number(coverageFrom.slice(0, 4)) + 1) : Infinity;
  const completeYears = coverageFrom ? Math.max(0, lastCompleteYear - firstCompleteYear + 1) : 0;
  const dps = (y: number) => divs.filter((d) => isRegular(d) && d.exDate.startsWith(`${y}-`)).reduce((s, d) => s.plus(adjDiv(d)), new Dec(0));
  const yearCurrencies = (y: number) => new Set(divs.filter((d) => isRegular(d) && d.exDate.startsWith(`${y}-`)).map((d) => d.currency));
  /** Earliest year of the run ending last year in which every dividend is in one currency (amounts can be compared). */
  const sameCurrencyFrom = (() => {
    const seen = new Set<string>();
    let y = lastCompleteYear;
    for (; y >= firstCompleteYear; y--) {
      for (const c of yearCurrencies(y)) seen.add(c);
      if (seen.size > 1) break;
    }
    return y + 1;
  })();
  const covInputs: [string, string][] = coverageFrom ? [["Dividend history stored from", coverageFrom]] : [];

  m.div_growth_5y = guard("div_growth_5y", "fraction", `${lastCompleteYear - 5}-01-01`, () => {
    if (!coverageFrom) return miss("div_growth_5y", "fraction", "no_dividend_data");
    if (completeYears < 6) return miss("div_growth_5y", "fraction", "dividend_coverage_short", `${completeYears} complete year(s) stored; need 6`, covInputs);
    const y = lastCompleteYear;
    if (sameCurrencyFrom > y - 5) return miss("div_growth_5y", "fraction", "currency_mismatch", `dividends change currency in ${sameCurrencyFrom - 1}–${sameCurrencyFrom}, so ${y - 5} and ${y} can't be compared`, covInputs);
    const a = dps(y - 5);
    const b = dps(y);
    const inputs: [string, string][] = [[`Dividends ${y - 5}`, a.toFixed()], [`Dividends ${y}`, b.toFixed()], ...covInputs];
    if (a.isZero()) return miss("div_growth_5y", "fraction", "zero_base", `no regular dividend in ${y - 5}`, inputs);
    return ok("div_growth_5y", stat(b.div(a).toNumber() ** (1 / 5) - 1), "fraction", inputs);
  });

  m.div_streak = guard("div_streak", "count", undefined, () => {
    if (!coverageFrom) return miss("div_streak", "count", "no_dividend_data");
    if (completeYears < 1) return miss("div_streak", "count", "dividend_coverage_short", "no complete calendar year stored", covInputs);
    let n = 0;
    for (let y = lastCompleteYear; y >= firstCompleteYear && dps(y).gt(0); y--) n++;
    const capped = n === completeYears;
    return ok("div_streak", String(n), "count", [["Years checked", `${firstCompleteYear}–${lastCompleteYear}`], ...covInputs], capped ? "at least" : "");
  });

  m.div_cuts_10y = guard("div_cuts_10y", "count", undefined, () => {
    if (!coverageFrom) return miss("div_cuts_10y", "count", "no_dividend_data");
    if (completeYears < 6) return miss("div_cuts_10y", "count", "dividend_coverage_short", `${completeYears} complete year(s) stored; need 6`, covInputs);
    const tol = new Dec(1).minus(new Dec(input.cutTolerancePct).div(100));
    if (lastCompleteYear - sameCurrencyFrom + 1 < 6) return miss("div_cuts_10y", "count", "currency_mismatch", `dividends change currency in ${sameCurrencyFrom - 1}–${sameCurrencyFrom}; fewer than 6 comparable years`, covInputs);
    const from = Math.max(lastCompleteYear - 9, sameCurrencyFrom + 1);
    const cuts: number[] = [];
    for (let y = from; y <= lastCompleteYear; y++) if (dps(y).lt(dps(y - 1).mul(tol))) cuts.push(y);
    return ok("div_cuts_10y", String(cuts.length), "count", [
      ["Years compared", `${from}–${lastCompleteYear} (${lastCompleteYear - from + 1} years)`],
      ["Cut means", `fell by more than ${input.cutTolerancePct}% on the year before`],
      ["Years with a cut", cuts.length ? cuts.join(", ") : "none"],
    ]);
  });

  // ---- total return with dividends reinvested at the ex-date close
  const totalReturn = (id: MetricId, years: number): MetricValue =>
    guard(id, "fraction", addYears(D, -years), () => {
      const start = addYears(D, -years);
      const w = series.filter((p) => p.date >= start);
      const s = w[0];
      if (!s) return miss(id, "fraction", "no_recent_price", "no prices in the period");
      if (s.date > addDays(start, 7)) return miss(id, "fraction", "too_little_history", `prices from ${s.date}; need ${years} years`);
      if (!coverageFrom) return miss(id, "fraction", "no_dividend_data");
      if (coverageFrom > start) return miss(id, "fraction", "dividend_coverage_short", `dividends stored from ${coverageFrom}; need from ${start}`);
      let units = new Dec(1);
      let count = 0;
      let converted = 0;
      for (const d of divs) {
        if (d.kind === "capital_return" || d.exDate <= s.date) continue;
        const at = w.find((p) => p.date >= d.exDate);
        if (!at) continue;
        const c = inPriceCurrency(d);
        if ("problem" in c) return miss(id, "fraction", "currency_mismatch", c.problem);
        if (c.via) converted++;
        units = units.plus(units.mul(c.amount).div(at.adj));
        count++;
      }
      const l = last as Pt;
      const growth = units.mul(l.adj).div(s.adj);
      return ok(id, stat(growth.toNumber() ** (1 / years) - 1), "fraction", [
        ["Start", `${s.adj.toFixed(4, Dec.ROUND_HALF_UP)} on ${s.date} (adjusted)`],
        ["End", `${l.close} on ${l.date}`],
        ["Dividends reinvested", `${count}${converted ? ` (${converted} converted to ${priceCurrency} at the ex-date exchange rate)` : ""}`],
        ["Growth of $1", `$${growth.toFixed(2, Dec.ROUND_HALF_UP)}`],
      ]);
    });
  m.total_return_10y = totalReturn("total_return_10y", 10);
  m.total_return_5y = totalReturn("total_return_5y", 5);

  // ---- display-only price measures
  const priceChange = (id: MetricId, years: number, annualise: boolean): MetricValue =>
    guard(id, "fraction", addYears(D, -years), () => {
      const start = addYears(D, -years);
      const s = series.find((p) => p.date >= start);
      if (!s) return miss(id, "fraction", "no_recent_price", "no prices in the period");
      if (s.date > addDays(start, 7)) return miss(id, "fraction", "too_little_history", `prices from ${s.date}; need ${years} year(s)`);
      const l = last as Pt;
      const r = l.adj.div(s.adj);
      return ok(id, annualise ? stat(r.toNumber() ** (1 / years) - 1) : roundTo(r.minus(1), 6), "fraction", [
        ["Start", `${s.adj.toFixed(4, Dec.ROUND_HALF_UP)} on ${s.date}${s.adj.eq(new Dec(s.close)) ? "" : " (adjusted)"}`],
        ["End", `${l.close} on ${l.date}`],
        ["Dividends", "not included (price only)"],
      ]);
    });
  m.price_return_1y = priceChange("price_return_1y", 1, false);
  m.price_cagr_3y = priceChange("price_cagr_3y", 3, true);
  m.price_cagr_5y = priceChange("price_cagr_5y", 5, true);
  m.vs_200d_avg = guard("vs_200d_avg", "fraction", addDays(D, -300), () => {
    const w = series.slice(-200);
    if (w.length < 200) return miss("vs_200d_avg", "fraction", "too_little_history", `${w.length} trading days; need 200`);
    const avg = w.reduce((s, p) => s.plus(p.adj), new Dec(0)).div(w.length);
    const l = last as Pt;
    return ok("vs_200d_avg", roundTo(l.adj.div(avg).minus(1), 6), "fraction", [["Price", `${l.close} on ${l.date}`], ["200-day average", avg.toFixed(4, Dec.ROUND_HALF_UP)]]);
  });

  for (const id of MANUAL) m[id] = miss(id, "ratio", "manual_not_entered");

  return {
    ticker: input.ticker,
    asOf: D,
    price: last && lastRaw ? { date: last.date, close: last.close, source: lastRaw.source } : null,
    dividendCoverageFrom: coverageFrom,
    metrics: m,
    warnings: jumpWarnings(series, input),
    effects: adjusted.effects,
  };
}

/**
 * Big day-to-day moves (≥ jump threshold) on the ADJUSTED series that aren't explained.
 * A move is explained by a recorded corporate action, a dividend ex-date, or your "keep" decision
 * with a reason other than "unknown". A "capital return"/"split" decision without a recorded action
 * still warns, because the prices before it aren't adjusted yet.
 */
function jumpWarnings(series: readonly Pt[], input: MetricsInput): string[] {
  const out: string[] = [];
  const threshold = new Dec(input.jumpThresholdPct).div(100);
  const exDates = new Set(input.dividends.map((d) => d.exDate));
  const actionNear = (date: IsoDate) => input.actions.some((a) => Math.abs(daysBetween(a.effectiveDate, date)) <= 5);
  for (let i = 1; i < series.length; i++) {
    const p = series[i] as Pt;
    const prev = series[i - 1] as Pt;
    const move = p.adj.div(prev.adj).minus(1);
    if (move.abs().lt(threshold)) continue;
    if (exDates.has(p.date) || actionNear(p.date)) continue;
    const d = input.decisions.get(p.date);
    const what = `${p.date}: price ${move.isNeg() ? "fell" : "rose"} ${pct(move.abs())}`;
    if (d && (d.reason === "capital_return" || d.reason === "split")) {
      out.push(`${what}. You marked it as a ${d.reason.replace("_", " ")}; record it under Corporate actions so earlier prices are adjusted.`);
    } else if (!d || d.decision !== "keep" || d.reason === "unknown") {
      out.push(`${what} and it isn't explained yet. Review it under Import data, or record a corporate action.`);
    }
  }
  return out;
}
