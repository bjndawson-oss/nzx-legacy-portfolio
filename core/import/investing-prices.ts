/**
 * Importer for investing.com "Historical Data" price CSVs (DECISIONS D-21).
 *
 * Expected header (any column order): Date, Price, Open, High, Low, Vol., Change %
 * Quirks handled (each covered by tests):
 *   - UTF-8 BOM, quoted fields, newest row first, DD/MM/YYYY dates
 *   - thousands separators in numbers ("1,234.50"), volume suffixes ("56.68K", "1.52M")
 *   - Saturday/Sunday rows (NZX is closed) → dropped and reported
 *   - holiday filler rows (no volume, flat prices, same close as the day before) → dropped and reported
 *   - big day-to-day moves → flagged for the owner to explain (possible dividend / capital return / split)
 * Nothing is dropped or changed silently: every dropped row and every problem is listed with its line number.
 * "Change %" is ignored — the app recalculates changes itself.
 */
import { parseCsv } from "../csv/parse.ts";
import { isWeekend, parseDayMonthYear, type IsoDate } from "../dates.ts";
import { Dec, parseDec, roundTo } from "../money/decimal.ts";

export const INVESTING_PRICES_SOURCE = "investing.com-csv";

export interface PriceRow {
  date: IsoDate;
  open: string;
  high: string;
  low: string;
  close: string;
  /** Whole shares traded, or null when the file has no volume for that day. */
  volume: string | null;
  source: string;
}

export interface DroppedRow {
  line: number;
  date: IsoDate;
  reason: "weekend" | "holiday_filler" | "duplicate";
  detail: string;
}

export interface PriceFlag {
  date: IsoDate;
  /**
   * large_move: close moved ≥ threshold vs the previous trading day.
   * likely_bad_data: a large move that reverses by ≥ threshold the next trading day
   *   (e.g. a stray row on a public holiday). Never removed automatically — the owner decides.
   */
  kind: "large_move" | "likely_bad_data" | "no_volume_flat" | "inconsistent_ohlc";
  detail: string;
}

export interface ImportError {
  line: number;
  message: string;
}

export interface PriceImportResult {
  /** True when there were no errors. Rows are still returned so the user can see what was readable. */
  ok: boolean;
  /** Clean rows, oldest first. */
  rows: PriceRow[];
  dropped: DroppedRow[];
  flags: PriceFlag[];
  errors: ImportError[];
}

export interface PriceImportOptions {
  /** Fractional move that triggers a "large_move" flag, as a decimal string. Default "0.15" (15%). */
  largeMoveThreshold?: string;
}

const REQUIRED = ["Date", "Price", "Open", "High", "Low", "Vol."] as const;

/** "1,234.50" → "1234.50" (kept exactly as written otherwise); null if not a positive plain number. */
function cleanPrice(raw: string): string | null {
  const text = raw.trim().replace(/,/g, "");
  const value = parseDec(text);
  if (value === null || value.lte(0)) return null;
  return text;
}

/** "56.68K" → "56680", "1.52M" → "1520000", "" or "-" → null (missing), junk → undefined (error). */
function cleanVolume(raw: string): string | null | undefined {
  const t = raw.trim().replace(/,/g, "");
  if (t === "" || t === "-") return null;
  const m = /^(\d+(?:\.\d+)?)([KMB])?$/i.exec(t);
  if (!m || m[1] === undefined) return undefined;
  const multiplier = { K: 1e3, M: 1e6, B: 1e9 }[(m[2] ?? "").toUpperCase() as "K" | "M" | "B"] ?? 1;
  return roundTo(new Dec(m[1]).times(multiplier), 0);
}

