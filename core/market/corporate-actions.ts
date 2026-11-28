/**
 * Corporate actions (splits, capital returns, …) that you have confirmed by hand, and the
 * adjusted price series built from them for METRICS ONLY (docs/04 §6). Raw prices are never changed.
 *
 *   corporate-actions.csv   one row per action, appended, kept in the private vault
 *
 * Going backwards from the as-of date, each action multiplies the prices BEFORE its effective date:
 *   split / consolidation / bonus (from → to)    × from / to     (dividends before it too)
 *   rights (from:to at issue price X, cum P)      × TERP / P,  TERP = (from·P + to·X) / (from + to)
 *   capital return c (cum price P)                × (P − c) / P
 *   ticker change                                 × 1
 * If an action can't be turned into a factor (e.g. no issue price), the series is NOT adjusted for it
 * and it is reported, so metrics crossing that date can be marked missing.
 */
import { writeCsv } from "../csv/write.ts";
import type { IsoDate } from "../dates.ts";
import { Dec, parseDec } from "../money/decimal.ts";
import { readTable, type Table } from "./store.ts";

export const ACTIONS_FILE = "corporate-actions.csv";
const SCHEMA = "corporate-actions";
const HEADER = ["ticker", "effective_date", "type", "ratio_from", "ratio_to", "amount", "issue_price", "confirmed_by", "note", "recorded_at"] as const;

export type ActionType = "split" | "consolidation" | "bonus" | "rights" | "capital_return" | "ticker_change";
export const ACTION_TYPES: readonly ActionType[] = ["split", "consolidation", "bonus", "rights", "capital_return", "ticker_change"];

export interface CorporateAction {
  ticker: string;
  /** First trading day on the new basis (the ex-date) */
  effectiveDate: IsoDate;
  type: ActionType;
  /** Shares before → after (split 2-for-1: 1 → 2; consolidation 5-into-1: 5 → 1; bonus 1-for-10: 10 → 11; rights 1-for-5: 5 → 1 new) */
  ratioFrom: string;
  ratioTo: string;
  /** Capital return per share */
  amount: string;
  /** Rights issue price */
  issuePrice: string;
  confirmedBy: string;
  note: string;
  recordedAt: string;
}

export function parseActions(text: string): { rows: CorporateAction[]; problems: Table["problems"] } {
  const t = readTable(text, SCHEMA, 1, HEADER);
  const rows: CorporateAction[] = [];
  for (const { line, values: v } of t.rows) {
    if (!ACTION_TYPES.includes(v.type as ActionType) || !/^\d{4}-\d{2}-\d{2}$/.test(v.effective_date ?? "")) {
      t.problems.push({ line, message: `Unreadable corporate action (${v.ticker ?? "?"} ${v.effective_date ?? "?"})` });
      continue;
    }
    rows.push({
      ticker: v.ticker ?? "", effectiveDate: v.effective_date ?? "", type: v.type as ActionType, ratioFrom: v.ratio_from ?? "",
      ratioTo: v.ratio_to ?? "", amount: v.amount ?? "", issuePrice: v.issue_price ?? "", confirmedBy: v.confirmed_by ?? "",
      note: v.note ?? "", recordedAt: v.recorded_at ?? "",
    });
  }
  return { rows, problems: t.problems };
}

export function serialiseActions(rows: readonly CorporateAction[]): string {
  return writeCsv(SCHEMA, 1, HEADER, rows.map((r) => [r.ticker, r.effectiveDate, r.type, r.ratioFrom, r.ratioTo, r.amount, r.issuePrice, r.confirmedBy, r.note, r.recordedAt]));
}

/** Problems with an action as entered (empty = OK). */
export function validateAction(a: CorporateAction): string[] {
  const p: string[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a.effectiveDate)) p.push("Effective date is required");
  const pos = (s: string) => {
    const d = parseDec(s);
    return d !== null && d.gt(0);
  };
  if (["split", "consolidation", "bonus", "rights"].includes(a.type) && (!pos(a.ratioFrom) || !pos(a.ratioTo))) p.push("Enter the share ratio (before → after) as positive numbers");
  if (a.type === "rights" && a.issuePrice !== "" && !pos(a.issuePrice)) p.push("Issue price must be a positive number");
  if (a.type === "capital_return" && !pos(a.amount)) p.push("Enter the capital return per share, e.g. 2.00");
  return p;
}

export interface PricePoint {
  date: IsoDate;
  close: string;
}

