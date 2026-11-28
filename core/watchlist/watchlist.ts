/**
 * Watchlist: the companies and funds you track (DECISIONS D-20, D-23).
 * PRIVATE — lives only in the vault as watchlist.csv, never in the repo.
 *
 * File format (docs/03-data-model.md §1 conventions):
 *   # schema=watchlist v1
 *   ticker,name,kind,currency,listed_date,status,notes
 *   NZX:ABC,Example Ltd,company,NZD,2001-05-01,active,
 *
 * Only companies listed on the NZX are scored; funds/ETFs and non-NZX holdings are tracked only (D-05).
 */
import { parseCsv } from "../csv/parse.ts";
import { readSchemaLine, writeCsv } from "../csv/write.ts";

export const WATCHLIST_FILE = "watchlist.csv";
const SCHEMA = "watchlist";
const VERSION = 1;
const HEADER = ["ticker", "name", "kind", "currency", "listed_date", "status", "notes"] as const;

export type WatchKind = "company" | "fund";
export type WatchStatus = "active" | "suspended" | "delisted";

export interface WatchEntry {
  /** Exchange-qualified, e.g. "NZX:ABC" */
  ticker: string;
  name: string;
  kind: WatchKind;
  currency: string;
  /** ISO date or "" if unknown */
  listedDate: string;
  status: WatchStatus;
  notes: string;
}

export interface WatchlistProblem {
  line?: number;
  ticker?: string;
  message: string;
}

const EXCHANGES = ["NZX", "ASX", "US", "FUND"];
const TICKER = /^(NZX|ASX|US|FUND):[A-Z0-9.]{1,12}$/;

/** "gne" → "NZX:GNE"; "asx:cba" → "ASX:CBA". Returns null if it can't be a ticker. */
export function normaliseTicker(raw: string, defaultExchange = "NZX"): string | null {
  const t = raw.trim().toUpperCase().replace(/\.NZ$/, "");
  if (t === "") return null;
  const full = t.includes(":") ? t : `${defaultExchange}:${t}`;
  return TICKER.test(full) ? full : null;
}

/** Whether this entry gets Opportunity/Risk/Longevity scores. */
export function isScored(entry: WatchEntry): boolean {
  return entry.kind === "company" && entry.ticker.startsWith("NZX:") && entry.status === "active";
}

/** Reads a list typed or pasted by the user: "GNE, TWF FSF\nANZ" → tickers. Bad items are reported. */
export function parseTickerList(text: string): { tickers: string[]; problems: WatchlistProblem[] } {
  const tickers: string[] = [];
  const problems: WatchlistProblem[] = [];
  for (const item of text.split(/[\s,;]+/).filter((s) => s !== "")) {
    const t = normaliseTicker(item);
    if (t === null) problems.push({ message: `"${item}" doesn't look like a ticker` });
    else if (!tickers.includes(t)) tickers.push(t);
  }
  return { tickers, problems };
}

export function validateEntry(e: WatchEntry): string[] {
  const issues: string[] = [];
  if (!TICKER.test(e.ticker)) issues.push(`ticker "${e.ticker}" must look like NZX:ABC (exchanges: ${EXCHANGES.join(", ")})`);
  if (e.kind !== "company" && e.kind !== "fund") issues.push(`kind must be "company" or "fund"`);
  if (!/^[A-Z]{3}$/.test(e.currency)) issues.push(`currency "${e.currency}" must be a 3-letter code like NZD`);
  if (e.listedDate !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(e.listedDate)) issues.push(`listed_date must be YYYY-MM-DD or blank`);
  if (!["active", "suspended", "delisted"].includes(e.status)) issues.push(`status must be active, suspended or delisted`);
  return issues;
}

export function newEntry(ticker: string, kind: WatchKind = "company"): WatchEntry {
  return { ticker, name: "", kind, currency: ticker.startsWith("US:") ? "USD" : ticker.startsWith("ASX:") ? "AUD" : "NZD", listedDate: "", status: "active", notes: "" };
}

export function parseWatchlist(text: string): { entries: WatchEntry[]; problems: WatchlistProblem[] } {
  const problems: WatchlistProblem[] = [];
  const head = readSchemaLine(text);
  if (!head || head.schema !== SCHEMA) {
    return { entries: [], problems: [{ line: 1, message: `Not a watchlist file (expected first line "# schema=${SCHEMA} v${VERSION}")` }] };
  }
  if (head.version > VERSION) {
    return { entries: [], problems: [{ line: 1, message: `Watchlist file is version ${head.version}; this app reads up to v${VERSION}` }] };
  }
  const csv = parseCsv(head.rest);
  problems.push(...csv.errors.map((e) => ({ line: e.line + 1, message: e.message })));
  const [header, ...rows] = csv.rows;
  if (!header || HEADER.some((h, i) => header.fields[i]?.trim() !== h)) {
    return { entries: [], problems: [...problems, { line: 2, message: `Header must be: ${HEADER.join(",")}` }] };
  }

  const entries: WatchEntry[] = [];
  for (const { line, fields } of rows) {
    const [ticker = "", name = "", kind = "", currency = "", listedDate = "", status = "", notes = ""] = fields.map((f) => f.trim());
    const entry: WatchEntry = { ticker, name, kind: kind as WatchKind, currency, listedDate, status: (status || "active") as WatchStatus, notes };
    const issues = validateEntry(entry);
    if (entries.some((x) => x.ticker === ticker)) issues.push(`${ticker} is listed more than once`);
    if (issues.length > 0) {
      problems.push(...issues.map((message) => ({ line: line + 1, ticker, message })));
      continue;
    }
    entries.push(entry);
  }
  return { entries, problems };
}

/** Sorted companies first, then funds, then by ticker — so the file diffs cleanly. */
export function serialiseWatchlist(entries: readonly WatchEntry[]): string {
  const sorted = [...entries].sort((a, b) => (a.kind === b.kind ? a.ticker.localeCompare(b.ticker) : a.kind === "company" ? -1 : 1));
  return writeCsv(SCHEMA, VERSION, HEADER, sorted.map((e) => [e.ticker, e.name, e.kind, e.currency, e.listedDate, e.status, e.notes]));
}
