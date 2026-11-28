/**
 * Exchange rates (docs/04 §7), from Frankfurter (free, no key, open data; DECISIONS D-27).
 *
 *   fx/AUD-NZD.csv   one row per day: how many NZD one AUD bought
 *
 * Rule: rate(pair, d) = the latest stored date ≤ d, and no more than MAX_GAP_DAYS before it.
 * Stored rows are never overwritten; a different value for a stored date is reported as a conflict.
 */
import { writeCsv } from "../csv/write.ts";
import { daysBetween, type IsoDate } from "../dates.ts";
import { Dec, parseDec } from "../money/decimal.ts";
import { readTable, type Table } from "./store.ts";

export const FX_SOURCE = "frankfurter-v2";
export const MAX_GAP_DAYS = 7;
const SCHEMA = "fx";
const HEADER = ["date", "rate", "source", "fetched_at"] as const;

export interface FxRow {
  date: IsoDate;
  /** Units of the quote currency per 1 unit of the base currency, as received */
  rate: string;
  source: string;
  fetchedAt: string;
}

export const fxFilePath = (base: string, quote: string) => `fx/${base}-${quote}.csv`;

export function frankfurterUrl(base: string, quote: string, from: IsoDate, to: IsoDate): string {
  return `https://api.frankfurter.dev/v2/rates?base=${encodeURIComponent(base)}&quotes=${encodeURIComponent(quote)}&from=${from}&to=${to}`;
}

/** Reads a Frankfurter v2 /rates response. Anything unexpected is reported, never guessed. */
export function parseFrankfurter(json: unknown, base: string, quote: string, fetchedAt: string): { rows: FxRow[]; problems: string[] } {
  if (!Array.isArray(json)) return { rows: [], problems: ["Frankfurter's reply wasn't a list of rates (the service may have changed)."] };
  const rows: FxRow[] = [];
  const problems: string[] = [];
  for (const item of json as unknown[]) {
    const r = item as { date?: unknown; base?: unknown; quote?: unknown; rate?: unknown };
    const rate = typeof r.rate === "number" ? String(r.rate) : "";
    if (typeof r.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(r.date) || r.base !== base || r.quote !== quote || !parseDec(rate)?.gt(0)) {
      problems.push(`Unexpected rate entry: ${JSON.stringify(item).slice(0, 80)}`);
      continue;
    }
    rows.push({ date: r.date, rate, source: FX_SOURCE, fetchedAt });
  }
  return { rows, problems };
}

export function parseFxFile(text: string): { rows: FxRow[]; problems: Table["problems"] } {
  const t = readTable(text, SCHEMA, 1, HEADER);
  const rows: FxRow[] = [];
  for (const { line, values: v } of t.rows) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date ?? "") || !parseDec(v.rate ?? "")?.gt(0)) {
      t.problems.push({ line, message: `Unreadable rate (${v.date ?? "?"})` });
      continue;
    }
    rows.push({ date: v.date ?? "", rate: v.rate ?? "", source: v.source ?? "", fetchedAt: v.fetched_at ?? "" });
  }
  return { rows, problems: t.problems };
}

export function serialiseFxFile(rows: readonly FxRow[]): string {
  const sorted = [...rows].sort((a, b) => (a.date < b.date ? -1 : 1));
  return writeCsv(SCHEMA, 1, HEADER, sorted.map((r) => [r.date, r.rate, r.source, r.fetchedAt]));
}

export function mergeFx(existing: readonly FxRow[], incoming: readonly FxRow[]): { merged: FxRow[]; added: number; unchanged: number; conflicts: { date: IsoDate; existing: string; incoming: string }[] } {
  const byDate = new Map(existing.map((r) => [r.date, r]));
  let added = 0;
  let unchanged = 0;
  const conflicts: { date: IsoDate; existing: string; incoming: string }[] = [];
  for (const r of incoming) {
    const old = byDate.get(r.date);
    if (!old) {
      byDate.set(r.date, r);
      added++;
    } else if (new Dec(old.rate).eq(r.rate)) unchanged++;
    else conflicts.push({ date: r.date, existing: old.rate, incoming: r.rate });
  }
  return { merged: [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1)), added, unchanged, conflicts };
}

/** Rate for a date: latest stored date ≤ date, within MAX_GAP_DAYS. Rows must be sorted by date. */
export function rateOn(rows: readonly FxRow[], date: IsoDate): FxRow | null {
  let lo = 0;
  let hi = rows.length - 1;
  let found: FxRow | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const r = rows[mid] as FxRow;
    if (r.date <= date) {
      found = r;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found && daysBetween(found.date, date) <= MAX_GAP_DAYS ? found : null;
}
