/** Thin load/save helpers between the vault folder and the pure core/market store. */
import {
  DECISIONS_FILE,
  IMPORT_LOG_FILE,
  dividendFilePath,
  parseDecisions,
  parseDividendFile,
  parseImportLog,
  parsePriceFile,
  priceFilePath,
  serialiseDecisions,
  serialiseImportLog,
  type DecisionRecord,
  type ImportLogEntry,
  type StoredDividend,
  type StoredPrice,
} from "../../../core/market/store.ts";
import { WATCHLIST_FILE, parseWatchlist, type WatchEntry } from "../../../core/watchlist/watchlist.ts";
import { VaultError, type FolderVault } from "./folder-vault.ts";

/** A vault file that exists but has unreadable lines must not be overwritten blindly. */
function failOnProblems(path: string, problems: { line: number; message: string }[]) {
  if (problems.length > 0) {
    const first = problems.slice(0, 3).map((p) => `line ${p.line}: ${p.message}`).join("; ");
    throw new VaultError(`${path} has ${problems.length} unreadable line(s) (${first}). Fix or restore it from a backup before importing.`);
  }
}

export async function loadWatchlist(vault: FolderVault): Promise<WatchEntry[]> {
  const text = await vault.read(WATCHLIST_FILE);
  if (text === null) return [];
  const r = parseWatchlist(text);
  return r.entries;
}

export async function loadPrices(vault: FolderVault, ticker: string): Promise<StoredPrice[]> {
  const path = priceFilePath(ticker);
  const text = await vault.read(path);
  if (text === null) return [];
  const r = parsePriceFile(text);
  failOnProblems(path, r.problems);
  return r.rows;
}

export async function loadDividends(vault: FolderVault, ticker: string): Promise<StoredDividend[]> {
  const path = dividendFilePath(ticker);
  const text = await vault.read(path);
  if (text === null) return [];
  const r = parseDividendFile(text);
  failOnProblems(path, r.problems);
  return r.rows;
}

export async function loadDecisions(vault: FolderVault): Promise<DecisionRecord[]> {
  const text = await vault.read(DECISIONS_FILE);
  if (text === null) return [];
  const r = parseDecisions(text);
  failOnProblems(DECISIONS_FILE, r.problems);
  return r.rows;
}

export async function appendDecisions(vault: FolderVault, rows: DecisionRecord[]): Promise<void> {
  if (rows.length === 0) return;
  const existing = await loadDecisions(vault);
  await vault.writeAtomic(DECISIONS_FILE, serialiseDecisions([...existing, ...rows]));
}

export async function loadImportLog(vault: FolderVault): Promise<ImportLogEntry[]> {
  const text = await vault.read(IMPORT_LOG_FILE);
  return text === null ? [] : parseImportLog(text);
}

export async function appendImportLog(vault: FolderVault, entry: ImportLogEntry): Promise<void> {
  const existing = await loadImportLog(vault);
  await vault.writeAtomic(IMPORT_LOG_FILE, serialiseImportLog([...existing, entry]));
}
