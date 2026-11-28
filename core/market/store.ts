/**
 * Market data stored in the private vault (DECISIONS D-20..D-24; formats follow docs/03-data-model.md §2,
 * kept in the vault instead of the public repo because the sources' terms forbid redistribution).
 *
 *   prices/NZX-FSF.csv       one row per trading day
 *   dividends/NZX-FSF.csv    one row per distribution (ordinary, special, capital return, PIE)
 *   market-decisions.csv     your decisions on flagged rows (exclude a bad row / explain a big move)
 *   import-log.csv           which downloaded files were imported, when, and what changed
 *
 * Rules: merging NEVER overwrites existing values silently — differences are returned as conflicts and
 * the existing value is kept. Everything here is pure: the caller supplies "now".
 */
import { parseCsv } from "../csv/parse.ts";
import { readSchemaLine, writeCsv } from "../csv/write.ts";
import type { IsoDate } from "../dates.ts";
import { Dec } from "../money/decimal.ts";

// ---------- paths ----------

/** "NZX:FSF" → "NZX-FSF" (colons aren't allowed in Windows file names). */
export function tickerFileStem(ticker: string): string {
  return ticker.replace(":", "-");
}
export const priceFilePath = (ticker: string) => `prices/${tickerFileStem(ticker)}.csv`;
export const dividendFilePath = (ticker: string) => `dividends/${tickerFileStem(ticker)}.csv`;
export const DECISIONS_FILE = "market-decisions.csv";
export const IMPORT_LOG_FILE = "import-log.csv";
export const DROP_FOLDER = "Market_Data_Files";

/**
 * Match a downloaded file name to a watchlist ticker:
 * "FSF Historical Data.csv", "FSF Historical Data (1).csv", "fsf.csv", "NZX-FSF prices.csv" → "NZX:FSF".
 */
export function matchFileToTicker(fileName: string, tickers: readonly string[]): string | null {
  const base = fileName.replace(/\.[^.]+$/, "").trim().toUpperCase();
  for (const t of tickers) {
    const [exchange = "", code = ""] = t.split(":");
    const patterns = [new RegExp(`^${exchange}[-_ ]${code}\\b`), new RegExp(`^${code}(\\.NZ)?\\b`)];
    if (patterns.some((p) => p.test(base))) return t;
  }
  return null;
}

// ---------- shared CSV reading ----------

export interface Table {
  rows: { line: number; values: Record<string, string> }[];
  problems: { line: number; message: string }[];
}

export function readTable(text: string, schema: string, version: number, header: readonly string[]): Table {
  const head = readSchemaLine(text);
  if (!head || head.schema !== schema) return { rows: [], problems: [{ line: 1, message: `Not a ${schema} file` }] };
  if (head.version > version) return { rows: [], problems: [{ line: 1, message: `${schema} file v${head.version} is newer than this app (v${version})` }] };
  const csv = parseCsv(head.rest);
  const [h, ...body] = csv.rows;
  const problems = csv.errors.map((e) => ({ line: e.line + 1, message: e.message }));
  if (!h || header.some((name, i) => h.fields[i]?.trim() !== name)) {
    return { rows: [], problems: [...problems, { line: 2, message: `Header must be: ${header.join(",")}` }] };
  }
  const rows = body.map(({ line, fields }) => ({
    line: line + 1,
    values: Object.fromEntries(header.map((name, i) => [name, (fields[i] ?? "").trim()])),
  }));
  return { rows, problems };
}

// ---------- prices ----------

const PRICE_SCHEMA = "prices";
const PRICE_HEADER = ["date", "open", "high", "low", "close", "volume", "currency", "source", "fetched_at", "flag"] as const;

export interface StoredPrice {
  date: IsoDate;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string | null;
  currency: string;
  source: string;
  fetchedAt: string;
  /** "" or a note such as "kept: real move" */
  flag: string;
}

export function parsePriceFile(text: string): { rows: StoredPrice[]; problems: Table["problems"] } {
  const t = readTable(text, PRICE_SCHEMA, 1, PRICE_HEADER);
  const rows: StoredPrice[] = [];
  for (const { line, values: v } of t.rows) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date ?? "") || !(Number(v.close) > 0)) {
      t.problems.push({ line, message: `Unreadable price row (${v.date ?? "?"})` });
      continue;
    }
    rows.push({
      date: v.date ?? "", open: v.open ?? "", high: v.high ?? "", low: v.low ?? "", close: v.close ?? "",
      volume: v.volume ? v.volume : null, currency: v.currency ?? "", source: v.source ?? "", fetchedAt: v.fetched_at ?? "", flag: v.flag ?? "",
    });
  }
  return { rows, problems: t.problems };
}

