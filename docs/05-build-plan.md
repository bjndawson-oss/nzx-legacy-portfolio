# 05 — Build plan

Each phase ships something you can **use and test end-to-end**. A phase is done only
when every exit criterion passes — automated tests in CI where possible, otherwise a
short manual check you do. No phase starts until the previous one's exit criteria pass.

Legend: 🧪 automated test · 👤 manual check by you.

---

## Phase 0 — Setup & checks (no app features)

**Goal:** remove the unknowns before building.

Tasks:
1. GitHub account + public repo `nzx-legacy-portfolio`, Actions and Pages enabled.
2. Dev setup on the work PC without admin: portable Node (zip in your user folder) or GitHub Codespaces.
   Confirm `npm test` runs.
3. **Data provider spike:** for 3–5 candidate free providers, record in `DECISIONS.md`:
   terms URL and whether automated personal use is allowed, NZX coverage (test 10 tickers incl. small caps
   and an ETF), dividend coverage, history depth, request limits, key required. Same for an FX source.
   Pick a primary + fallback, or "manual CSV only".
4. **Browser spike on your work PC:** in Edge, (a) folder access to a folder on the external drive and on
   OneDrive, (b) install as a web app, (c) offline open, (d) `file://` copy of a test page. Check whether
   USB drives are allowed by IT policy.
5. **Sharesies check:** look at what Sharesies offers (reports, statements, transaction history, auto-invest
   split precision, current fees) — so we know whether a CSV adapter is ever possible and what fee model to use.
6. Scaffold repo: `core/`, `engine/`, `app/`, CI running an empty test suite, personal-data guard in place.

Exit criteria:
- 🧪 CI green on a placeholder test; guard step fails a test commit containing `ledger.csv`.
- 👤 Spike results and chosen provider written in `DECISIONS.md` (or a decision to go manual-first).
- 👤 Browser spike results recorded; vault location decided (O-02).

## Phase 1 — Market data in your vault (re-scoped 2026-11-28, see D-20…D-23)

**Ships:** the app shell (with disclaimer) on GitHub Pages, your private vault folder, your watchlist, and an
**Import screen**: drop in investing.com price files and paste dividend tables, review every flag, then save
clean CSVs into the vault. No market data ever goes to GitHub.

Already built (Phase 0 work): price-CSV importer, dividend-paste reader, ex-date cross-check, guard.

Tasks: vault (FolderVault + BrowserVault fallback, atomic writes, checksums); watchlist editor (ticker, name,
company/fund, scored yes/no); import preview with flag decisions (exclude bad row / confirm capital return /
split a dividend line / mark source confirmed); merge new downloads into existing history (overlaps ignored,
conflicts shown); corporate-actions list (hand-confirmed); FX from Frankfurter (allowed; fetched in the browser);
Data status page (last import per ticker, stale warnings).

Exit criteria:
- 🧪 Merge: a second, overlapping download adds only new days; a changed old value is shown as a conflict, never silently overwritten.
- 🧪 Flag decisions are recorded with date + reason and are reproducible (re-importing the same file gives the same result).
- 🧪 Vault write is atomic: a simulated failure mid-save leaves the previous files intact; checksum mismatch is reported on open.
- 🧪 Guard: no vault or market-data file can be committed.
- 👤 You import all 17 tickers' prices and the 8 companies' dividends, and the Data status page is all green or explained.

*(The original GitHub-Actions data engine is kept as an optional later add-on, if a provider ever allows it.)*

## Phase 2 — Company view & scoring

**Ships:** the web app on GitHub Pages: company list, company page, scores with full working, scoring settings.

Tasks: `core/metrics` (engine computes weekly snapshot), corporate-action price adjustment,
`core/scoring`, app shell + disclaimer (first-run acknowledgement + footer), company list/page,
scoring config editor (metrics, weights, normalisation, missing rules), working panel,
data-status page, outbound links, offline caching (PWA).
Vault (minimal) to store scoring config + manual metrics.