export function importInvestingPrices(text: string, options: PriceImportOptions = {}): PriceImportResult {
  const threshold = new Dec(options.largeMoveThreshold ?? "0.15");
  const errors: ImportError[] = [];
  const dropped: DroppedRow[] = [];
  const flags: PriceFlag[] = [];

  const csv = parseCsv(text);
  errors.push(...csv.errors);
  const [header, ...body] = csv.rows;
  if (!header) {
    return { ok: false, rows: [], dropped, flags, errors: [...errors, { line: 1, message: "File is empty" }] };
  }

  const col = new Map(header.fields.map((name, i) => [name.trim(), i]));
  const missing = REQUIRED.filter((name) => !col.has(name));
  if (missing.length > 0) {
    errors.push({
      line: header.line,
      message: `Not an investing.com price file: missing column(s) ${missing.join(", ")}`,
    });
    return { ok: false, rows: [], dropped, flags, errors };
  }
  const get = (fields: string[], name: (typeof REQUIRED)[number]) => fields[col.get(name) ?? -1] ?? "";

  // 1. Parse and validate every line.
  const parsed: { line: number; row: PriceRow }[] = [];
  for (const { line, fields } of body) {
    const date = parseDayMonthYear(get(fields, "Date"));
    if (date === null) {
      errors.push({ line, message: `Unreadable date "${get(fields, "Date")}" (expected DD/MM/YYYY)` });
      continue;
    }
    const close = cleanPrice(get(fields, "Price"));
    const open = cleanPrice(get(fields, "Open"));
    const high = cleanPrice(get(fields, "High"));
    const low = cleanPrice(get(fields, "Low"));
    if (close === null || open === null || high === null || low === null) {
      errors.push({ line, message: `${date}: a price is missing, zero or unreadable` });
      continue;
    }
    const volume = cleanVolume(get(fields, "Vol."));
    if (volume === undefined) {
      errors.push({ line, message: `${date}: unreadable volume "${get(fields, "Vol.")}"` });
      continue;
    }
    parsed.push({ line, row: { date, open, high, low, close, volume, source: INVESTING_PRICES_SOURCE } });
  }

  // 2. Oldest first; drop weekends and duplicates.
  parsed.sort((a, b) => (a.row.date < b.row.date ? -1 : a.row.date > b.row.date ? 1 : a.line - b.line));
  const byDate = new Map<IsoDate, { line: number; row: PriceRow }[]>();
  for (const p of parsed) byDate.set(p.row.date, [...(byDate.get(p.row.date) ?? []), p]);

  const candidates: { line: number; row: PriceRow }[] = [];
  for (const [date, group] of byDate) {
    const first = group[0];
    if (first === undefined) continue;
    if (isWeekend(date)) {
      for (const g of group) {
        dropped.push({ line: g.line, date, reason: "weekend", detail: `NZX is closed on weekends (close ${g.row.close})` });
      }
      continue;
    }
    const conflicting = group.some((g) => JSON.stringify(g.row) !== JSON.stringify(first.row));
    if (conflicting) {
      for (const g of group) {
        errors.push({ line: g.line, message: `${date}: appears more than once with different values — date left out` });
      }
      continue;
    }
    for (const g of group.slice(1)) {
      dropped.push({ line: g.line, date, reason: "duplicate", detail: "identical repeat of an earlier line" });
    }
    candidates.push(first);
  }

  // 3. Drop holiday fillers; flag oddities and large moves.
  const rows: PriceRow[] = [];
  for (const { line, row } of candidates) {
    const flat = row.open === row.high && row.high === row.low && row.low === row.close;
    const prev = rows[rows.length - 1];
    if (row.volume === null && flat && prev !== undefined && new Dec(prev.close).eq(row.close)) {
      dropped.push({ line, date: row.date, reason: "holiday_filler", detail: `no trades; repeats ${prev.date} close ${row.close}` });
      continue;
    }
    if (row.volume === null && flat) {
      flags.push({ date: row.date, kind: "no_volume_flat", detail: `no volume and a single price ${row.close} — may not be a real trade` });
    }
    const [o, h, l, c] = [row.open, row.high, row.low, row.close].map((v) => new Dec(v)) as [Dec, Dec, Dec, Dec];
    if (l.gt(o) || l.gt(c) || h.lt(o) || h.lt(c) || l.gt(h)) {
      flags.push({ date: row.date, kind: "inconsistent_ohlc", detail: `low ${row.low} / high ${row.high} don't contain open ${row.open} and close ${row.close}` });
    }
    rows.push(row);
  }

  // 4. Large moves, and spikes that reverse the next trading day.
  const change = (i: number): Dec | null => {
    const prev = rows[i - 1];
    const cur = rows[i];
    return prev && cur ? new Dec(cur.close).div(prev.close).minus(1) : null;
  };
  const pct = (d: Dec) => `${d.gte(0) ? "+" : ""}${roundTo(d.times(100), 2)}%`;
  for (let i = 1; i < rows.length; i++) {
    const move = change(i);
    const prev = rows[i - 1];
    const cur = rows[i];
    if (move === null || !prev || !cur || move.abs().lt(threshold)) continue;
    // A spike "reverts" if the next trading day's close is back within threshold/3 of the close before the spike.
    const after = rows[i + 1];
    const reverts = after !== undefined && new Dec(after.close).div(prev.close).minus(1).abs().lte(threshold.div(3));
    if (reverts) {
      flags.push({
        date: cur.date,
        kind: "likely_bad_data",
        detail: `close jumped ${pct(move)} to ${cur.close} then went back to ${after.close} on ${after.date} (was ${prev.close}) — likely a bad data point (e.g. a public holiday). Consider excluding it.`,
      });
      i++; // the reversal itself is part of the same event
      continue;
    }
    flags.push({
      date: cur.date,
      kind: "large_move",
      detail: `close moved ${pct(move)} (${prev.close} on ${prev.date} → ${cur.close}). Dividend, capital return, split, or a real move? Please confirm.`,
    });
  }
  flags.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  return { ok: errors.length === 0, rows, dropped, flags, errors };
}
