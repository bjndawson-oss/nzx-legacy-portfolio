import { useEffect, useState } from "react";
import {
  WATCHLIST_FILE,
  isScored,
  newEntry,
  parseTickerList,
  parseWatchlist,
  serialiseWatchlist,
  validateEntry,
  type WatchEntry,
  type WatchKind,
  type WatchlistProblem,
  type WatchStatus,
} from "../../../core/watchlist/watchlist.ts";
import type { FolderVault } from "../vault/folder-vault.ts";

export function WatchlistPage({ vault }: { vault: FolderVault }) {
  const [entries, setEntries] = useState<WatchEntry[] | null>(null);
  const [fileProblems, setFileProblems] = useState<WatchlistProblem[]>([]);
  const [paste, setPaste] = useState("");
  const [pasteProblems, setPasteProblems] = useState<string[]>([]);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    void vault
      .read(WATCHLIST_FILE)
      .then((text) => {
        if (text === null) return setEntries([]);
        const r = parseWatchlist(text);
        setEntries(r.entries);
        setFileProblems(r.problems);
      })
      .catch((e: Error) => setStatus({ ok: false, text: `Couldn't read ${WATCHLIST_FILE}: ${e.message}` }));
  }, [vault]);

  if (entries === null) return <section className="card">Loading…</section>;

  const update = (ticker: string, change: Partial<WatchEntry>) => {
    setEntries(entries.map((e) => (e.ticker === ticker ? { ...e, ...change } : e)));
    setDirty(true);
  };
  const remove = (ticker: string) => {
    if (!confirm(`Remove ${ticker} from your watchlist? (Its downloaded data files are not deleted.)`)) return;
    setEntries(entries.filter((e) => e.ticker !== ticker));
    setDirty(true);
  };
  const add = () => {
    const r = parseTickerList(paste);
    const fresh = r.tickers.filter((t) => !entries.some((e) => e.ticker === t));
    setEntries([...entries, ...fresh.map((t) => newEntry(t))]);
    setPasteProblems([...r.problems.map((p) => p.message), ...r.tickers.filter((t) => !fresh.includes(t)).map((t) => `${t} is already on the list`)]);
    if (fresh.length) setDirty(true);
    setPaste("");
  };

  const invalid = entries.flatMap((e) => validateEntry(e).map((m) => `${e.ticker}: ${m}`));
  const save = async () => {
    try {
      await vault.writeAtomic(WATCHLIST_FILE, serialiseWatchlist(entries));
      setDirty(false);
      setFileProblems([]);
      setStatus({ ok: true, text: `Saved ${entries.length} entries to ${vault.name}\\${WATCHLIST_FILE} at ${new Date().toLocaleTimeString()}.` });
    } catch (e) {
      setStatus({ ok: false, text: (e as Error).message });
    }
  };

  const scored = entries.filter(isScored).length;

  return (
    <section className="card">
      <h2>Watchlist</h2>
      <p className="muted">
        {entries.length} tracked · <strong>{scored}</strong> scored (active NZX companies) · {entries.length - scored} tracked only
        (funds/ETFs, non-NZX). Private: saved only in your vault.
      </p>

      {fileProblems.length > 0 && (
        <div className="error">
          <p>Some lines in {WATCHLIST_FILE} couldn't be read and are not shown. Saving will drop them:</p>
          <ul>
            {fileProblems.map((p, i) => (
              <li key={i}>
                {p.line ? `Line ${p.line}: ` : ""}
                {p.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      <table className="grid">
        <thead>
          <tr>
            <th>Ticker</th>
            <th>Name</th>
            <th>Kind</th>
            <th>Scored?</th>
            <th>Currency</th>
            <th>Listed since</th>
            <th>Status</th>
            <th>Notes</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.ticker}>
              <td className="mono">{e.ticker}</td>
              <td>
                <input value={e.name} onChange={(ev) => update(e.ticker, { name: ev.target.value })} placeholder="Company or fund name" />
              </td>
              <td>
                <select value={e.kind} onChange={(ev) => update(e.ticker, { kind: ev.target.value as WatchKind })}>
                  <option value="company">Company</option>
                  <option value="fund">Fund / ETF</option>
                </select>
              </td>
              <td>{isScored(e) ? "Yes" : "No"}</td>
              <td>
                <input className="short" value={e.currency} onChange={(ev) => update(e.ticker, { currency: ev.target.value.toUpperCase() })} />
              </td>
              <td>
                <input type="date" value={e.listedDate} onChange={(ev) => update(e.ticker, { listedDate: ev.target.value })} />
              </td>
              <td>
                <select value={e.status} onChange={(ev) => update(e.ticker, { status: ev.target.value as WatchStatus })}>
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                  <option value="delisted">Delisted</option>
                </select>
              </td>
              <td>
                <input value={e.notes} onChange={(ev) => update(e.ticker, { notes: ev.target.value })} />
              </td>
              <td>
                <button className="link" onClick={() => remove(e.ticker)} aria-label={`Remove ${e.ticker}`}>
                  Remove
                </button>
              </td>
            </tr>
          ))}
          {entries.length === 0 && (
            <tr>
              <td colSpan={9} className="muted">
                No entries yet. Add tickers below.
              </td>
            </tr>
          )}
        </tbody>
      </table>

      <div className="add-row">
        <label htmlFor="paste">Add tickers (e.g. “GNE, FSF” — NZX assumed; use ASX:XXX or US:XXX for others)</label>
        <div>
          <input id="paste" value={paste} onChange={(e) => setPaste(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
          <button onClick={add} disabled={paste.trim() === ""}>
            Add
          </button>
        </div>
        {pasteProblems.length > 0 && <p className="warn">{pasteProblems.join(" · ")}</p>}
      </div>

      {invalid.length > 0 && <p className="error">Fix before saving: {invalid.join(" · ")}</p>}
      <p>
        <button className="primary" disabled={!dirty || invalid.length > 0} onClick={() => void save()}>
          Save watchlist
        </button>{" "}
        {dirty && <span className="warn">Unsaved changes</span>}
      </p>
      {status && <p className={status.ok ? "ok" : "error"}>{status.text}</p>}
    </section>
  );
}
