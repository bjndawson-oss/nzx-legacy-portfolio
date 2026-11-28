import { useMemo, useState } from "react";
import { crossCheckExDates } from "../../../core/checks/ex-date-crosscheck.ts";
import { looksLikeDividendsCoNz, readDividendsCoNzPaste } from "../../../core/import/dividends-co-nz.ts";
import { readInvestingDividendPaste } from "../../../core/import/investing-dividends.ts";
import {
  DIVIDEND_KINDS,
  dividendFilePath,
  mergeDividends,
  serialiseDividendFile,
  type ConfirmedBy,
  type DividendKind,
  type StoredDividend,
  type StoredPrice,
} from "../../../core/market/store.ts";
import { parseDec } from "../../../core/money/decimal.ts";
import type { WatchEntry } from "../../../core/watchlist/watchlist.ts";
import { nowStamp } from "../clock.ts";
import type { FolderVault } from "../vault/folder-vault.ts";
import { appendImportLog, loadDividends, loadPrices } from "../vault/market-files.ts";

interface Row {
  id: number;
  exDate: string;
  payDate: string;
  amount: string;
  kind: DividendKind | "";
  confirmedBy: ConfirmedBy;
  note: string;
  warnings: string[];
  /** Amount as originally pasted, for split lines */
  originalAmount: string;
  siteType: string;
  currency: string;
  source: string;
  likelyDuplicate: boolean;
}

const CURRENCIES = ["NZD", "AUD", "USD"];

const KIND_LABEL: Record<DividendKind, string> = {
  ordinary: "Ordinary dividend",
  special: "Special dividend",
  capital_return: "Capital return",
  pie_distribution: "PIE / fund distribution",
};
const CONFIRM_LABEL: Record<ConfirmedBy, string> = {
  "": "Not checked",
  company_announcement: "Company announcement",
  nzx_record: "NZX record",
  aggregator: "Website only (e.g. investing.com)",
};

let nextId = 1;

