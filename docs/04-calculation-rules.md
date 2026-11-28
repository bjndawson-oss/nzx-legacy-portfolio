# 04 — Calculation rules

Every rule here is meant to be **tested exactly**. Worked examples are test cases
(IDs in brackets, e.g. **[T-COST-1]**). If code and this document disagree, the
document wins until it is deliberately changed (log the change in `DECISIONS.md`).

---

## 1. Numbers and precision

| Kind | Type | Stored precision | Notes |
|---|---|---|---|
| Money (cash amounts, cost base, fees, values) | decimal | 2 dp (cents) when *stored as a result* | inputs stored as entered |
| Prices | decimal | as supplied, ≤ 4 dp | never rounded by the app |
| Units | decimal | as supplied, ≤ 8 dp | never rounded by the app |
| FX rates | decimal | ≤ 6 dp | |
| Per-share dividends | decimal | ≤ 6 dp | |
| Percentages (weights, targets) | decimal | 2 dp | |
| Statistics (volatility, drawdown, XIRR rate) | float64 allowed | result stored as decimal string, 6 dp | not money; see §1.2 |
| Normalised metric / scores | decimal | full precision internally, shown 1 dp | |

### 1.1 Decimal arithmetic

- Library: `decimal.js`, precision 34 significant digits, default rounding `ROUND_HALF_UP`.
- **Never** convert money to a JavaScript `number`. Parsing and printing go through
  `core/money` only. A lint rule bans `parseFloat`/`Number()` in `core/money`, `ledger`, `allocation`, `valuation`.
- Intermediate results are **not rounded**. Rounding happens only at the named points (§2).

### 1.2 Where float64 is allowed

Square roots, logarithms and powers in statistics (volatility, drawdown, CAGR,
XIRR, TWR annualising). The result is converted to a decimal string rounded to
6 dp **half-up** immediately, and the calculation order is fixed so reruns give identical output.

## 2. Rounding points (the only places rounding happens)

| # | What | Rule |
|---|---|---|
| R1 | Calculated cash amounts (fees, plan amounts, cost removed on a sale) | round to cents, half-up |
| R2 | Holding value in NZD (`units × price × fx`) | round to cents, half-up, **per holding**; portfolio total = sum of rounded holding values (so the rows add up) |
| R3 | Plan amounts | cents with largest-remainder (§9.4) so the total is exact |
| R4 | Auto-invest split | whole % (configurable dp) with largest-remainder so the total is exactly 100 |
| R5 | Display of scores | 1 dp half-up (ranking uses the unrounded value) |
| R6 | Display of average cost | 4 dp half-up |
| R7 | Statistics | 6 dp half-up on conversion from float |

Half-up means away from zero on .5: `2.345 → 2.35`, `−2.345 → −2.35`.

## 3. Fees

- **Ledger:** the fee is what Sharesies actually charged, as entered. It is never recalculated.
- **Planning only** (estimates): `fee_model` from settings:
  - `none`: fee = 0 (e.g. covered by a Sharesies plan).
  - `percent_capped`, with fee **included in** the order amount `A` (you spend `A`; fee comes out of it):
    `F_raw = A − A / (1 + p/100)`, then `F = round2(clamp(F_raw, min, cap))`, invested `I = A − F`.
- Fee terms are entered by you from Sharesies' current fee page. Defaults are 0.
- **[T-FEE-1]** `A = 100.00, p = 0.5, min = 0, cap = 5.00` → `F_raw = 0.497512…` → `F = 0.50`, `I = 99.50`.
- **[T-FEE-2]** Same with `cap = 0.30` → `F = 0.30`, `I = 99.70`.

## 4. Cost base — average cost method

State per holding: `units`, `cost` (NZD). `avg_cost = cost / units` (display only, R6).