export function serialisePriceFile(rows: readonly StoredPrice[]): string {
  const sorted = [...rows].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return writeCsv(PRICE_SCHEMA, 1, PRICE_HEADER, sorted.map((r) => [r.date, r.open, r.high, r.low, r.close, r.volume ?? "", r.currency, r.source, r.fetchedAt, r.flag]));
}

export interface PriceConflict {
  date: IsoDate;
  existing: StoredPrice;
  incoming: StoredPrice;
}

export interface PriceMerge {
  merged: StoredPrice[];
  added: IsoDate[];
  unchanged: number;
  /** Same date, different values. The existing row is kept. */
  conflicts: PriceConflict[];
}

const samePriceValues = (a: StoredPrice, b: StoredPrice) =>
  ["open", "high", "low", "close"].every((k) => new Dec(a[k as "open"]).eq(b[k as "open"])) && (a.volume ?? "") === (b.volume ?? "");

export function mergePrices(existing: readonly StoredPrice[], incoming: readonly StoredPrice[]): PriceMerge {
  const byDate = new Map(existing.map((r) => [r.date, r]));
  const added: IsoDate[] = [];
  const conflicts: PriceConflict[] = [];
  let unchanged = 0;
  for (const row of incoming) {
    const old = byDate.get(row.date);
    if (!old) {
      byDate.set(row.date, row);
      added.push(row.date);
    } else if (samePriceValues(old, row)) {
      unchanged++;
    } else {
      conflicts.push({ date: row.date, existing: old, incoming: row });
    }
  }
  const merged = [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { merged, added: added.sort(), unchanged, conflicts };
}

// ---------- dividends ----------

const DIV_SCHEMA = "dividends";
const DIV_HEADER = [
  "ex_date", "pay_date", "amount_per_share", "currency", "kind", "imputation_credit_per_share",
  "source", "confirmed_by", "fetched_at", "note",
] as const;

export type DividendKind = "ordinary" | "special" | "capital_return" | "pie_distribution";
export const DIVIDEND_KINDS: readonly DividendKind[] = ["ordinary", "special", "capital_return", "pie_distribution"];
export type ConfirmedBy = "" | "company_announcement" | "nzx_record" | "aggregator";

export interface StoredDividend {
  exDate: IsoDate;
  payDate: IsoDate | "";
  amountPerShare: string;
  currency: string;
  kind: DividendKind;
  /** "" = missing (never treated as zero) */
  imputationCreditPerShare: string;
  source: string;
  confirmedBy: ConfirmedBy;
  fetchedAt: string;
  note: string;
}

export function parseDividendFile(text: string): { rows: StoredDividend[]; problems: Table["problems"] } {
  const t = readTable(text, DIV_SCHEMA, 1, DIV_HEADER);
  const rows: StoredDividend[] = [];
  for (const { line, values: v } of t.rows) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.ex_date ?? "") || !(Number(v.amount_per_share) > 0) || !DIVIDEND_KINDS.includes(v.kind as DividendKind)) {
      t.problems.push({ line, message: `Unreadable dividend row (${v.ex_date ?? "?"})` });
      continue;
    }
    rows.push({
      exDate: v.ex_date ?? "", payDate: v.pay_date ?? "", amountPerShare: v.amount_per_share ?? "", currency: v.currency ?? "",
      kind: v.kind as DividendKind, imputationCreditPerShare: v.imputation_credit_per_share ?? "", source: v.source ?? "",
      confirmedBy: (v.confirmed_by ?? "") as ConfirmedBy, fetchedAt: v.fetched_at ?? "", note: v.note ?? "",
    });
  }
  return { rows, problems: t.problems };
}

export function serialiseDividendFile(rows: readonly StoredDividend[]): string {
  const sorted = [...rows].sort((a, b) => (a.exDate < b.exDate ? -1 : a.exDate > b.exDate ? 1 : a.kind.localeCompare(b.kind)));
  return writeCsv(DIV_SCHEMA, 1, DIV_HEADER, sorted.map((r) => [
    r.exDate, r.payDate, r.amountPerShare, r.currency, r.kind, r.imputationCreditPerShare, r.source, r.confirmedBy, r.fetchedAt, r.note,
  ]));
}

export interface DividendMerge {
  merged: StoredDividend[];
  added: StoredDividend[];
  unchanged: number;
  /** Same ex-date and kind, different amount. The existing row is kept. */
  conflicts: { existing: StoredDividend; incoming: StoredDividend }[];
}

