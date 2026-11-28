/** Loads everything the company views need from the vault, and turns it into metrics and scores. */
import type { CorporateAction } from "../../core/market/corporate-actions.ts";
import type { FxRow } from "../../core/market/fx.ts";
import { latestDecisions, type DecisionRecord, type StoredDividend, type StoredPrice } from "../../core/market/store.ts";
import { computeMetrics, type MetricId, type MetricValue, type MetricsSnapshot, type Unit } from "../../core/metrics/metrics.ts";
import type { ScoringConfig } from "../../core/scoring/config.ts";
import { scoreUniverse, type TickerScores } from "../../core/scoring/score.ts";
import { isScored, type WatchEntry } from "../../core/watchlist/watchlist.ts";
import { Dec } from "../../core/money/decimal.ts";
import type { FolderVault } from "./vault/folder-vault.ts";
import { loadActions, loadFx, loadDecisions, loadDividends, loadPrices, loadScoringConfig, loadWatchlist } from "./vault/market-files.ts";

export interface TickerData {
  entry: WatchEntry;
  prices: StoredPrice[];
  dividends: StoredDividend[];
  actions: CorporateAction[];
  error: string | null;
}

export interface VaultData {
  tickers: TickerData[];
  decisions: DecisionRecord[];
  config: ScoringConfig;
  configSaved: boolean;
  /** Stored exchange rates by "AUD-NZD" */
  fx: Map<string, FxRow[]>;
}

export interface FxNeed {
  base: string;
  quote: string;
  /** Earliest ex-date that needs converting */
  from: string;
  tickers: string[];
}

/** Currency pairs needed to convert dividends into each ticker's price currency. */
export function neededFxPairs(tickers: readonly TickerData[]): FxNeed[] {
  const needs = new Map<string, FxNeed>();
  for (const t of tickers) {
    const quote = t.prices.at(-1)?.currency || t.entry.currency;
    for (const d of t.dividends) {
      if (!d.currency || !quote || d.currency === quote) continue;
      const key = `${d.currency}-${quote}`;
      const n = needs.get(key) ?? { base: d.currency, quote, from: d.exDate, tickers: [] };
      if (d.exDate < n.from) n.from = d.exDate;
      if (!n.tickers.includes(t.entry.ticker)) n.tickers.push(t.entry.ticker);
      needs.set(key, n);
    }
  }
  return [...needs.values()].sort((a, b) => (a.base < b.base ? -1 : 1));
}

export async function loadVaultData(vault: FolderVault): Promise<VaultData> {
  const [watchlist, decisions, actions, cfg] = await Promise.all([loadWatchlist(vault), loadDecisions(vault), loadActions(vault), loadScoringConfig(vault)]);
  const tickers = await Promise.all(
    watchlist.map(async (entry): Promise<TickerData> => {
      const mine = actions.filter((a) => a.ticker === entry.ticker);
      try {
        const [prices, dividends] = await Promise.all([loadPrices(vault, entry.ticker), loadDividends(vault, entry.ticker)]);
        return { entry, prices, dividends, actions: mine, error: null };
      } catch (e) {
        return { entry, prices: [], dividends: [], actions: mine, error: (e as Error).message };
      }
    }),
  );
  const fx = new Map<string, FxRow[]>();
  for (const n of neededFxPairs(tickers)) fx.set(`${n.base}-${n.quote}`, await loadFx(vault, n.base, n.quote));
  return { tickers, decisions, config: cfg.config, configSaved: cfg.saved, fx };
}

export interface Analysis {
  /** Snapshot date: the latest price date across your watchlist */
  asOf: string;
  snapshots: Map<string, MetricsSnapshot>;
  /** Scores for companies only (funds are tracked, not scored) */
  scores: Map<string, TickerScores>;
}

/** Rates converting each of this ticker's dividend currencies into its price currency. */
function fxFor(data: VaultData, t: TickerData): Map<string, FxRow[]> {
  const quote = t.prices.at(-1)?.currency || t.entry.currency;
  const out = new Map<string, FxRow[]>();
  for (const [pair, rows] of data.fx) {
    const [base, q] = pair.split("-");
    if (q === quote && base) out.set(base, rows);
  }
  return out;
}

