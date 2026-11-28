/**
 * Cross-check dividend ex-dates against price history (DECISIONS D-21).
 *
 * On a dividend's ex-date the price normally falls by roughly the dividend.
 * This check compares the actual fall with the dividend amount and, when they
 * don't match, points to the biggest fall within a few trading days — which is
 * how the FSF 2026 capital return (listed ex 8 Apr, price fell 1 Apr) is caught.
 *
 * INFORMATION ONLY: it never changes a date or amount; the owner decides.
 * Market noise means a small dividend can be hidden by normal moves, so a
 * mismatch is only reported when it is large relative to the dividend.
 */
import type { IsoDate } from "../dates.ts";
import { Dec, roundTo } from "../money/decimal.ts";

export interface CloseOnDate {
  date: IsoDate;
  close: string;
}

export interface ExDateCheck {
  exDate: IsoDate;
  amountPerShare: string;
  status: "consistent" | "mismatch" | "no_price_data";
  /** Fall on the first trading day on/after the ex-date (previous close − close), or null. */
  fallOnExDate: string | null;
  /** First trading day on/after the ex-date that was used. */
  tradingDayUsed: IsoDate | null;
  /** Biggest fall within the search window, when status is "mismatch". */
  biggestNearbyFall: { date: IsoDate; fall: string } | null;
  message: string;
}

export interface ExDateCheckOptions {
  /** Trading days either side to search for the real fall. Default 5. */
  windowTradingDays?: number;
  /** Fall is "consistent" if it is at least this fraction of the dividend. Default "0.5". */
  minFraction?: string;
}

/** @param closes price history, any order; one row per trading day. */
export function crossCheckExDates(
  dividends: ReadonlyArray<{ exDate: IsoDate; amountPerShare: string }>,
  closes: ReadonlyArray<CloseOnDate>,
  options: ExDateCheckOptions = {},
): ExDateCheck[] {
  const window = options.windowTradingDays ?? 5;
  const minFraction = new Dec(options.minFraction ?? "0.5");
  const sorted = [...closes].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const fallAt = (i: number): Dec | null => {
    const prev = sorted[i - 1];
    const cur = sorted[i];
    return prev && cur ? new Dec(prev.close).minus(cur.close) : null;
  };

  return dividends.map(({ exDate, amountPerShare }) => {
    const amount = new Dec(amountPerShare);
    const idx = sorted.findIndex((c) => c.date >= exDate);
    const fall = idx > 0 ? fallAt(idx) : null;
    const used = idx > 0 ? (sorted[idx]?.date ?? null) : null;

    if (fall === null || used === null) {
      return {
        exDate, amountPerShare, status: "no_price_data", fallOnExDate: null, tradingDayUsed: null, biggestNearbyFall: null,
        message: `No price data around ${exDate} to check against.`,
      };
    }
    if (fall.gte(amount.times(minFraction))) {
      return {
        exDate, amountPerShare, status: "consistent", fallOnExDate: roundTo(fall, 4), tradingDayUsed: used, biggestNearbyFall: null,
        message: `Price fell ${roundTo(fall, 2)} on ${used}, in line with the ${amountPerShare} dividend.`,
      };
    }

    let best: { date: IsoDate; fall: Dec } | null = null;
    for (let i = Math.max(1, idx - window); i <= Math.min(sorted.length - 1, idx + window); i++) {
      const f = fallAt(i);
      const d = sorted[i]?.date;
      if (f !== null && d !== undefined && (best === null || f.gt(best.fall))) best = { date: d, fall: f };
    }
    const nearby = best && best.fall.gte(amount.times(minFraction)) ? best : null;
    const actual = fall.gte(0) ? `only fell ${roundTo(fall, 2)}` : `rose ${roundTo(fall.negated(), 2)}`;
    return {
      exDate, amountPerShare, status: "mismatch", fallOnExDate: roundTo(fall, 4), tradingDayUsed: used,
      biggestNearbyFall: nearby ? { date: nearby.date, fall: roundTo(nearby.fall, 4) } : null,
      message: nearby
        ? `Price ${actual} on ${used}, but fell ${roundTo(nearby.fall, 2)} on ${nearby.date}. Is the ex-date really ${exDate}?`
        : `Price ${actual} on ${used}, with no fall near ${amountPerShare} within ${window} trading days. Small dividends can be hidden by normal price moves — check the amount and ex-date if unsure.`,
    };
  });
}
