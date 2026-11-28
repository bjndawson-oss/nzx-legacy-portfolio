# 03 — Data model

All formats are versioned. Any change to columns means a new `schema_version`
and a documented migration in `DECISIONS.md`. Old files are never rewritten silently.

## 1. File conventions (apply to every file)

| Rule | Value |
|---|---|
| Encoding | UTF-8, no BOM, `\n` line endings |
| CSV dialect | RFC 4180: comma separator, `"` quoting when needed, header row required |
| First line of every CSV | `# schema=<name> v<n>` comment line, then the header row |
| Dates | ISO `YYYY-MM-DD` (NZ calendar date of the event) |
| Timestamps | ISO 8601 with offset, e.g. `2026-11-26T19:30:00+13:00` |
| Money | Decimal **string**, `.` decimal point, no thousands separators, no currency symbol, e.g. `1234.50` |
| Currency | ISO 4217 code column (`NZD`, `AUD`, `USD`) — never implied |
| Units (shares) | Decimal string, up to **8** dp (fractional shares) |
| Prices | Decimal string, up to **4** dp (as supplied, not rounded further) |
| Empty value | empty field = **missing** (never `0`) |
| Tickers | Exchange-qualified: `NZX:AIR`, `ASX:CBA`, `US:AAPL`, `FUND:<id>` |
| IDs | ULID strings (sortable by time, unique) |

## 2. Public data (`public-data/`, written by the engine)

### 2.1 `universe.csv` — companies & funds tracked (hand-maintained)

| Column | Example | Notes |
|---|---|---|
| ticker | `NZX:FPH` | stable key; see ticker changes |
| name | Fisher & Paykel Healthcare | |
| type | `equity` / `etf` / `fund` / `other` | only `equity` + exchange `NZX` are scored |
| sector | Health Care | free text, your own grouping |
| currency | NZD | |
| listed_date | 2001-11-26 | optional; if missing, "years listed" uses first price date and says so |
| status | `active` / `suspended` / `delisted` | |
| status_date | | date of last status change |
| sources | `provider-x;manual-csv` | fetch order |
| provider_symbols | `provider-x=FPH.NZ` | per-provider symbol mapping |
| links | `sharesies=…;nzx=…` | outbound links only |

### 2.2 `prices/<TICKER>.csv` — end-of-day prices (raw, not adjusted)

`date, open, high, low, close, volume, currency, source, fetched_at, flag`

- `flag` empty, or `suspicious_jump` / `manual_override`.
- One row per trading date per ticker. If two sources supply the same date, the
  higher-priority source wins and the other is logged in the run report (not stored).
- Non-trading days have **no row**. Rows are never interpolated.

### 2.3 `dividends/<TICKER>.csv` — per-share distributions

`ex_date, pay_date, amount_per_share, currency, imputation_credit_per_share,
supplementary_per_share, kind, source, fetched_at, note`

- `kind`: `ordinary` / `special` / `capital_return` / `pie_distribution`.
- Imputation fields may be missing from providers. They are then empty (missing) and filled
  from manual CSV if you want them.

### 2.4 `corporate-actions.csv` — confirmed corporate actions (public facts)

`id, ticker, kind, effective_date, ratio_from, ratio_to, cash_per_share, new_ticker,
issue_price, note, source, confirmed_at`

| kind | Meaning | Key fields |
|---|---|---|
| `split` | 1 → N shares | ratio_from=1, ratio_to=N |
| `consolidation` | N → 1 | ratio_from=N, ratio_to=1 |
| `bonus` | free shares | ratio_from (held), ratio_to (received) |
| `rights` | right to buy at issue_price | ratio_from:ratio_to, issue_price |
| `ticker_change` | same company, new code | new_ticker |
| `delisting` | removed from exchange | cash_per_share (final payout, may be 0) |
| `capital_return` | cash returned, cost base reduced | cash_per_share |
| `merger` | exchanged for other shares/cash | note + manual ledger entries |

Corporate actions are **always confirmed by you** (FR-1.11). The engine only suggests them.

