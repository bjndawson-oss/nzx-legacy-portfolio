# 02 — Architecture

## 1. The big picture

```
        PUBLIC (GitHub, anyone can see)                 PRIVATE (your PC / external drive only)
 ┌─────────────────────────────────────────┐        ┌─────────────────────────────────────────┐
 │  GitHub Actions (scheduled, weekdays)   │        │  Browser (Edge/Chrome) running the app  │
 │   engine/  ──fetch──► price provider    │        │   app/  (UI)                            │
 │      │              (free tier, API)    │        │    │                                    │
 │      │     ◄──read── public-data/manual │        │    ├─ core/  (same maths as engine)     │
 │      ▼                                  │  HTTPS │    │                                    │
 │  validate ► stage ► single commit       │ ─────► │    ├─ reads public market data (JSON/   │
 │      ▼                                  │  read  │    │  CSV), caches it for offline use   │
 │  public-data/  (prices, dividends, FX,  │  only  │    │                                    │
 │   metrics snapshots, run reports)       │        │    └─ reads/writes YOUR VAULT folder:   │
 │                                         │        │       holdings, ledger, settings,       │
 │  GitHub Pages: hosts the app's files    │        │       weights, favourites, backups      │
 └─────────────────────────────────────────┘        └─────────────────────────────────────────┘
          nothing personal ever goes here                 nothing here is ever uploaded
```

**The key idea:** the public side only ever publishes **market facts** (prices,
dividends, FX, raw metrics). Your scores are calculated **in your browser** by
combining those facts with **your private weights**. So the cloud never needs to
know anything about you, and changing a weight re-scores instantly with no cloud run.

## 2. Why this shape ($0) — and the alternatives considered

| Option | Cost | Verdict |
|---|---|---|
| **GitHub Actions + public repo + GitHub Pages + browser vault** (chosen) | $0. Public repos get free Actions minutes and free Pages. | Chosen: no server to maintain, data is versioned by git, and the app works offline. |
| Single HTML file opened locally (`file://`) | $0 | Kept as a **fallback**. Browsers restrict some features on `file://` (folder access, offline caching), so it is checked in Phase 0. |
| Cloudflare Pages / Netlify instead of GitHub Pages | $0 | Equivalent. One less account if we stay on GitHub. |
| A small local server (portable Node/Python) on the work PC | $0 | Not chosen: needs running each time, and IT may block unsigned executables. |
| Google Sheets + Apps Script | $0 | Not chosen: weaker fixed-point maths and testing, and your data would sit in Google. |
| Free cloud database (Supabase/Firebase) | $0 tier | Rejected: puts personal data in the cloud, and free tiers pause or change. |

## 3. Stack and trade-offs

| Part | Choice | Why | Trade-off |
|---|---|---|---|
| Language | **TypeScript** everywhere | One codebase for engine and app; shared tested maths (`core/`). Matches your previous React + TS project. | Needs Node for building. Portable Node works without admin, and builds also run in GitHub Actions. |
| Money maths | **decimal.js** (arbitrary-precision decimal) | Exact decimal arithmetic, well established. Values stored as strings. | Slower than numbers, which doesn't matter at this scale. |
| App UI | **React + Vite** | Static build with no server; you know the shape. | A build step is required. |
| Charts | **uPlot** or **Chart.js** (decided in Phase 2) | Small and works offline. | — |
| Tests | **Vitest** | Fast and TypeScript-native. Same runner for engine and app. | — |
| Data formats | **CSV** for tables, **JSON** for config/snapshots | Readable for decades in Excel or a text editor. | CSV needs a strict documented dialect (`03` §1). |
| Private storage | **File System Access API** (vault folder) + **IndexedDB** cache | Real files in a folder you choose, e.g. an external drive, so you own them. | Edge/Chrome only; the fallback is browser storage + export/import (FR-6.4). |
| Offline | **Installable web app (PWA) with a service worker** | Works offline once loaded; "install" in Edge needs no admin. | First load needs internet. |
| Hosting | **GitHub Pages** | Free, HTTPS, auto-deployed by Actions. | Public; that's fine, as the app contains no personal data. |
| PDFs | Browser **Print → Save as PDF** with print CSS | No library and $0. | Layout is less precise than a PDF library. |
| Scheduling | GitHub Actions `cron` | Free. | Runs can be delayed, and GitHub disables schedules after 60 days of repo inactivity (see `KNOWN_LIMITATIONS`). |

