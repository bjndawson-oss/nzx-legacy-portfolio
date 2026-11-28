import { useEffect, useState } from "react";
import { addDays } from "../../../core/dates.ts";
import { frankfurterUrl, mergeFx, parseFrankfurter, type FxRow } from "../../../core/market/fx.ts";
import { nowStamp, today } from "../clock.ts";
import { loadVaultData, neededFxPairs, showDate, type FxNeed } from "../analysis.ts";
import type { FolderVault } from "../vault/folder-vault.ts";
import { appendImportLog, loadFx, saveFx } from "../vault/market-files.ts";

interface PairState {
  need: FxNeed;
  stored: FxRow[];
}

/** Which dates to ask for: from just before the earliest dividend (or after what's stored) up to yesterday. */
function plan(p: PairState): { from: string; to: string } | null {
  const to = addDays(today(), -1); // today's rate can still change
  const wanted = addDays(p.need.from, -10);
  const first = p.stored[0]?.date;
  const last = p.stored.at(-1)?.date;
  const from = !first || first > wanted ? wanted : addDays(last as string, 1);
  return from > to ? null : { from, to };
}

export function FxImport({ vault }: { vault: FolderVault }) {
  const [pairs, setPairs] = useState<PairState[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<{ ok: boolean; text: string }[]>([]);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    void (async () => {
      try {
        const data = await loadVaultData(vault);
        const needs = neededFxPairs(data.tickers);
        setPairs(await Promise.all(needs.map(async (need) => ({ need, stored: await loadFx(vault, need.base, need.quote) }))));
      } catch (e) {
        setError((e as Error).message);
      }
    })();
  }, [vault, reload]);

  if (error) return <p className="error">{error}</p>;
  if (!pairs) return <p>Checking which exchange rates you need…</p>;

  const update = async () => {
    setBusy(true);
    const out: { ok: boolean; text: string }[] = [];
    for (const p of pairs) {
      const pair = `${p.need.base}→${p.need.quote}`;
      const range = plan(p);
      if (!range) {
        out.push({ ok: true, text: `${pair}: already up to date.` });
        continue;
      }
      try {
        let res: Response;
        try {
          res = await fetch(frankfurterUrl(p.need.base, p.need.quote, range.from, range.to));
        } catch {
          throw new Error("couldn't reach Frankfurter. Check the internet connection (a work network may block it) and try again.");
        }
        if (!res.ok) throw new Error(`Frankfurter replied with error ${res.status}. Try again later.`);
        const fetchedAt = nowStamp();
        const parsed = parseFrankfurter(await res.json(), p.need.base, p.need.quote, fetchedAt);
        if (parsed.problems.length) throw new Error(`the reply had ${parsed.problems.length} unexpected entr${parsed.problems.length === 1 ? "y" : "ies"} (${parsed.problems[0]}). Nothing was saved.`);
        if (parsed.rows.length === 0) throw new Error(`no rates came back for ${range.from} to ${range.to}. Nothing was saved.`);
        const merge = mergeFx(p.stored, parsed.rows);
        await saveFx(vault, p.need.base, p.need.quote, merge.merged);
        await appendImportLog(vault, {
          importedAt: fetchedAt, kind: "fx", ticker: `${p.need.base}-${p.need.quote}`, fileName: "frankfurter.dev", fileSize: "", fileModified: "",
          rowsAdded: merge.added, rowsUnchanged: merge.unchanged, conflicts: merge.conflicts.length, excluded: 0,
        });
        out.push({
          ok: true,
          text: `${pair}: added ${merge.added} day(s), ${showDate(range.from)} to ${showDate(range.to)}${merge.conflicts.length ? `. ${merge.conflicts.length} stored rate(s) differ from Frankfurter's and were kept as they were (e.g. ${merge.conflicts[0]!.date}: stored ${merge.conflicts[0]!.existing}, new ${merge.conflicts[0]!.incoming})` : ""}.`,
        });
      } catch (e) {
        out.push({ ok: false, text: `${pair}: ${(e as Error).message}` });
      }
    }
    setMessages(out);
    setBusy(false);
    setReload((n) => n + 1);
  };

  return (
    <div>
      <p className="muted">
        Some of your dividends are paid in a different currency from the share price (for example ANZ: dividends in AUD, price in NZD).
        To work out yield and total return, each dividend is converted at the exchange rate on its ex-date. Rates come from{" "}
        <strong>Frankfurter</strong> (free, open data) and are saved in your vault, so this only needs an internet connection when you update.
      </p>
      {pairs.length === 0 ? (
        <p className="ok">No exchange rates needed: all stored dividends are in the same currency as their share price.</p>
      ) : (
        <>
          <table className="grid">
            <thead><tr><th>Rate</th><th>Needed for</th><th>Needed from</th><th>Stored</th><th>Status</th></tr></thead>
            <tbody>
              {pairs.map((p) => {
                const range = plan(p);
                return (
                  <tr key={p.need.base + p.need.quote}>
                    <td className="mono">1 {p.need.base} → {p.need.quote}</td>
                    <td>{p.need.tickers.join(", ")}</td>
                    <td>{showDate(p.need.from)}</td>
                    <td>{p.stored.length ? `${p.stored.length} days, ${showDate(p.stored[0]!.date)} to ${showDate(p.stored.at(-1)!.date)} (latest ${p.stored.at(-1)!.rate})` : "none yet"}</td>
                    <td className={range ? "warn" : "ok"}>{range ? `needs ${showDate(range.from)} onwards` : "up to date"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p><button className="primary" disabled={busy} onClick={() => void update()}>{busy ? "Updating…" : "Update exchange rates"}</button></p>
        </>
      )}
      {messages.map((m, i) => <p key={i} className={m.ok ? "ok" : "error"}>{m.text}</p>)}
      <p className="small muted">Saved as fx/&lt;FROM&gt;-&lt;TO&gt;.csv in {vault.name}. Stored rates are never overwritten; differences are reported.</p>
    </div>
  );
}