export interface AdjustedPoint {
  date: IsoDate;
  /** Raw close as stored */
  close: string;
  /** Close on today's basis (decimal, full precision) */
  adjusted: Dec;
}

export interface ActionEffect {
  action: CorporateAction;
  /** Multiplier applied to prices before the effective date, or null if it couldn't be worked out */
  factor: Dec | null;
  /** Plain-English working or the reason it couldn't be applied */
  explanation: string;
}

/** Per-share dividend factor (only share-count changes affect per-share dividends). */
function dividendFactor(a: CorporateAction): Dec {
  if (a.type === "split" || a.type === "consolidation" || a.type === "bonus") {
    const from = parseDec(a.ratioFrom);
    const to = parseDec(a.ratioTo);
    if (from && to && to.gt(0)) return from.div(to);
  }
  return new Dec(1);
}

/** Works out each action's price factor from the raw prices (needs the close just before it). */
export function actionEffects(prices: readonly PricePoint[], actions: readonly CorporateAction[]): ActionEffect[] {
  const sorted = [...prices].sort((a, b) => (a.date < b.date ? -1 : 1));
  const cumClose = (date: IsoDate): Dec | null => {
    let found: PricePoint | undefined;
    for (const p of sorted) {
      if (p.date >= date) break;
      found = p;
    }
    return found ? parseDec(found.close) : null;
  };
  return actions.map((a): ActionEffect => {
    const from = parseDec(a.ratioFrom);
    const to = parseDec(a.ratioTo);
    switch (a.type) {
      case "ticker_change":
        return { action: a, factor: new Dec(1), explanation: "Ticker change: no price effect" };
      case "split":
      case "consolidation":
      case "bonus":
        if (!from || !to || to.lte(0)) return { action: a, factor: null, explanation: "Share ratio missing" };
        return { action: a, factor: from.div(to), explanation: `${a.ratioFrom} share(s) became ${a.ratioTo}: earlier prices × ${a.ratioFrom}/${a.ratioTo}` };
      case "rights": {
        const p = cumClose(a.effectiveDate);
        const x = parseDec(a.issuePrice);
        if (!from || !to || !x) return { action: a, factor: null, explanation: "Rights issue needs the ratio and issue price" };
        if (!p) return { action: a, factor: null, explanation: "No price before the rights issue to work from" };
        const terp = from.mul(p).plus(to.mul(x)).div(from.plus(to));
        return { action: a, factor: terp.div(p), explanation: `TERP ${terp.toFixed(4)} from cum price ${p.toFixed()}: earlier prices × ${terp.div(p).toFixed(6)}` };
      }
      case "capital_return": {
        const p = cumClose(a.effectiveDate);
        const c = parseDec(a.amount);
        if (!c) return { action: a, factor: null, explanation: "Capital return amount missing" };
        if (!p) return { action: a, factor: null, explanation: "No price before the capital return to work from" };
        if (c.gte(p)) return { action: a, factor: null, explanation: `Capital return ${a.amount} is not below the cum price ${p.toFixed()}` };
        const f = p.minus(c).div(p);
        return { action: a, factor: f, explanation: `(${p.toFixed()} − ${a.amount}) ÷ ${p.toFixed()}: earlier prices × ${f.toFixed(6)}` };
      }
    }
  });
}

/**
 * Adjusted closes: each price is multiplied by the factors of every action effective AFTER its date.
 * Actions without a factor are skipped and returned in `unadjusted`.
 */
export function adjustPrices(prices: readonly PricePoint[], actions: readonly CorporateAction[]): { points: AdjustedPoint[]; effects: ActionEffect[]; unadjusted: ActionEffect[] } {
  const effects = actionEffects(prices, actions);
  const usable = effects.filter((e) => e.factor !== null);
  const points = [...prices]
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map((p) => {
      let adj = new Dec(p.close);
      for (const e of usable) if (p.date < e.action.effectiveDate) adj = adj.mul(e.factor as Dec);
      return { date: p.date, close: p.close, adjusted: adj };
    });
  return { points, effects, unadjusted: effects.filter((e) => e.factor === null) };
}

/** Per-share dividend on today's share basis. */
export function adjustDividend(exDate: IsoDate, amount: Dec, actions: readonly CorporateAction[]): Dec {
  let out = amount;
  for (const a of actions) if (exDate < a.effectiveDate) out = out.mul(dividendFactor(a));
  return out;
}