## 4. Repository layout (one public repo)

```
nzx-legacy-portfolio/            (public GitHub repo)
├─ docs/                          this documentation (single source of truth)
├─ core/                          PURE business logic — no UI, no network, no files
│   ├─ money/                     decimal helpers, rounding rules
│   ├─ ledger/                    ledger replay → holdings, cost base, realised gains
│   ├─ corporate-actions/         splits, consolidations, bonus, rights, ticker change, delist
│   ├─ valuation/                 price lookup (last close ≤ date), FX, staleness
│   ├─ performance/               XIRR, TWR (Modified Dietz chain-linked)
│   ├─ allocation/                dynamic & auto-invest split algorithms
│   ├─ metrics/                   metric calculations from price/dividend history
│   ├─ scoring/                   normalisation, weighting, missing-data rules, working
│   ├─ reconcile/                 ledger vs snapshot comparison
│   └─ schemas/                   JSON/CSV schemas + validators (shared)
├─ engine/                        runs in GitHub Actions
│   ├─ providers/                 PriceProvider adapters (one file each) + manual CSV adapter
│   ├─ fx/                        FX adapter(s)
│   ├─ run.ts                     fetch → validate → stage → report
│   └─ publish.ts                 atomic commit step + personal-data guard
├─ app/                           browser app (UI only; calls core/)
│   ├─ vault/                     VaultStore interface + FolderVault + BrowserVault
│   ├─ importers/                 BrokerInput adapters (Sharesies manual, snapshot, future CSV)
│   └─ pages/                     companies, company, favourites, portfolio, plan, data status, settings
├─ public-data/                   PUBLISHED MARKET DATA ONLY (written by engine)
│   ├─ universe.csv
│   ├─ prices/<TICKER>.csv
│   ├─ dividends/<TICKER>.csv
│   ├─ corporate-actions.csv
│   ├─ fx/<PAIR>.csv
│   ├─ metrics/<YYYY>-W<ww>.json
│   ├─ manual/                    hand-supplied price/dividend CSVs (public facts only)
│   ├─ runs/<YYYY-MM-DD>.json     run reports
│   └─ manifest.json              latest run, file list, checksums
├─ .github/workflows/
│   ├─ data-engine.yml            scheduled fetch/publish
│   ├─ ci.yml                     tests on every push
│   └─ pages.yml                  build & deploy app
└─ .gitignore                     blocks vault/backup file patterns (belt and braces)
```

## 5. Module boundaries (business logic separated from UI)

- `core/` contains **pure functions**: input in, output out. It never touches the network,
  files, the clock or the UI, and the date is always passed in. That is what makes it
  testable and identical in the engine and the browser.
- `engine/` and `app/` are thin shells: they load data, call `core/`, and save or show results.
- The UI never calculates money or scores itself. It displays `core/` results
  including the **working** objects (see `04` §10).

## 6. Pluggable seams

### 6.1 PriceProvider (data source)

```ts
interface PriceProvider {
  id: string;                       // e.g. "manual-csv", "provider-x"
  termsUrl: string;                 // recorded in run report
  limits: { perDay?: number; perMinute?: number };
  coverage(ticker: string): boolean;
  fetchPrices(ticker: string, from: ISODate, to: ISODate): Promise<Result<PriceRow[]>>;
  fetchDividends(ticker: string, from: ISODate, to: ISODate): Promise<Result<DividendRow[]>>;
}
```

- A per-ticker **source order** lives in `universe.csv` (e.g. `provider-x;manual-csv`).
- Every row keeps its `source`. If a provider disappears, its rows stay as history
  and new rows come from the next source.
- **Manual CSV adapter** is always available: drop `public-data/manual/prices/<TICKER>.csv`
  in the documented format, and the next run validates and merges it.
- Adding a provider means one new file plus a test against recorded sample responses.
  No other code changes.

### 6.2 BrokerInput (how your trades get in)

```ts
interface BrokerInput {
  id: string;                       // "sharesies-manual", "sharesies-snapshot", later "sharesies-csv"
  parse(input: unknown): Result<LedgerEntryDraft[] | HoldingsSnapshotDraft>;
}
```