| Event | units | cost | Realised gain |
|---|---|---|---|
| `opening_balance` | = snapshot units | = Sharesies "amount put in" (NZD) | — |
| `buy` | + u | + (gross + fee) in NZD | — |
| `drp_buy` | + u | + reinvested amount (NZD) | — |
| `transfer_in` | + u | + stated cost base | — |
| `sell` (u units) | − u | − `removed = round2(cost × u / units_before)` (R1); if selling **all** units, `removed = cost` exactly | proceeds − fee − removed |
| `capital_return` (c per share) | unchanged | − min(cost, c × units) | any excess over cost |
| `split`/`consolidation`/`bonus` | × to/from | unchanged | — |
| `delisting` with payout c | → 0 (as a sell at c) | → 0 | c × units − cost (may be a full loss) |

- Non-NZD trades: cost in NZD = `nzd_amount` as charged by Sharesies (includes their FX).
  If not known, `(gross + fee) × fx_rate` from the entry, flagged "FX estimated".
- **[T-COST-1]** Buy 10 @ 5.00 fee 0.25 → cost 50.25. Buy 5 @ 6.00 fee 0.15 → units 15,
  cost 80.40, avg 5.3600. Sell 6 @ 7.00 fee 0.21 → removed = 80.40 × 6/15 = 32.16,
  proceeds net 41.79, **realised gain 9.63**; remaining units 9, cost 48.24, avg 5.3600.
- **[T-COST-2]** Sell remaining 9 → removed = 48.24 exactly; units 0, cost 0.00.
- **[T-COST-3]** 2-for-1 split on 9 units, cost 48.24 → 18 units, cost 48.24, avg 2.6800.
- **[T-COST-4]** Delisting with payout 0 on 18 units, cost 48.24 → realised −48.24, holding closed and kept in history.

## 5. Dividends and imputation credits (NZ)

For each received dividend, store (from Sharesies) cash received, RWT withheld and
imputation credit, all NZD.

```
declared  = cash_received + rwt_withheld          (dividend before tax withheld)
gross     = declared + imputation_credit          (taxable amount for NZ residents)
```

- `rwt_withheld` holds any tax withheld at source. For foreign dividends it also holds
  foreign withholding tax, with a `note` saying which.
- **Cross-check (info only, never overwrites):** expected declared = units held at end of
  the day **before** ex-date × `amount_per_share` (× FX). A difference > 1% is shown on the Data status page.
- Missing tax fields → the totals show "incomplete (n dividends missing imputation data)".
- PIE distributions (`kind = pie_distribution`) are recorded as cash only. PIE tax is handled
  by the fund at your PIR rate.
- **DRP:** `dividend` entry (cash_received = full amount) plus a `drp_buy` entry for the shares with
  `nzd_amount = −reinvested`, linked. Cash in and out net to any residual left in the wallet.
- **Tax year** = 1 April to 31 March, by **pay date**.
- **[T-DIV-1]** cash 72.00, RWT 8.00, IC 31.11 → declared 80.00, gross 111.11.
- **[T-DIV-2]** DRP: declared 50.00, of which 49.98 reinvested as 3.12375 units @ 16.00 (0.02 residual cash) →
  cost +49.98, units +3.12375.

## 6. Corporate actions and adjusted price history

Raw prices are never changed. For **metrics** only, an adjusted series is built.
Going backwards in time from the as-of date, each confirmed action before date `t`
multiplies earlier prices by its factor:

| Action | Price factor applied to prices **before** effective date | Per-share dividends before date |
|---|---|---|
| split / consolidation / bonus (from → to) | × from / to | × from / to |
| rights (from:to at issue price X, cum price P) | × TERP / P, where TERP = (from·P + to·X)/(from + to) | unchanged |
| capital return c | × (P − c) / P | unchanged |
| ticker change | 1 (series joined across codes) | — |

- If the data needed for a factor is missing (e.g. no issue price), the series is **not**
  adjusted, and every metric that crosses that date is marked missing (`unadjusted_corporate_action`).
- **Suspicious jump** detector: |close_t / close_{t−1} − 1| ≥ 15% (`suspicious_jump_pct`) with no dividend
  or confirmed action that day → flagged for you; the metrics for that ticker carry a warning until you resolve it.
