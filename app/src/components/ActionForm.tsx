import { useState } from "react";
import { ACTION_TYPES, validateAction, type ActionType, type CorporateAction } from "../../../core/market/corporate-actions.ts";
import { nowStamp } from "../clock.ts";

const TYPE_LABEL: Record<ActionType, string> = {
  split: "Share split",
  consolidation: "Share consolidation",
  bonus: "Bonus issue",
  rights: "Rights issue",
  capital_return: "Capital return",
  ticker_change: "Ticker change",
};

const HELP: Record<ActionType, string> = {
  split: "e.g. a 2-for-1 split: 1 share became 2.",
  consolidation: "e.g. 5 shares became 1.",
  bonus: "e.g. 1 bonus share for every 10 held: 10 shares became 11.",
  rights: "e.g. 1 new share for every 5 held: 5 held, 1 new. Needs the issue price.",
  capital_return: "Cash paid back per share, e.g. 2.00. The effective date is the ex-date.",
  ticker_change: "No price effect; recorded for the history.",
};

export { TYPE_LABEL as ACTION_LABEL };

/** Form for recording a corporate action you've confirmed from the company's announcement. */
export function ActionForm({ ticker, suggestDate, onSave, onCancel }: { ticker: string; suggestDate: string; onSave: (a: CorporateAction) => Promise<void>; onCancel: () => void }) {
  const [a, setA] = useState<CorporateAction>({
    ticker, effectiveDate: suggestDate, type: "capital_return", ratioFrom: "", ratioTo: "", amount: "", issuePrice: "",
    confirmedBy: "company_announcement", note: "", recordedAt: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (c: Partial<CorporateAction>) => setA({ ...a, ...c });
  const problems = validateAction(a);
  const ratio = ["split", "consolidation", "bonus", "rights"].includes(a.type);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSave({ ...a, recordedAt: nowStamp() });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="notice form-grid">
      <label>Type
        <select value={a.type} onChange={(e) => set({ type: e.target.value as ActionType })}>
          {ACTION_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
        </select>
      </label>
      <label>Effective (ex-) date
        <input type="date" value={a.effectiveDate} onChange={(e) => set({ effectiveDate: e.target.value })} />
      </label>
      {ratio && (
        <>
          <label>Shares before<input value={a.ratioFrom} onChange={(e) => set({ ratioFrom: e.target.value.trim() })} placeholder="1" /></label>
          <label>{a.type === "rights" ? "New shares" : "Shares after"}<input value={a.ratioTo} onChange={(e) => set({ ratioTo: e.target.value.trim() })} placeholder="2" /></label>
        </>
      )}
      {a.type === "rights" && <label>Issue price<input value={a.issuePrice} onChange={(e) => set({ issuePrice: e.target.value.trim() })} /></label>}
      {a.type === "capital_return" && <label>Amount per share<input value={a.amount} onChange={(e) => set({ amount: e.target.value.trim() })} placeholder="2.00" /></label>}
      <label>Checked against
        <select value={a.confirmedBy} onChange={(e) => set({ confirmedBy: e.target.value })}>
          <option value="company_announcement">Company announcement</option>
          <option value="nzx_record">NZX record</option>
          <option value="aggregator">Website only</option>
        </select>
      </label>
      <label className="wide">Note<input value={a.note} onChange={(e) => set({ note: e.target.value })} placeholder="e.g. announcement title or link" /></label>
      <p className="small muted wide">{HELP[a.type]}</p>
      {problems.length > 0 && <p className="warn small wide">{problems.join(". ")}</p>}
      {error && <p className="error wide">{error}</p>}
      <p className="wide">
        <button className="primary" disabled={busy || problems.length > 0} onClick={() => void save()}>Save corporate action</button>{" "}
        <button disabled={busy} onClick={onCancel}>Cancel</button>
      </p>
    </div>
  );
}