export function DividendImport({ vault, watchlist }: { vault: FolderVault; watchlist: WatchEntry[] }) {
  const [ticker, setTicker] = useState("");
  const [paste, setPaste] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [pasteErrors, setPasteErrors] = useState<string[]>([]);
  const [existing, setExisting] = useState<StoredDividend[]>([]);
  const [prices, setPrices] = useState<StoredPrice[]>([]);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [site, setSite] = useState("");
  const entry = watchlist.find((w) => w.ticker === ticker);

  const read = async () => {
    setMessage(null);
    setBusy(true);
    try {
      const fromDcn = looksLikeDividendsCoNz(paste);
      const r = fromDcn ? readDividendsCoNzPaste(paste) : readInvestingDividendPaste(paste);
      setSite(fromDcn ? "dividends.co.nz" : "investing.com");
      setPasteErrors(r.errors.map((e) => e.message));
      const [ex, pr] = await Promise.all([loadDividends(vault, ticker), loadPrices(vault, ticker)]);
      setExisting(ex);
      setPrices(pr);
      const defaultKind: DividendKind | "" = entry?.kind === "fund" ? "pie_distribution" : "";
      setRows(
        r.drafts.map((d) => ({
          id: nextId++, exDate: d.exDate, payDate: d.payDate, amount: d.amountPerShare,
          kind: d.suggestedKind === "ordinary" ? "ordinary" : defaultKind, confirmedBy: "aggregator", note: d.siteType ? `site type ${d.siteType}` : "",
          warnings: d.warnings, originalAmount: d.amountPerShare, siteType: d.siteType,
          currency: d.currency || entry?.currency || "NZD", source: d.source, likelyDuplicate: d.likelyDuplicate ?? false,
        })),
      );
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const checks = useMemo(() => {
    if (!rows || prices.length === 0) return new Map<number, string>();
    const valid = rows.filter((r) => parseDec(r.amount) !== null);
    const out = crossCheckExDates(valid.map((r) => ({ exDate: r.exDate, amountPerShare: r.amount })), prices);
    return new Map(valid.map((r, i) => [r.id, out[i]?.status === "consistent" ? "" : (out[i]?.message ?? "")]));
  }, [rows, prices]);

  if (!rows) {
    return (
      <div>
        <p className="muted">
          Copy the dividend table from the website and paste it below. The app reads tables from <strong>dividends.co.nz</strong> (Dividend history page)
          and <strong>investing.com</strong> (Dividends tab), and works out which one you pasted.
        </p>
        <p>
          <label>
            Company / fund{" "}
            <select value={ticker} onChange={(e) => setTicker(e.target.value)}>
              <option value="">— choose —</option>
              {watchlist.map((w) => <option key={w.ticker} value={w.ticker}>{w.ticker} {w.name}</option>)}
            </select>
          </label>
        </p>
        <textarea rows={10} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="Paste the dividend table here" />
        <p><button className="primary" disabled={!ticker || paste.trim() === "" || busy} onClick={() => void read()}>Read paste</button></p>
        {message && <p className={message.ok ? "ok" : "error"}>{message.text}</p>}
      </div>
    );
  }

  const update = (id: number, change: Partial<Row>) => setRows(rows.map((r) => (r.id === id ? { ...r, ...change } : r)));
  const split = (row: Row) => {
    const i = rows.findIndex((r) => r.id === row.id);
    const copy: Row = { ...row, id: nextId++, amount: "", kind: "special", warnings: [], likelyDuplicate: false, note: `split from ${row.originalAmount}` };
    setRows([...rows.slice(0, i + 1), copy, ...rows.slice(i + 1)]);
  };
  const remove = (id: number) => setRows(rows.filter((r) => r.id !== id));

  const problems = rows.flatMap((r) => {
    const p: string[] = [];
    const amt = parseDec(r.amount);
    if (amt === null || amt.lte(0)) p.push(`${r.exDate}: amount must be a positive number like 0.24`);
    if (r.kind === "") p.push(`${r.exDate}: choose what kind of payment this is`);
    return p;
  });
  const duplicates = rows.filter((r, i) => rows.some((o, j) => j < i && o.exDate === r.exDate && o.kind === r.kind && r.kind !== ""));
  for (const d of duplicates) problems.push(`${d.exDate}: two rows with the same date and kind — merge them or change one`);

  const fetchedAt = nowStamp();
  const incoming: StoredDividend[] =
    problems.length === 0
      ? rows.map((r) => ({
          exDate: r.exDate, payDate: r.payDate, amountPerShare: r.amount, currency: r.currency, kind: r.kind as DividendKind,
          imputationCreditPerShare: "", source: r.source, confirmedBy: r.confirmedBy, fetchedAt, note: r.note,
        }))
      : [];
  const merge = mergeDividends(existing, incoming);

  const save = async () => {
    setBusy(true);
    try {
      await vault.writeAtomic(dividendFilePath(ticker), serialiseDividendFile(merge.merged));
      await appendImportLog(vault, {
        importedAt: nowStamp(), kind: "dividends", ticker, fileName: "(pasted table)", fileSize: "", fileModified: "",
        rowsAdded: merge.added.length, rowsUnchanged: merge.unchanged, conflicts: merge.conflicts.length, excluded: 0,
      });
      setMessage({ ok: true, text: `${ticker}: added ${merge.added.length} dividend(s), ${merge.unchanged} already stored${merge.conflicts.length ? `, ${merge.conflicts.length} conflict(s) kept as before` : ""}.` });
      setRows(null);
      setPaste("");
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <h3>Review dividends for {ticker} {entry?.name}</h3>
      <p className="small muted">Read as a {site} table: {rows.length} row(s).</p>
      {pasteErrors.length > 0 && <div className="error"><p>Parts of the paste couldn't be read:</p><ul>{pasteErrors.map((e, i) => <li key={i}>{e}</li>)}</ul></div>}
      {prices.length === 0 && <p className="muted">Tip: import this company's price file first, so ex-dates can be checked against price drops.</p>}
      <p className="muted">
        Enter the <strong>cash amount declared per share</strong> (before imputation credits). If the website merged an ordinary and a special
        dividend, use <em>Split</em>. Check unusual amounts against the company's announcement where you can.
      </p>
      <p>
        <button disabled={!rows.some((r) => r.kind === "")} onClick={() => setRows(rows.map((r) => (r.kind === "" ? { ...r, kind: entry?.kind === "fund" ? "pie_distribution" : "ordinary" } : r)))}>
          Set all unconfirmed to {entry?.kind === "fund" ? "PIE / fund distribution" : "Ordinary dividend"}
        </button>{" "}
        {rows.some((r) => r.likelyDuplicate) && (
          <button onClick={() => setRows(rows.filter((r) => !r.likelyDuplicate))}>
            Remove {rows.filter((r) => r.likelyDuplicate).length} likely duplicate(s), keeping the later date of each pair
          </button>
        )}
      </p>
      <table className="grid">
        <thead><tr><th>Ex-date</th><th>Paid</th><th>Amount</th><th>Currency</th><th>Kind</th><th>Checked against</th><th>Notes / warnings</th><th /></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td><input type="date" value={r.exDate} onChange={(e) => update(r.id, { exDate: e.target.value })} /></td>
              <td><input type="date" value={r.payDate} onChange={(e) => update(r.id, { payDate: e.target.value })} /></td>
              <td><input className="amount" value={r.amount} onChange={(e) => update(r.id, { amount: e.target.value.trim() })} /></td>
              <td>
                <select className="short" value={r.currency} onChange={(e) => update(r.id, { currency: e.target.value })}>
                  {[...new Set([...CURRENCIES, r.currency])].map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </td>
              <td>
                <select value={r.kind} onChange={(e) => update(r.id, { kind: e.target.value as DividendKind })} className={r.kind === "" ? "needs" : ""}>
                  <option value="">— confirm —</option>
                  {DIVIDEND_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                </select>
              </td>
              <td>
                <select value={r.confirmedBy} onChange={(e) => update(r.id, { confirmedBy: e.target.value as ConfirmedBy })}>
                  {(Object.keys(CONFIRM_LABEL) as ConfirmedBy[]).map((k) => <option key={k} value={k}>{CONFIRM_LABEL[k]}</option>)}
                </select>
              </td>
              <td className="small">
                <input value={r.note} onChange={(e) => update(r.id, { note: e.target.value })} placeholder="Note" />
                {r.warnings.map((w, i) => <div key={i} className="warn">{w}</div>)}
                {checks.get(r.id) && <div className="warn">Price check: {checks.get(r.id)}</div>}
              </td>
              <td className="nowrap">
                <button className="link-plain" onClick={() => split(r)}>Split</button>{" "}
                <button className="link" onClick={() => remove(r.id)}>Remove</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="summary">
        <li><strong>{merge.added.length}</strong> new · {merge.unchanged} already stored{existing.length ? ` (of ${existing.length} on file)` : ""}</li>
        {merge.conflicts.length > 0 && (
          <li className="warn">
            {merge.conflicts.length} differ from what's stored; stored values are kept:{" "}
            {merge.conflicts.map((c) => `${c.existing.exDate} ${c.existing.kind} (stored ${c.existing.amountPerShare}, new ${c.incoming.amountPerShare})`).join("; ")}
          </li>
        )}
      </ul>
      {problems.length > 0 && <div className="warn"><p>Before saving:</p><ul>{problems.map((p, i) => <li key={i}>{p}</li>)}</ul></div>}
      {message && <p className={message.ok ? "ok" : "error"}>{message.text}</p>}
      <p>
        <button className="primary" disabled={busy || problems.length > 0 || rows.length === 0} onClick={() => void save()}>Save to vault</button>{" "}
        <button disabled={busy} onClick={() => setRows(null)}>Back</button>
      </p>
    </div>
  );
}