### 2.5 `fx/<PAIR>.csv` — e.g. `fx/AUDNZD.csv`

`date, rate, source, fetched_at` — `rate` = NZD per 1 unit of foreign currency, up to 6 dp.

### 2.6 `metrics/<YYYY>-W<ww>.json` — weekly raw metric snapshot

```json
{
  "schema": "metrics", "schema_version": 1,
  "as_of": "2026-11-27", "generated_at": "2026-11-27T20:05:00+13:00",
  "engine_version": "0.1.0",
  "companies": {
    "NZX:FPH": {
      "price_date": "2026-11-27", "price_source": "provider-x",
      "metrics": {
        "div_yield_ttm": { "value": "0.0213", "unit": "ratio", "inputs": {"div_sum": "0.4100", "close": "19.2500"} },
        "div_growth_5y": { "value": null, "missing_reason": "fewer_than_6_years_of_dividends" }
      }
    }
  }
}
```

Every metric has `value` (decimal string) **or** `value: null` + `missing_reason`,
plus the `inputs` used, so the working can be shown.

### 2.7 `runs/<YYYY-MM-DD>.json` and `manifest.json`

Run report: start/end time, provider(s) used and request counts, per ticker `status`
(`ok`/`stale`/`failed`/`suspicious`/`skipped_limit`) + `reason`, files changed.
Manifest: latest successful run, file list with SHA-256 checksums, schema versions.

## 3. Private data (your vault, never published)

### 3.1 `ledger.csv` — append-only ledger (the core record)

| Column | Notes |
|---|---|
| id | ULID |
| entry_date | trade/event date (NZ) |
| settle_date | optional |
| kind | see table below |
| ticker | exchange-qualified |
| units | signed decimal: `+` in, `−` out |
| price | per unit, in `currency` |
| gross_amount | units × price, in `currency` |
| fee_amount | brokerage/transaction fee, in `currency` (≥ 0) |
| fx_rate | NZD per 1 `currency`, as applied by Sharesies (if known) |
| nzd_amount | total NZD cash effect (signed: − = money out of your account) |
| currency | |
| imputation_credit | NZD, dividends only |
| rwt_withheld | NZD, dividends only |
| links_to | id of related entry (e.g. DRP buy ↔ dividend; reversal ↔ original) |
| origin | `opening_snapshot` / `manual` / `quick_confirm` / `snapshot_derived` / `import:<adapter>` |
| reason | required for `adjustment` and `reversal` |
| created_at | timestamp when the entry was written |

**Entry kinds**

| kind | Meaning |
|---|---|
| `opening_balance` | units + cost base per holding at the opening date |
| `contribution` | money you put into Sharesies (no ticker) |
| `withdrawal` | money you took out |
| `buy` / `sell` | trades |
| `dividend` | cash dividend received (units = 0) |
| `drp_buy` | shares received from dividend reinvestment, `links_to` the dividend |
| `fee` | standalone fee (e.g. subscription plan), no ticker |
| `corp_action` | applies a confirmed corporate action (`links_to` its id) |
| `transfer_in` / `transfer_out` | shares moved between brokers, with cost base |
| `snapshot_net_change` | derived from snapshots (FR-4.5), clearly marked |
| `reversal` | cancels an earlier entry exactly (`links_to`) |
| `adjustment` | any other correction, with `reason` |

**Rule:** rows are only ever appended. A wrong entry is fixed with a `reversal` plus a
new correct entry. The app shows the corrected view, and "show history" reveals both.

### 3.2 `snapshots.csv` — what Sharesies showed you

`id, snapshot_date, ticker, units, amount_put_in, value_shown, currency, note, created_at`

Used for the opening snapshot, reconciliation (FR-4.4) and snapshot-only mode (FR-4.5).

### 3.3 Derived (never stored as truth; recalculated from ledger + prices)

- **Holding** = replay of ledger for a ticker → units, cost base, average cost,
  realised gain, dividends received.
- **Portfolio valuation** on a date = Σ holding units × price (last close ≤ date) × FX.

