import { useCallback, useEffect, useMemo, useState } from "react";
import { importInvestingPrices, type PriceFlag, type PriceImportResult } from "../../../core/import/investing-prices.ts";
import {
  DROP_FOLDER,
  findPreviousImport,
  latestDecisions,
  matchFileToTicker,
  mergePrices,
  priceFilePath,
  serialisePriceFile,
  type DecisionRecord,
  type FlagDecision,
  type ImportLogEntry,
  type MoveReason,
  type StoredPrice,
} from "../../../core/market/store.ts";
import type { WatchEntry } from "../../../core/watchlist/watchlist.ts";
import { nowStamp } from "../clock.ts";
import type { FolderVault } from "../vault/folder-vault.ts";
import { appendDecisions, appendImportLog, loadDecisions, loadImportLog, loadPrices } from "../vault/market-files.ts";

interface DropFile {
  name: string;
  size: number;
  lastModified: number;
  ticker: string | null;
  previous: ImportLogEntry | null;
}

interface Choice {
  decision: FlagDecision | "";
  reason: MoveReason;
  note: string;
  /** true if this came from an earlier saved decision */
  remembered: boolean;
}

interface Review {
  file: DropFile;
  ticker: string;
  result: PriceImportResult;
  existing: StoredPrice[];
  choices: Record<string, Choice>;
}

const REASONS: { value: MoveReason; label: string }[] = [
  { value: "dividend", label: "Dividend" },
  { value: "capital_return", label: "Capital return" },
  { value: "split", label: "Split / consolidation" },
  { value: "real_move", label: "Real price move" },
  { value: "bad_data", label: "Bad data" },
  { value: "unknown", label: "Not sure yet" },
];

/** Flags that must get an explicit decision before saving. */
const needsDecision = (f: PriceFlag) => f.kind === "large_move" || f.kind === "likely_bad_data";

