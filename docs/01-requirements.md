# 01 — Requirements

Conventions: **FR** = functional requirement, **NFR** = non-functional requirement.
"Must" = required for v1. "Should" = wanted for v1, can slip. Each FR is written so a
test or a manual check can prove it.

---

## FR-1 Market data engine (public, runs on GitHub Actions)

- **FR-1.1** A scheduled workflow runs on NZ trading weekdays after NZX close (see
  `04b` §1 for the schedule) and can also be started by hand.
- **FR-1.2** It reads the **universe list** (`universe.csv`) of companies/funds to
  fetch. The list is hand-maintained in the repo; it is not scraped from NZX.
- **FR-1.3** For each ticker it fetches end-of-day prices (open, high, low, close,
  volume where available) and cash dividends via a **pluggable provider adapter**.
- **FR-1.4** Any ticker can instead (or additionally) be supplied by a **manual
  CSV adapter** (a file dropped into `public-data/manual/`).
- **FR-1.5** It fetches daily FX rates (NZD per AUD, USD) for valuing non-NZD holdings.
- **FR-1.6** Every stored price/dividend/FX row records its **source** and **fetched-at time**.
- **FR-1.7** It calculates the raw scoring **metrics** for every scored ticker (see
  `04` §9) and publishes a **weekly metric snapshot** (Friday's run, or the last run of the week).
- **FR-1.8** It validates everything before publishing (schema, no negative prices,
  dates in order, no duplicates, suspicious jumps flagged).
- **FR-1.9** Publishing is **all-or-nothing per run**: either the whole validated
  result is committed in one commit, or nothing is. A failed ticker keeps its
  previous data and is marked stale; it never blanks or truncates existing data.
- **FR-1.10** Every run writes a **run report** listing each ticker: OK / stale /
  failed / suspicious, with the reason.
- **FR-1.11** It detects possible corporate actions (e.g. day-to-day price change
  ≥ 15% with no dividend) and flags them for you to confirm. It never applies them automatically.
- **FR-1.12** It stays within each provider's documented free-tier limits (request
  count, rate) and stops cleanly (reporting "limit reached") rather than exceeding them.
- **FR-1.13** A guard step fails the run if any file that looks like personal data
  is about to be committed (see `02` §6).

## FR-2 Company view & scoring

- **FR-2.1** List all scored companies with ticker, name, last close (with date and
  source), the 3 scores, the overall score and data coverage.
- **FR-2.2** Sort and filter the list by any score, sector or favourites.
- **FR-2.3** Company page: price chart (1y / 5y / max), dividend history table,
  metric values, score breakdown, corporate actions, and outbound links (Sharesies
  page, NZX announcements page, a news search). Links only — no scraping.
- **FR-2.4** Three scores (Opportunity, Risk, Longevity) of 0–10, each built from
  metrics you choose and weight in the UI. Nothing is hard-coded except the
  **defaults** in `04b`.
- **FR-2.5** Overall score = weighted combination of the three scores, with weights you set.
- **FR-2.6** **Show the working** for every score: for each metric, its raw value
  (with units and as-of date), normalisation method, normalised 0–10 value, weight,
  effective weight and contribution. The contributions must visibly add up to the score.