These may be cached in `cache/` for speed. They are always rebuildable.

### 3.4 `settings.json` — contribution plan & preferences

```json
{
  "schema": "settings", "schema_version": 1,
  "contribution": { "amount": "100.00", "currency": "NZD", "frequency": "weekly", "weekday": "monday" },
  "plan_mode": "auto_invest_split",
  "targets": [
    { "ticker": "NZX:FNZ", "role": "core", "target_pct": "70.00" },
    { "ticker": "NZX:FPH", "role": "satellite", "target_pct": "10.00" }
  ],
  "min_order": "5.00",
  "fee_model": { "kind": "percent_capped", "percent": "0.00", "min": "0.00", "cap": "0.00" },
  "drift_threshold_pct": "3.00",
  "review_every_weeks": 4,
  "backup": { "warn_after_days": 7 },
  "alerts": { "score_change_threshold": "1.0" }
}
```

(Values are placeholders, not your settings. `04b` lists every field.)

### 3.5 `scoring-config.json`

```json
{
  "schema": "scoring-config", "schema_version": 1,
  "scores": {
    "opportunity": { "min_coverage_pct": "60", "metrics": [
      { "metric": "price_vs_5y_avg", "weight": "3", "normalise": { "method": "linear", "better": "lower", "lo": "0.70", "hi": "1.30" }, "missing": "exclude" }
    ]},
    "risk": { "...": "..." },
    "longevity": { "...": "..." }
  },
  "overall": { "weights": { "opportunity": "1", "risk": "1", "longevity": "1" }, "min_coverage_pct": "67" }
}
```

A **config fingerprint** = first 8 hex chars of the SHA-256 of the canonical JSON, shown next to scores.

### 3.6 `favourites.csv`

`ticker, starred_at, note, alert_threshold_override`

### 3.7 `manual-metrics.csv`

`id, ticker, metric, value, unit, period_end, source_note, entered_at, expires_on`

- E.g. `NZX:FPH, debt_to_equity, 0.35, ratio, 2026-03-31, "Annual report 2026 p.48", …`
- News flags use `metric = news_flag`, value −2…+2, with an `expires_on` date.
- Superseded by appending a newer row (same ticker + metric + later `period_end`). Never edited.

### 3.8 `plans/<date>.json` — saved contribution plans

Inputs (settings snapshot, holdings values with price dates) + outputs (rows with
amounts and reasons) + `core` version. Lets you see exactly what was suggested and why.

### 3.9 `score-log/<YYYY>-W<ww>.json`

For favourites: scores and working as displayed, config fingerprint, metric snapshot
date. Reproduces history even after weights change (FR-3.4).

## 4. Relationships (summary)

```
universe ─┬─< prices            ledger ─< (links_to) ledger
          ├─< dividends         ledger >─ universe (ticker)
          ├─< corporate-actions snapshots >─ universe
          └─< metrics snapshot  favourites / manual-metrics >─ universe
scoring-config + metrics snapshot + manual-metrics ──► scores (computed, logged for favourites)
settings + holdings (from ledger) + prices + FX ──► plan (saved)
```

## 5. Edge cases the model must handle

| Case | How |
|---|---|
| Split / consolidation | `corp_action` ledger entry changes units, cost base unchanged; price history adjusted only for metrics (see `04` §6) |
| DRP | `dividend` entry + `drp_buy` entry linked; cost of DRP shares = reinvested amount |
| Ticker change | `ticker_change` action; `universe` keeps old ticker as `delisted` with `new_ticker`; history joins across the change |
| Delisting | `delisting` action → final `sell` at payout (may be $0) → holding closed, history kept forever |
| Missing price days | no row; valuation uses last close ≤ date, shows its date; stale after N trading days |
| Missing dividend tax fields | stored empty (missing); totals show "incomplete" rather than treating them as 0 |
| Fractional shares | units up to 8 dp; never rounded in the ledger |
| Non-NZD holdings | ledger stores currency + FX applied; valuation uses `fx/` rate for the price date |
| Managed fund | `type=fund`, priced by manual CSV unit prices |
