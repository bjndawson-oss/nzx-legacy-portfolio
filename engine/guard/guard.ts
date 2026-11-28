/**
 * Personal-data guard (docs/02-architecture.md §7, FR-1.13, NFR-3).
 *
 * Pure function: given candidate files (path + first line), returns every file
 * that looks like private vault data and must never be committed to the repo.
 * Checked two ways, so a renamed file is still caught:
 *   1. by name/folder pattern
 *   2. by the "# schema=<name>" header line every vault CSV starts with (docs/03 §1)
 */

export interface CandidateFile {
  /** Repo-relative path using forward slashes, e.g. "public-data/prices/AIR.csv" */
  path: string;
  /** First line of the file, or "" if empty/unreadable/binary */
  firstLine: string;
}

export interface GuardViolation {
  path: string;
  reason: string;
}

const FORBIDDEN_NAME_PATTERNS: ReadonlyArray<{ pattern: RegExp; reason: string }> = [
  { pattern: /\.nzxlp-backup$/i, reason: "vault backup file" },
  { pattern: /(^|\/)vault\.json$/i, reason: "vault index file" },
  { pattern: /\.vault\.json$/i, reason: "vault file" },
  { pattern: /(^|\/)ledger[^/]*\.csv$/i, reason: "ledger (your transactions)" },
  { pattern: /(^|\/)holdings[^/]*\.csv$/i, reason: "holdings" },
  { pattern: /(^|\/)snapshots[^/]*\.csv$/i, reason: "holdings snapshots" },
  { pattern: /(^|\/)favourites[^/]*\.csv$/i, reason: "favourites" },
  { pattern: /(^|\/)manual-metrics[^/]*\.csv$/i, reason: "manual metrics" },
  { pattern: /(^|\/)watchlist[^/]*\.csv$/i, reason: "watchlist (reveals your holdings)" },
  { pattern: /(^|\/)market-decisions[^/]*\.csv$/i, reason: "your decisions on market data" },
  { pattern: /(^|\/)corporate-actions[^/]*\.csv$/i, reason: "your recorded corporate actions (vault file)" },
  { pattern: /(^|\/)import-log[^/]*\.csv$/i, reason: "your import log" },
  { pattern: /(^|\/)Market_Data_Files\//i, reason: "downloaded market data (not ours to publish)" },
  { pattern: /(^|\/)scoring-config[^/]*\.json$/i, reason: "scoring weights" },
  { pattern: /(^|\/)score-log\//i, reason: "score log" },
  { pattern: /(^|\/)NZX-Legacy-Vault\//i, reason: "vault folder" },
  // Market data: provider/site terms forbid redistribution (DECISIONS D-19..D-21).
  { pattern: /(^|\/)samples\//i, reason: "downloaded market data sample (not ours to publish)" },
  { pattern: /(^|\/)market-data\//i, reason: "downloaded market data (not ours to publish)" },
  { pattern: /Historical Data[^/]*\.csv$/i, reason: "investing.com price download (not ours to publish)" },
];

/** Vault CSV schemas (docs/03 §3). Public market-data schemas are not listed. */
const PRIVATE_SCHEMAS = new Set([
  "ledger",
  "snapshots",
  "favourites",
  "manual-metrics",
  "watchlist",
  // Market data kept in the vault: the sources' terms forbid redistribution (D-19..D-21).
  "prices",
  "dividends",
  "market-decisions",
  "corporate-actions",
  "fx",
  "import-log",
]);

const SCHEMA_HEADER = /^﻿?#\s*schema=([a-z0-9-]+)/i;

export function findPersonalData(files: ReadonlyArray<CandidateFile>): GuardViolation[] {
  const violations: GuardViolation[] = [];
  for (const file of files) {
    const path = file.path.replace(/\\/g, "/");
    const byName = FORBIDDEN_NAME_PATTERNS.find((p) => p.pattern.test(path));
    if (byName) {
      violations.push({ path, reason: `name matches ${byName.reason}` });
      continue;
    }
    const schema = SCHEMA_HEADER.exec(file.firstLine)?.[1]?.toLowerCase();
    if (schema !== undefined && PRIVATE_SCHEMAS.has(schema)) {
      violations.push({ path, reason: `contents are a private "${schema}" file` });
    }
  }
  return violations;
}