- v1 ships **Sharesies manual entry** (forms, including quick-confirm) and
  **holdings snapshot**.
- If Sharesies (or a future broker) offers a CSV/statement export, a new adapter maps
  it to the same drafts. The ledger and the maths don't change.
- Drafts are always shown for review before they become ledger entries.

### 6.3 VaultStore (where your private data lives)

```ts
interface VaultStore {
  read(file: VaultFile): Promise<string | null>;
  writeAtomic(file: VaultFile, content: string): Promise<void>;  // write temp → verify → replace
  list(): Promise<VaultFile[]>;
}
```

- **FolderVault**: a real folder chosen with the browser's folder picker (external
  drive, personal OneDrive, etc.). The browser asks permission once per session.
- **BrowserVault**: IndexedDB, for browsers without folder access. Export/import is required for safety.

## 7. Data engine run — failure safety

1. Check out repo → read `universe.csv`, `manifest.json`.
2. For each ticker (respecting rate limits): fetch → validate → merge with existing
   rows **in a staging folder** (never in place).
3. Ticker-level failure → keep the old file, mark `stale` in the run report, and carry on.
4. Compute metrics (weekly) in staging.
5. Run-level validation: schemas, checksums, "no file shrank unexpectedly"
   (a file losing rows fails the run), and the personal-data guard.
6. Any run-level failure → **no commit**, workflow marked failed, report uploaded as
   an Actions artifact.
7. Success → replace files from staging, write `manifest.json` last, **one commit**,
   then push with rebase-and-retry. A push that still fails leaves the repo untouched.

**Personal-data guard:** the commit step refuses to include any file outside
`public-data/` and any file matching vault patterns (`*.vault.json`, `ledger*.csv`,
`holdings*.csv`, `*.nzxlp-backup`, `settings*.json`). `.gitignore` blocks the same patterns.

## 8. Private vault — storage, backup, restore

**Where:** one folder you pick, e.g. `E:\NZX-Legacy-Vault\` on an external drive.
Inside are plain files (formats in `03` §3):

```
NZX-Legacy-Vault/
├─ vault.json            schema version, created date, checksums of the files below
├─ ledger.csv            append-only ledger (every buy, dividend, adjustment …)
├─ snapshots.csv         holdings snapshots you typed from Sharesies
├─ settings.json         targets, contribution plan, fee model, preferences
├─ scoring-config.json   metrics chosen, weights, normalisation, missing-data rules
├─ favourites.csv
├─ manual-metrics.csv    annual-report figures, news flags
├─ plans/                each saved contribution plan (JSON)
├─ score-log/            scores as shown, by week (JSON)
└─ cache/                downloaded market data for offline use (safe to delete)
```

**Saving:** each change is written atomically (write a temp file → re-read and check →
replace). `vault.json` checksums are updated last. On open, checksums are checked;
a mismatch is reported (it is not silently "fixed").

**Backup (one click):** packs the vault (minus `cache/`) into one dated file,
`NZX-Legacy-backup-2026-11-26T1930.nzxlp-backup`. This is a standard ZIP with a
different extension, so it can be opened with any unzip tool in 30 years. It is saved
to a **second** location you choose (e.g. personal OneDrive or a second USB). The
footer shows "Last backup: 3 days ago" and turns amber after your setting (default 7 days).

**Restore (one click):** choose a backup → preview (date, number of entries,
holdings) → the app automatically backs up the current vault first → restore → checksums verified.

**Rule of thumb for you:** keep 2 copies in 2 places (external drive + OneDrive/second
USB). Losing the browser or the PC loses nothing.

**Running from an external drive:** the vault lives on the drive. The app itself is
the installed web app (works offline). An offline copy of the built app (`app-offline/`)
can also be kept on the drive as a fallback if GitHub Pages is unavailable, and
Phase 0 checks whether it works from `file://` on your work PC.

## 9. Security & privacy notes

- No secrets in v1 (email deferred). The provider API key, if one is needed, is a
  GitHub Actions secret. It is market-data only, not personal.
- The app makes network calls only to: GitHub Pages (app + public data). No analytics,
  no third-party scripts at runtime (libraries are bundled at build time).
- Outbound links (Sharesies, NZX, news search) open in a new tab and carry no personal data.