- **FR-2.7** Missing data is shown as **"missing"** with the reason (e.g. "listed <5
  years", "not entered"), and the effect on the score is stated (e.g. "weight
  re-spread across 3 other metrics; coverage 70%"). Missing is never treated as 0
  or average unless you chose that rule for that metric, and if so it is labelled.
- **FR-2.8** A score whose coverage is below your minimum shows **"Insufficient
  data"** instead of a number, and is ranked separately.
- **FR-2.9** Scores carry the label **"Ranked by your criteria — not advice"**.
- **FR-2.10** You can enter **manual metrics** (e.g. debt/equity from an annual
  report) per company with a value, period, source note and date entered. Manual
  metrics are stored privately (see FR-6) unless you choose to publish them.
- **FR-2.11** You can set a manual **news flag** on a company (−2 … +2, note,
  date, expiry). It can be used as a metric only if you add it to a score.
- **FR-2.12** Every score shows the **date of the metric snapshot** it was calculated
  from and a short **config fingerprint**, so you can tell which weights produced it.

## FR-3 Favourites

- **FR-3.1** Star / un-star any company (NZX or tracked non-NZX).
- **FR-3.2** Favourites view: each favourite's 4 scores, key data, and **change since
  last week** for each score and the price.
- **FR-3.3** Score history chart per favourite, recalculated over all weekly
  snapshots **using your current weights** (and labelled so).
- **FR-3.4** A local log of "scores as shown on date X with config Y" is kept, so
  a past view can be reproduced even after weights change.
- **FR-3.5** On-screen flag when any score moves by more than your threshold
  week-on-week (default in `04b`).
- **FR-3.6** *(Deferred)* Weekly email/notification summary.

## FR-4 Portfolio tracking

- **FR-4.1** **Opening snapshot:** enter, for a chosen date, each holding's units
  and Sharesies "amount put in" (cost base) and dividends received to date. This
  becomes the opening balance; earlier history is not required.
- **FR-4.2** **Ledger entries** after the opening date: buy, sell, cash dividend,
  DRP reinvestment, fee, corporate action, transfer in/out, contribution
  (money in), withdrawal (money out), adjustment.
- **FR-4.3** **Quick confirm**: after a planned buy, a form pre-filled from the plan
  where you type only the actual units and amount from Sharesies.
- **FR-4.4** **Holdings snapshot / reconcile:** periodically type the units shown in
  Sharesies for each holding. The app compares them with its ledger and shows any
  difference to full unit precision. Zero tolerance: a mismatch stays red until you
  resolve it with a logged adjustment (with a reason) or a missing entry.
- **FR-4.5** "Snapshot-only" mode for holdings you don't want to ledger in
  detail: the app derives the change in units between snapshots as a single dated
  "net change" entry, clearly marked as derived.
- **FR-4.6** Per holding: units, average cost, cost base, current value (with price
  date and source), unrealised gain, dividends received, total return.
- **FR-4.7** Portfolio: total value, total contributions, total dividends (cash,
  imputation credits, RWT), performance as XIRR and TWR over selectable periods.
- **FR-4.8** Value history chart (weekly points).
- **FR-4.9** Non-NZD holdings valued in NZD using the FX rate for the price date,
  with the rate and its date shown.
- **FR-4.10** Managed funds (not exchange-listed) can be priced from a manually
  entered unit price.
- **FR-4.11** Imported/entered records are **never edited in place**. Corrections
  are a reversal + replacement pair, or an adjustment, each with a reason and timestamp.
- **FR-4.12** Every value shown is traceable: clicking it shows the inputs (units ×
  price on date from source × FX).

## FR-5 Contribution plan (weekly buy plan)

- **FR-5.1** Settings: contribution amount and frequency, targets (core
  fund(s) % and individual holdings %), minimum order size, fee model, and plan mode.
- **FR-5.2** **Dynamic mode**: for this week's contribution, show $ per holding and
  why ("ABC is 2.1% below target; filling the gap"). Only buys — never sells.
- **FR-5.3** **Static (auto-invest) mode**: show the % split to set in Sharesies
  auto-invest for the next review period, when current drift exceeds your
  threshold; otherwise "no change needed".
- **FR-5.4** Allocations are based **only** on your targets and current weights.
  Scores never change the plan.
- **FR-5.5** Show the effect of fees and of the minimum order size (amounts
  carried forward).
- **FR-5.6** Plan rows always add up exactly to the contribution (to the cent).
- **FR-5.7** Each plan is saved (date, inputs, outputs), so you can see what was
  suggested on any past date.

## FR-6 Private data, backup & restore

- **FR-6.1** All personal data lives in a **private data folder** ("vault") that
  you choose, e.g. on an external drive. It is never sent anywhere.
- **FR-6.2** **Backup** with one click: writes a dated, single-file copy of the vault
  to a backup folder you choose. It shows when the last backup was made, and warns
  if it is older than your setting.
- **FR-6.3** **Restore** with one click: choose a backup file, preview what it contains
  (dates, counts), confirm, restore. The current vault is backed up first automatically.
- **FR-6.4** If the browser can't access folders directly, it falls back to browser
  storage plus manual export/import of the same backup file.
- **FR-6.5** The app works **offline** with the last downloaded market data.

## FR-7 Exports & guide

- **FR-7.1** CSV export: holdings, ledger (transactions), dividends, contributions,
  score snapshot for favourites.
- **FR-7.2** PDF export via the browser's "Print to PDF" with print-styled pages
  (holdings summary, dividends by NZ tax year, transactions by period).
- **FR-7.3** Dividends grouped by NZ tax year (1 Apr – 31 Mar) with cash,
  imputation credits, RWT and gross totals. (A full tax report is deferred.)
- **FR-7.4** A plain-English guide, "How this portfolio and app work", exportable
  as PDF and kept as Markdown in the repo.
- **FR-7.5** Exports include a header with export date, app version and data
  sources, and a "not advice" footer.

## FR-8 General

- **FR-8.1** Short disclaimer shown on first run (must acknowledge) and in the footer
  of every page.
- **FR-8.2** Every price and score shows its date and data source.
- **FR-8.3** A "Data status" page: last successful engine run, stale tickers, failed
  tickers, flagged corporate actions, last backup.
- **FR-8.4** No silent failures: every failed fetch, import or calculation is
  shown per item, with a reason.

---

## Non-functional requirements

- **NFR-1 Cost:** $0 running cost. Free tiers only, within their terms and limits.
- **NFR-2 No admin rights:** usable on a locked-down Windows work PC in Edge or
  Chrome. No installers. (Installing the app as a "web app" from Edge is fine; no admin needed.)
- **NFR-3 Privacy:** no personal data in any public repo, GitHub secret, log or URL.
- **NFR-4 Money accuracy:** fixed-point decimal; rules in `04`. Floating point is allowed
  only for statistics that are not money (e.g. volatility, XIRR rate), with
  defined rounding of the result.
- **NFR-5 Traceability:** every calculated number can be traced to its inputs.
- **NFR-6 Durability:** all records are plain CSV/JSON with documented formats
  (`03`), versioned with a `schema_version`, readable without the app.
- **NFR-7 Reliability:** failed scheduled runs don't corrupt data (FR-1.9).
  Problems in the app's own files are detected on load (checksums), not ignored.
- **NFR-8 Testability:** core logic is pure functions with unit tests, including
  splits, DRP, delistings, missing price days, missing metrics and fees.
  Business logic is in `core/`, separate from the UI.
- **NFR-9 Performance:** app loads the company list in < 3 s on a normal connection;
  scoring ~150 companies in < 1 s in the browser.
- **NFR-10 Readability:** docs and in-app text are written for a technical
  non-developer. No unexplained jargon.
- **NFR-11 Longevity of code:** minimal dependencies, all pinned to exact versions; the
  app must still open from a saved copy even if GitHub is gone.

---

## Out of scope (v1)

- Placing trades, connecting to Sharesies, storing broker credentials.
- Buy/sell recommendations, price targets or predictions.
- Live or intraday prices.
- Automatic news analysis or sentiment.
- Scoring non-NZX companies.
- Multi-user use, logins or sharing.
- Paid data or scraping licensed sites (NZX data products).
- Tax calculations (FIF, IR3 preparation). Dividends are only recorded.
- Inheritance and estate features.
- A mobile-specific layout (it works in a mobile browser, but isn't optimised for one).

## Deferred — after v1

- Weekly email or notification summary (Gmail App Password as a GitHub secret, or another route).
- NZ tax-year report (dividends, imputation credits, RWT; FIF check for offshore holdings).
- Scoring for ASX/US holdings.
- Auto-reading Sharesies statements (PDF/CSV) if an export becomes available.
- Optional AI summary of company announcements (would need a paid API — conflicts with $0).
- Sync between devices beyond backup files.