/** Rows are matched on ex-date + kind (a company can pay an ordinary and a special on the same day). */
export function mergeDividends(existing: readonly StoredDividend[], incoming: readonly StoredDividend[]): DividendMerge {
  const key = (d: StoredDividend) => `${d.exDate}|${d.kind}`;
  const map = new Map(existing.map((d) => [key(d), d]));
  const added: StoredDividend[] = [];
  const conflicts: DividendMerge["conflicts"] = [];
  let unchanged = 0;
  for (const d of incoming) {
    const old = map.get(key(d));
    if (!old) {
      map.set(key(d), d);
      added.push(d);
    } else if (new Dec(old.amountPerShare).eq(d.amountPerShare)) {
      unchanged++;
    } else {
      conflicts.push({ existing: old, incoming: d });
    }
  }
  return { merged: [...map.values()], added, unchanged, conflicts };
}

// ---------- decisions on flagged rows ----------

const DEC_SCHEMA = "market-decisions";
const DEC_HEADER = ["ticker", "date", "decision", "reason", "note", "decided_at"] as const;

export type FlagDecision = "exclude" | "keep";
export type MoveReason = "" | "dividend" | "capital_return" | "split" | "real_move" | "bad_data" | "unknown";

export interface DecisionRecord {
  ticker: string;
  date: IsoDate;
  decision: FlagDecision;
  reason: MoveReason;
  note: string;
  decidedAt: string;
}

export function parseDecisions(text: string): { rows: DecisionRecord[]; problems: Table["problems"] } {
  const t = readTable(text, DEC_SCHEMA, 1, DEC_HEADER);
  const rows = t.rows
    .filter(({ values: v }) => v.decision === "exclude" || v.decision === "keep")
    .map(({ values: v }) => ({
      ticker: v.ticker ?? "", date: v.date ?? "", decision: v.decision as FlagDecision, reason: (v.reason ?? "") as MoveReason,
      note: v.note ?? "", decidedAt: v.decided_at ?? "",
    }));
  return { rows, problems: t.problems };
}

export function serialiseDecisions(rows: readonly DecisionRecord[]): string {
  return writeCsv(DEC_SCHEMA, 1, DEC_HEADER, rows.map((r) => [r.ticker, r.date, r.decision, r.reason, r.note, r.decidedAt]));
}

/** Latest decision per ticker+date wins (decisions are appended, never edited — the history stays in the file). */
export function latestDecisions(rows: readonly DecisionRecord[], ticker: string): Map<IsoDate, DecisionRecord> {
  const out = new Map<IsoDate, DecisionRecord>();
  for (const r of rows) if (r.ticker === ticker) out.set(r.date, r);
  return out;
}

// ---------- import log ----------

const LOG_SCHEMA = "import-log";
const LOG_HEADER = ["imported_at", "kind", "ticker", "file_name", "file_size", "file_modified", "rows_added", "rows_unchanged", "conflicts", "excluded"] as const;

export interface ImportLogEntry {
  importedAt: string;
  kind: "prices" | "dividends" | "fx";
  ticker: string;
  fileName: string;
  fileSize: string;
  fileModified: string;
  rowsAdded: number;
  rowsUnchanged: number;
  conflicts: number;
  excluded: number;
}

export function parseImportLog(text: string): ImportLogEntry[] {
  return readTable(text, LOG_SCHEMA, 1, LOG_HEADER).rows.map(({ values: v }) => ({
    importedAt: v.imported_at ?? "", kind: (v.kind ?? "prices") as ImportLogEntry["kind"], ticker: v.ticker ?? "",
    fileName: v.file_name ?? "", fileSize: v.file_size ?? "", fileModified: v.file_modified ?? "",
    rowsAdded: Number(v.rows_added) || 0, rowsUnchanged: Number(v.rows_unchanged) || 0, conflicts: Number(v.conflicts) || 0, excluded: Number(v.excluded) || 0,
  }));
}

export function serialiseImportLog(rows: readonly ImportLogEntry[]): string {
  return writeCsv(LOG_SCHEMA, 1, LOG_HEADER, rows.map((r) => [
    r.importedAt, r.kind, r.ticker, r.fileName, r.fileSize, r.fileModified, String(r.rowsAdded), String(r.rowsUnchanged), String(r.conflicts), String(r.excluded),
  ]));
}

/** Has this exact file (same name, size and modified time) been imported before? */
export function findPreviousImport(log: readonly ImportLogEntry[], fileName: string, size: string, modified: string): ImportLogEntry | null {
  return [...log].reverse().find((e) => e.fileName === fileName && e.fileSize === size && e.fileModified === modified) ?? null;
}