export function PriceImport({ vault, watchlist }: { vault: FolderVault; watchlist: WatchEntry[] }) {
  const [files, setFiles] = useState<DropFile[] | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const tickers = useMemo(() => watchlist.map((w) => w.ticker), [watchlist]);

  const refresh = useCallback(async () => {
    try {
      const [listing, log] = await Promise.all([vault.listFiles(DROP_FOLDER), loadImportLog(vault)]);
      setFiles(
        listing
          .filter((f) => /\.csv$/i.test(f.name))
          .map((f) => ({ ...f, ticker: matchFileToTicker(f.name, tickers), previous: findPreviousImport(log, f.name, String(f.size), String(f.lastModified)) })),
      );
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    }
  }, [vault, tickers]);

  useEffect(() => void refresh(), [refresh]);

  const startReview = async (file: DropFile, ticker: string) => {
    setBusy(true);
    setMessage(null);
    try {
      const text = await vault.read(`${DROP_FOLDER}/${file.name}`);
      if (text === null) throw new Error(`${file.name} has disappeared from ${DROP_FOLDER}.`);
      const [result, existing, decisions] = await Promise.all([Promise.resolve(importInvestingPrices(text)), loadPrices(vault, ticker), loadDecisions(vault)]);
      const saved = latestDecisions(decisions, ticker);
      const choices: Record<string, Choice> = {};
      for (const f of result.flags) {
        const prev = saved.get(f.date);
        choices[f.date] = prev
          ? { decision: prev.decision, reason: prev.reason, note: prev.note, remembered: true }
          : { decision: needsDecision(f) ? "" : "keep", reason: f.kind === "likely_bad_data" ? "bad_data" : "", note: "", remembered: false };
      }
      setReview({ file, ticker, result, existing, choices });
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  if (files === null) return <p className="muted">Looking in {DROP_FOLDER}…</p>;

  if (review) return <ReviewPanel review={review} setReview={setReview} vault={vault} busy={busy} setBusy={setBusy} onDone={(text) => { setReview(null); setMessage({ ok: true, text }); void refresh(); }} />;

  return (
    <div>
      <p className="muted">
        Save investing.com “Historical Data” downloads into <code>{vault.name}\{DROP_FOLDER}</code>. Files are matched to your watchlist by name.{" "}
        <button className="link-plain" onClick={() => void refresh()}>Refresh list</button>
      </p>
      {message && <p className={message.ok ? "ok" : "error"}>{message.text}</p>}
      <table className="grid">
        <thead>
          <tr><th>File</th><th>Ticker</th><th>Status</th><th /></tr>
        </thead>
        <tbody>
          {files.map((f) => (
            <FileRow key={f.name} file={f} tickers={tickers} busy={busy} onReview={(t) => void startReview(f, t)} />
          ))}
          {files.length === 0 && (
            <tr><td colSpan={4} className="muted">No CSV files in {DROP_FOLDER} yet.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function FileRow({ file, tickers, busy, onReview }: { file: DropFile; tickers: string[]; busy: boolean; onReview: (ticker: string) => void }) {
  const [ticker, setTicker] = useState(file.ticker ?? "");
  return (
    <tr>
      <td>{file.name}<div className="small muted">{(file.size / 1024).toFixed(0)} KB · saved {new Date(file.lastModified).toLocaleDateString()}</div></td>
      <td>
        <select value={ticker} onChange={(e) => setTicker(e.target.value)}>
          <option value="">— choose —</option>
          {tickers.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </td>
      <td>{file.previous ? <span className="ok">Imported {file.previous.importedAt.slice(0, 10)} (+{file.previous.rowsAdded} days)</span> : <span className="warn">Not imported yet</span>}</td>
      <td><button className="primary" disabled={!ticker || busy} onClick={() => onReview(ticker)}>Review</button></td>
    </tr>
  );
}

function ReviewPanel({ review, setReview, vault, busy, setBusy, onDone }: {
  review: Review;
  setReview: (r: Review | null) => void;
  vault: FolderVault;
  busy: boolean;
  setBusy: (b: boolean) => void;
  onDone: (message: string) => void;
}) {
  const { result, existing, choices, ticker, file } = review;
  const [error, setError] = useState<string | null>(null);
  const [showDropped, setShowDropped] = useState(false);

  const excluded = new Set(Object.entries(choices).filter(([, c]) => c.decision === "exclude").map(([d]) => d));
  const fetchedAt = useMemo(() => nowStamp(), []);
  const incoming: StoredPrice[] = result.rows
    .filter((r) => !excluded.has(r.date))
    .map((r) => {
      const c = choices[r.date];
      const flag = c && c.decision === "keep" && result.flags.some((f) => f.date === r.date) ? `kept: ${c.reason || "flag reviewed"}` : "";
      return { ...r, currency: "NZD", fetchedAt, flag };
    });
  const merge = mergePrices(existing, incoming);
  const undecided = result.flags.filter((f) => needsDecision(f) && !choices[f.date]?.decision);
  const droppedCounts = result.dropped.reduce<Record<string, number>>((acc, d) => ({ ...acc, [d.reason]: (acc[d.reason] ?? 0) + 1 }), {});
  const first = result.rows[0]?.date;
  const last = result.rows.at(-1)?.date;

  const setChoice = (date: string, change: Partial<Choice>) =>
    setReview({ ...review, choices: { ...choices, [date]: { ...(choices[date] as Choice), ...change, remembered: false } } });

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await vault.writeAtomic(priceFilePath(ticker), serialisePriceFile(merge.merged));
      const decidedAt = nowStamp();
      const newDecisions: DecisionRecord[] = result.flags
        .filter((f) => !choices[f.date]?.remembered && choices[f.date]?.decision)
        .map((f) => {
          const c = choices[f.date] as Choice;
          return { ticker, date: f.date, decision: c.decision as FlagDecision, reason: c.reason, note: c.note, decidedAt };
        });
      await appendDecisions(vault, newDecisions);
      await appendImportLog(vault, {
        importedAt: decidedAt, kind: "prices", ticker, fileName: file.name, fileSize: String(file.size), fileModified: String(file.lastModified),
        rowsAdded: merge.added.length, rowsUnchanged: merge.unchanged, conflicts: merge.conflicts.length, excluded: excluded.size,
      });
      onDone(`${ticker}: added ${merge.added.length} new day(s), ${merge.unchanged} already stored${merge.conflicts.length ? `, ${merge.conflicts.length} conflict(s) kept as before` : ""}. Saved to ${vault.name}\\${priceFilePath(ticker).replace("/", "\\")}.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <h3>Review {file.name} → {ticker}</h3>
      {result.errors.length > 0 && (
        <div className="error">
          <p>{result.errors.length} line(s) couldn't be read and will not be imported:</p>
          <ul>{result.errors.slice(0, 20).map((e, i) => <li key={i}>Line {e.line}: {e.message}</li>)}</ul>
        </div>
      )}
      <ul className="summary">
        <li><strong>{result.rows.length}</strong> trading days read{first ? ` (${first} to ${last})` : ""}</li>
        <li>
          <strong>{result.dropped.length}</strong> rows removed: {Object.entries(droppedCounts).map(([k, n]) => `${n} ${k.replace("_", " ")}`).join(", ") || "none"}{" "}
          {result.dropped.length > 0 && <button className="link-plain" onClick={() => setShowDropped(!showDropped)}>{showDropped ? "hide" : "show"}</button>}
        </li>
        <li><strong>{merge.added.length}</strong> new days will be added · {merge.unchanged} already stored · {excluded.size} excluded by you</li>
        {merge.conflicts.length > 0 && (
          <li className="warn">
            {merge.conflicts.length} day(s) differ from what's already stored. The stored values are kept: {merge.conflicts.slice(0, 5).map((c) => `${c.date} (stored ${c.existing.close}, file ${c.incoming.close})`).join("; ")}
            {merge.conflicts.length > 5 ? "…" : ""}
          </li>
        )}
      </ul>
      {showDropped && (
        <table className="grid small">
          <tbody>{result.dropped.map((d) => <tr key={`${d.line}`}><td>Line {d.line}</td><td>{d.date}</td><td>{d.reason}</td><td>{d.detail}</td></tr>)}</tbody>
        </table>
      )}

      {result.flags.length > 0 && (
        <>
          <h4>Please review ({result.flags.length})</h4>
          <table className="grid">
            <thead><tr><th>Date</th><th>What was found</th><th>Your decision</th></tr></thead>
            <tbody>
              {result.flags.map((f) => {
                const c = choices[f.date] as Choice;
                return (
                  <tr key={f.date + f.kind}>
                    <td className="mono">{f.date}</td>
                    <td>{f.detail}{c.remembered && <div className="small muted">Using your earlier decision.</div>}</td>
                    <td className="decision">
                      <select value={c.decision} onChange={(e) => setChoice(f.date, { decision: e.target.value as FlagDecision })}>
                        <option value="">— decide —</option>
                        <option value="keep">Keep this day</option>
                        <option value="exclude">Exclude this day</option>
                      </select>
                      {f.kind === "large_move" && c.decision === "keep" && (
                        <select value={c.reason} onChange={(e) => setChoice(f.date, { reason: e.target.value as MoveReason })}>
                          <option value="">— why? —</option>
                          {REASONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                        </select>
                      )}
                      <input placeholder="Note (optional)" value={c.note} onChange={(e) => setChoice(f.date, { note: e.target.value })} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}

      {undecided.length > 0 && <p className="warn">Decide the {undecided.length} highlighted item(s) above before saving.</p>}
      {error && <p className="error">{error}</p>}
      <p>
        <button className="primary" disabled={busy || undecided.length > 0 || result.rows.length === 0} onClick={() => void save()}>
          Save to vault
        </button>{" "}
        <button disabled={busy} onClick={() => setReview(null)}>Cancel</button>
      </p>
    </div>
  );
}