- **[T-CA-1]** Prices 10.00, 10.20, then 2-for-1 effective day 3 close 5.15 → adjusted 5.00, 5.10, 5.15.

## 7. Valuation, missing prices and FX

- `price(ticker, D)` = close on the latest date `d ≤ D` that has a row. The value shows "price as at d, source".
- **Stale** if more than `stale_after_trading_days` (default 5) NZX trading days old → amber flag.
- **No price at all** → the holding value is *missing*. The portfolio total is shown as
  "incomplete — excludes NZX:XYZ". It is never treated as 0.
- Prices are never interpolated or carried across a corporate action without adjustment.
- FX: `rate(pair, d_price)` = latest FX date ≤ price date. Value NZD = `round2(units × price × rate)` (R2).
- **[T-VAL-1]** Price rows on Mon and Wed only; value on Tue uses Mon close and shows Mon's date.
- **[T-VAL-2]** Last price 8 trading days ago → value shown, flagged stale.

## 8. Performance

### 8.1 What is measured

The **portfolio** = your holdings (not cash sitting uninvested in your Sharesies wallet,
which the app doesn't see). Cash flows across that boundary, from your point of view:

| Event | Flow |
|---|---|
| Opening (start of the period) | − portfolio value at the period start |
| buy (incl. fee) | − NZD paid |
| sell | + net NZD proceeds |
| dividend (cash) | + cash received (DRP: the matching `drp_buy` is a − flow, so they net) |
| End of the period | + portfolio value at the period end |

### 8.2 Money-weighted return — XIRR (headline)

**Why it's the headline:** with weekly contributions, it answers "what annual return did
*my money* actually earn, given when I put it in".

Solve for `r`: `Σ CF_i / (1 + r)^((d_i − d_0)/365) = 0`.

- Solver: Newton–Raphson from `r = 0.1`. If it doesn't converge in 50 iterations or leaves
  (−0.9999, 100), switch to bisection on [−0.9999, 100]. Stop when |Δr| < 1e−10.
  Max 200 iterations total.
- No sign change in the flows, or no convergence → shown as **"cannot be calculated"** with the reason.
- Period shorter than 365 days → show the **un-annualised** money-weighted return
  `(1 + r)^(days/365) − 1`, labelled "not annualised".
- **[T-XIRR-1]** −1000 on 2025-01-01, +1100 on 2026-01-01 → r = 10.00%.
- **[T-XIRR-2]** −1000 on 2025-01-01, −1000 on 2025-07-02, +2200 on 2026-01-01 → r ≈ 13.46% (hand-calculated; the test fixture also checks it against Excel's XIRR).

### 8.3 Time-weighted return — TWR (for comparing with an index)

Chain-linked **Modified Dietz**, by calendar month (sub-period ends at the last price date in the month):

```
R_m = (V_end − V_start − F) / (V_start + Σ w_i · F_i)       w_i = (D − d_i) / D
TWR = Π (1 + R_m) − 1          annualised (if ≥ 365 days) = (1 + TWR)^(365/days) − 1
```

Here F = net flows *into* the portfolio (buys positive; sells and cash dividends negative),
D = days in the month, and d_i = day of the flow within the month.
If the denominator ≤ 0 (e.g. a month that starts empty and has only same-day flows), that month is
"not meaningful" and the TWR for any period containing it is shown as unavailable.
Why Modified Dietz: it needs only month-end values, which we have, not a valuation at every flow.

### 8.4 Simple totals (always shown)

`Total invested` = Σ buy costs − Σ net sell proceeds (≥ 0 shown as is).
`Total return $` = current value + Σ net sell proceeds + Σ cash dividends − Σ buy costs (incl. opening cost).
`Contributions to date` = Σ `contribution` entries (money into Sharesies) — shown separately.

## 9. Contribution plan (weekly buy plan)

The plan uses **only** your targets and current values. Scores are never inputs.

### 9.1 Inputs

`C` contribution, `K` carried forward from earlier plans, targets `t_i` (%) for targeted
holdings (Σ t_i = 100.00 exactly, or the plan refuses with an error), current NZD values
`V_i` (§7; a target with a missing or stale price → the plan refuses for that holding
and says why), minimum order `M`, fee model.

### 9.2 Dynamic mode (exact $ this week)

```
A   = C + K
T   = Σ V_i + A
g_i = max(0, t_i/100 · T − V_i)                       gap to target after this week
if Σg ≥ A:  a_i = A · g_i / Σg                          fill gaps proportionally
else:       a_i = g_i + (A − Σg) · t_i/100              fill all gaps, spread the rest by target
```

**Minimum order:** while any `0 < a_i < M`, set the smallest such `a_i` to 0 (tie → ticker A→Z)
and spread its amount over the remaining positive `a_j` in proportion to `a_j`.
If no `a_j` remains, everything is carried forward: `K' = A`, plan says "below minimum, carried forward".

**Cents (R3):** floor each `a_i` to cents. Give the leftover cents one at a time to the largest
fractional remainders (tie → larger gap, then ticker A→Z). Σ rows = `A` exactly.

Each row shows: current weight, target, gap, amount, est. fee (§3), and a reason, e.g.
"FNZ is 6.4 pp under target 70%; gets 51.85 of this week's 100.00".

- **[T-PLAN-1]** C=100.00, K=0, M=0; targets FNZ 70, AAA 15, BBB 15; values 700, 100, 200.
  T=1100; gaps 70, 65, 0; a = 51.8518…, 48.1481…, 0 → floors 51.85, 48.14; 1 cent to AAA
  (remainder .81 > .18) → **FNZ 51.85, AAA 48.15, BBB 0.00** (sum 100.00).
- **[T-PLAN-2]** Same, M = 50.00 → AAA (48.15 < 50) dropped; FNZ gets 100.00.
- **[T-PLAN-3]** All values 0 (new portfolio) → a_i = A · t_i/100.
- **[T-PLAN-4]** Every gap 0 (exactly on target) → split by target.
- Property tests: Σ rows = A always; no negative rows; no row in (0, M).

### 9.3 Auto-invest split mode (default)

For keeping a Sharesies auto-invest order running with a % split.

1. Horizon contributions `A = C × review_every_weeks`.
2. Run §9.2 on `A` with `M = 0` → `a_i`.
3. Suggested split `s_i = a_i / A × 100`, rounded to `split_dp` (default 0) by largest remainder (R4)
   so Σ = 100 exactly (tie → larger gap, then ticker).
4. **Drift** = max over i of |current weight_i − t_i| in percentage points.
   - drift ≤ `drift_threshold_pct` → suggest the plain target split ("on track — no change needed"
     if it equals what you have set).
   - drift > threshold → suggest `s_i` ("rebalancing through new money over the next N weeks").
5. Holdings whose suggested split is 0% are shown ("not bought this period"). They are not removed from targets.

- **[T-SPLIT-1]** C=100, review 4 weeks → A=400; values 700/100/200; T=1400; gaps 280, 110, 10
  (Σ = 400) → s = 70.0, 27.5, 2.5 → whole %: 70, 27, 2 + 1 to the 0.5 remainders → tie, larger gap
  AAA → **70 / 28 / 2**. Current weights 70/10/20 → drift 5.0 pp; with threshold 3 → suggest 70/28/2.

### 9.4 Never

The plan never suggests selling, never uses scores, and never adds a holding that isn't in your targets.

## 10. Scoring

### 10.1 Metric definitions (calculated by the engine from public data)

Symbols: `D` = snapshot date; `P_t` = adjusted close (§6); `DPS_y` = ordinary cash dividends
per share (adjusted) with ex-date in calendar year `y`. A **complete year** is a calendar year
fully inside the ticker's data coverage. "Dividend coverage" is the date from which the source
reliably reports dividends. Before that date, "no dividend" is **missing**, not zero.

| ID | Metric | Formula | Direction (better) | Missing when |
|---|---|---|---|---|
| `div_yield_ttm` | Dividend yield, trailing 12 months | Σ dividends/share with ex-date in (D−365, D] ÷ P_D | higher | no price within 5 trading days of D; dividend coverage < 365 days |
| `price_vs_5y_avg` | Price vs own 5-year average | P_D ÷ mean(last 60 month-end closes) | lower (cheaper vs its own history) | < 48 month-ends |
| `pos_52w` | Position in 52-week range | (P_D − min) ÷ (max − min) over the last 365 days | lower | < 200 price days, or max = min |
| `div_growth_5y` | Dividend growth (5y CAGR) | (DPS_y ÷ DPS_{y−5})^(1/5) − 1, y = last complete year | higher | < 6 complete years of coverage; DPS_{y−5} = 0 |
| `volatility_1y` | Price volatility (annualised) | stdev of ln(P_t/P_{t−1}) over the last 252 returns × √252 | lower | < 200 returns |
| `max_drawdown_5y` | Worst fall from a peak (5y) | max over t of (1 − P_t ÷ max_{s≤t} P_s), 5-year window | lower | < 3 years of prices |
| `liquidity_90d` | Typical daily trading value (NZD) | median(close × volume) over the last 90 trading days | higher | volume missing on > 20% of days |
| `years_listed` | Years listed | (D − listed_date) ÷ 365.25; if no listed_date, first price date, labelled "at least" | higher | never (falls back) |
| `div_streak` | Consecutive dividend years | count of consecutive complete years ending last year with DPS > 0 | higher | < 1 complete year of coverage |
| `div_cuts_10y` | Dividend cuts (10y) | count of y in last 10 complete years where DPS_y < DPS_{y−1} × (1 − cut_tolerance) | lower | < 6 complete years of coverage (shows years used) |
| `total_return_10y` | Long-run total return (CAGR, dividends reinvested) | (TR_D ÷ TR_{D−10y})^(1/10) − 1, TR reinvests dividends at ex-date close | higher | < 10 years of prices (5y variant `total_return_5y` available) |

**Manual metrics** (you enter from annual reports; optional, private):

| ID | Metric | Direction |
|---|---|---|
| `debt_to_equity` | Total debt ÷ shareholders' equity | lower |
| `interest_cover` | EBIT ÷ interest expense | higher |
| `payout_ratio` | Dividends ÷ net profit | band (moderate best) |
| `profitable_years_10` | Years with positive net profit out of the last 10 | higher |
| `news_flag` | Your own −2…+2 rating with note and expiry | higher |

Manual values older than `manual_max_age_months` (default 18) count as missing (`stale_manual`).

Each metric snapshot stores the inputs used (e.g. dividend sum and price), so the working can show them.

### 10.2 Normalisation to 0–10 (per metric, chosen in config)

| Method | Formula (better = higher; for "lower", swap as shown) |
|---|---|
| `linear` | n = 10 · clamp((x − lo)/(hi − lo), 0, 1); lower-is-better: n = 10 · clamp((hi − x)/(hi − lo), 0, 1) |
| `percentile` | among companies with a value for that metric in the same snapshot: n = 10 · (rank − 1)/(N − 1), rank ascending (descending for lower-is-better), ties get the average rank. N < 5 → missing (`too_few_to_rank`) |
| `bands` | ordered list of (upper bound, score), e.g. payout ratio: ≤0.3→6, ≤0.7→10, ≤0.9→6, else→2 |

### 10.3 Combining metrics into a score (Opportunity, Risk, Longevity)

For score `S` with metrics `m`, weights `w_m ≥ 0`, normalised values `n_m`:

- Each metric has a **missing rule**:
  - `exclude` (default): leave it out and spread its weight over the others.
  - `assume:<v>`: use value `v`, labelled "assumed". It does not count towards coverage.
  - `require`: if missing, the whole score is "Insufficient data".
- `U` = metrics with real data, `A` = metrics using an assumed value.
- `coverage = Σ_{U} w_m ÷ Σ_{all} w_m` (weight 0 metrics excluded from both).
- If coverage < `min_coverage_pct` or a `require` metric is missing → **Insufficient data**.
- Otherwise `S = Σ_{U∪A} w_m · n_m ÷ Σ_{U∪A} w_m`.
- **Contribution** of each metric `c_m = (w_m ÷ Σ_{U∪A} w) · n_m`, so Σ c_m = S exactly.
- **Risk** follows "higher = better": 10 = lowest risk by your criteria, shown as "Risk 8.2 (lower risk)".
- **[T-SCORE-1]** Opportunity: div_yield w=3 n=6.0; price_vs_5y w=2 n=8.0; div_growth w=1 missing (exclude),
  min coverage 60% → S = (18 + 16)/5 = **6.8**, coverage 5/6 = **83.3%**; contributions 3.6 + 3.2.
- **[T-SCORE-2]** Same with min coverage 90% → **Insufficient data (coverage 83%)**.
- **[T-SCORE-3]** Same with div_growth `assume:0` → S = 34/6 = **5.67 → 5.7**, coverage still 83.3%, label "1 assumed".
- **[T-SCORE-4]** All metrics missing → Insufficient data (never 0).

### 10.4 Overall score

Same formula over the three scores with your weights. An "Insufficient data" score counts
as missing (the default rule is `exclude`). The overall score is insufficient if fewer than
`overall.min_coverage_pct` of the weight remains.

### 10.5 The "working" object (what the UI shows)

For each score: snapshot date, price date + source, config fingerprint, and per metric:
`raw value (unit, as-of, inputs) → method (lo/hi or rank N) → n (0–10) → weight → effective weight → contribution`,
or `missing (reason) → rule applied → effect`. Footer: "Shown values are rounded; contributions may
differ from the total by up to 0.05 because of rounding."

### 10.6 Ranking, history and changes

- Ranking uses unrounded scores; ties → ticker A→Z. Insufficient-data companies are listed separately.
- **History** = the current config applied to each stored weekly snapshot (labelled "using today's weights").
  `score-log/` keeps what was actually shown at the time.
- **Change since last week** Δ = S(this snapshot) − S(previous snapshot), same config.
  Alert if |Δ| ≥ threshold (unrounded), or if a score changes between a number and "Insufficient data".

---

## 11. Required test cases (minimum)

| Area | Cases |
|---|---|
| Money | half-up rounding incl. negatives; no float in money paths; parsing rejects `1,234.5` and `$5` |
| Fees | T-FEE-1/2; fee 0; cap below min (config error) |
| Cost base | T-COST-1…4; fractional units to 8 dp; DRP (T-DIV-2); transfer in; capital return above cost |
| Dividends | T-DIV-1; missing imputation → "incomplete"; ex-date holding cross-check; tax-year boundary 31 Mar / 1 Apr |
| Corporate actions | split, consolidation, bonus, rights (TERP), ticker change joins history, delisting at 0 and > 0, unadjusted action → metrics missing |
| Valuation | T-VAL-1/2; no price ever → incomplete total; FX date ≤ price date |
| Performance | T-XIRR-1/2; no sign change; < 1 year un-annualised; TWR with a mid-month flow; empty-start month |
| Plan | T-PLAN-1…4, T-SPLIT-1; Σ targets ≠ 100 → error; stale price → refuse; property tests |
| Scoring | T-SCORE-1…4; percentile ties and N < 5; bands; weight 0; stale manual metric; overall with an insufficient sub-score |
| Engine | failed ticker keeps old data; shrinking file fails run; personal-data guard blocks a vault file; rate limit stop |
| Reconcile | exact match; 0.00000001 difference shows as mismatch; adjustment clears it |