Exit criteria:
- 🧪 Every metric in `04` §10.1 with golden fixtures, incl. missing reasons.
- 🧪 T-SCORE-1…4, percentile ties, bands, weight 0, stale manual, T-CA-1.
- 🧪 Working object: Σ contributions = score to full precision.
- 👤 You change a weight → scores and ranking update instantly; the working explains every number.
- 👤 Works offline after first load; every price/score shows its date and source.

**Progress (2026-11-28):** first slice built: metrics (all of 04 §10.1 except manual), corporate-action adjustment,
scoring + working, Companies list, company page with chart, Score settings, corporate-action form (D-25).
Also done: dividends.co.nz paste reader (D-26), exchange rates from Frankfurter (D-27, Phase 1 FX item).
Still to do: weekly snapshot storage, manual metrics entry, outbound links, offline caching, GitHub Pages.

## Phase 3 — Favourites

**Ships:** starring, favourites view, score history, week-on-week changes, on-screen alerts.

Exit criteria:
- 🧪 History recomputed over ≥ 3 stored snapshots matches hand-calculated values.
- 🧪 Alert fires at |Δ| ≥ threshold, and on a number ↔ "Insufficient data" change.
- 🧪 Score-log reproduces a past view after weights change.
- 👤 Your real favourites show sensible changes since last week.

## Phase 4 — Portfolio (Sharesies entry, ledger, reconciliation)

**Ships:** your real portfolio tracked, reconciled to Sharesies, with performance and backup/restore.

Tasks: full vault (FolderVault + BrowserVault fallback), backup/restore, opening snapshot wizard,
ledger entry forms (buy, sell, dividend, DRP, corp action, contribution, transfer, adjustment/reversal),
quick-confirm, holdings snapshot + reconcile, snapshot-only mode, valuation (FX, stale, missing),
XIRR, TWR, holdings & portfolio pages, managed-fund manual prices.

Exit criteria:
- 🧪 T-COST-1…4, T-DIV-1/2, T-VAL-1/2, T-XIRR-1/2, TWR cases, all corporate-action cases.
- 🧪 Ledger is append-only: no code path edits or deletes a row (test + code check).
- 🧪 Reconcile: exact match passes; 1e−8 difference fails; adjustment clears it.
- 🧪 Backup → wipe → restore gives byte-identical vault files; corrupted file detected by checksum.
- 👤 Your opening snapshot + 4 weeks of entries reconcile exactly with Sharesies units.
- 👤 Restore drill done once on a second PC/browser.

## Phase 5 — Contribution plan

**Ships:** weekly dynamic plan and auto-invest split suggestion, saved plans, quick-confirm from the plan.

Exit criteria:
- 🧪 T-FEE-1/2, T-PLAN-1…4, T-SPLIT-1; property tests (Σ = A, no negatives, nothing in (0, M)).
- 🧪 Plan refuses clearly when targets ≠ 100% or a price is missing/stale.
- 🧪 Scores are not an input (test: changing scoring config never changes a plan).
- 👤 One month of real use in your chosen mode (O-03).

## Phase 6 — Exports & guide

**Ships:** CSV exports, print-to-PDF reports, dividends by NZ tax year, plain-English guide.

Exit criteria:
- 🧪 CSV exports re-import / parse back to identical values; headers include date, version, sources.
- 🧪 Tax-year grouping boundary (31 Mar / 1 Apr by pay date).
- 👤 PDFs readable and paginated; the guide reviewed by you (and understandable to someone else).

## After v1 (deferred)

Weekly email/notifications · NZ tax report · ASX/US scoring · Sharesies statement import · device sync.

---

## Working agreements

- Docs first: any change to rules goes into `04`/`04b` and `DECISIONS.md` **before** code.
- `core/` stays pure. UI code never does money or score maths.
- Dependencies pinned to exact versions; each new dependency is noted in `DECISIONS.md`.
- Every phase ends with a tagged release (`v0.1-phase1` …) so you can always go back.