export function analyse(data: VaultData, config: ScoringConfig): Analysis {
  const asOf = data.tickers.map((t) => t.prices.at(-1)?.date ?? "").sort().at(-1) || new Date().toISOString().slice(0, 10);
  const snapshots = new Map<string, MetricsSnapshot>();
  for (const t of data.tickers) {
    snapshots.set(
      t.entry.ticker,
      computeMetrics({
        ticker: t.entry.ticker, asOf, prices: t.prices, dividends: t.dividends, actions: t.actions,
        decisions: latestDecisions(data.decisions, t.entry.ticker), listedDate: t.entry.listedDate,
        cutTolerancePct: config.cutTolerancePct, jumpThresholdPct: config.jumpThresholdPct,
        fx: fxFor(data, t),
      }),
    );
  }
  const scored = data.tickers.filter((t) => isScored(t.entry)).map((t) => snapshots.get(t.entry.ticker) as MetricsSnapshot);
  const scores = new Map(scoreUniverse(scored, config).map((s) => [s.ticker, s]));
  return { asOf, snapshots, scores };
}

// ---------- plain-English labels and formatting ----------

export const METRIC_INFO: Record<MetricId, { label: string; help: string }> = {
  div_yield_ttm: { label: "Dividend yield (last 12 months)", help: "Regular dividends paid in the last year as a share of today's price." },
  price_vs_5y_avg: { label: "Price vs its 5-year average", help: "Below 1 means cheaper than its own recent history; above 1 means dearer." },
  pos_52w: { label: "Position in 52-week range", help: "0% = at its lowest price this year, 100% = at its highest." },
  div_growth_5y: { label: "Dividend growth (5 years, per year)", help: "How fast the regular dividend grew per year over the last five complete years." },
  volatility_1y: { label: "Price swings (volatility, 1 year)", help: "How much the price moves around. Higher means a bumpier ride." },
  max_drawdown_5y: { label: "Biggest fall from a peak (5 years)", help: "The worst drop from a high point to a later low." },
  liquidity_90d: { label: "Typical daily trading value", help: "How much money changes hands on a normal day. Low values can mean wider buy/sell gaps." },
  years_listed: { label: "Years listed", help: "How long it has been on the market (or since the first price you have stored)." },
  div_streak: { label: "Years in a row with a dividend", help: "Consecutive calendar years with a regular dividend, up to last year." },
  div_cuts_10y: { label: "Dividend cuts (10 years)", help: "Years where the regular dividend fell noticeably on the year before." },
  total_return_10y: { label: "Total return (10 years, per year)", help: "Price growth plus dividends reinvested, per year." },
  total_return_5y: { label: "Total return (5 years, per year)", help: "Price growth plus dividends reinvested, per year." },
  price_return_1y: { label: "Price change (1 year)", help: "Price only, no dividends." },
  price_cagr_3y: { label: "Price change (3 years, per year)", help: "Price only, no dividends." },
  price_cagr_5y: { label: "Price change (5 years, per year)", help: "Price only, no dividends." },
  vs_200d_avg: { label: "Trend: price vs 200-day average", help: "Above 0% means the price is above its average of the last ~10 months." },
  debt_to_equity: { label: "Debt to equity", help: "From the annual report (you'll enter this later)." },
  interest_cover: { label: "Interest cover", help: "From the annual report (you'll enter this later)." },
  payout_ratio: { label: "Payout ratio", help: "From the annual report (you'll enter this later)." },
  profitable_years_10: { label: "Profitable years (of 10)", help: "From the annual report (you'll enter this later)." },
  news_flag: { label: "Your news rating", help: "Your own −2…+2 rating (you'll enter this later)." },
};

const SIGNED: MetricId[] = ["div_growth_5y", "total_return_10y", "total_return_5y", "price_return_1y", "price_cagr_3y", "price_cagr_5y", "vs_200d_avg"];

export function formatValue(id: MetricId, value: string, unit: Unit): string {
  const d = new Dec(value);
  switch (unit) {
    case "fraction": {
      const p = d.mul(100).toFixed(1, Dec.ROUND_HALF_UP);
      return `${SIGNED.includes(id) && d.gt(0) ? "+" : ""}${p}%`;
    }
    case "ratio":
      return `${d.toFixed(2, Dec.ROUND_HALF_UP)}×`;
    case "years":
      return `${d.toFixed(1, Dec.ROUND_HALF_UP)} years`;
    case "count":
      return d.toFixed(0);
    case "nzd":
      return `$${Number(d.toFixed(0)).toLocaleString("en-NZ")}`;
  }
}

export function formatMetric(m: MetricValue): string {
  if (m.value === null) return "Missing";
  return `${m.qualifier ? `${m.qualifier} ` : ""}${formatValue(m.id, m.value, m.unit)}`;
}

/** "27 Nov 2026" */
export function showDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-NZ", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
