# Decisions log

Newest at the bottom. Each entry: date, decision, why, alternatives, consequences.
Status: **Accepted** / **Proposed** (awaiting owner) / **Superseded by D-xx**.

---

### D-01 — $0 hosting: GitHub Actions + public repo + GitHub Pages + local vault (2026-11-26, Accepted)
- **Why:** public repos get free Actions and Pages; no server to run or pay for.
- **Alternatives:** Cloudflare/Netlify (equal), local server (IT/exe risk), cloud DB (privacy) — see `02` §2.
- **Consequences:** schedule delays and the 60-day inactivity rule (see KNOWN_LIMITATIONS L-07).

### D-02 — Public market data / private personal data split (2026-11-26, Accepted)
- **Why:** owner requirement; market data is public, personal data must never be public.
- **Consequences:** scores are computed in the browser (D-11); commit guard + `.gitignore`.

### D-03 — Sharesies, no CSV import assumed (2026-11-26, Accepted)
- **Why:** owner reports no CSV export is available. Bulk manual entry is to be avoided.
- **Approach:** opening snapshot + low-effort entry (quick-confirm from plan) + periodic holdings snapshots;
  `BrokerInput` seam lets a future export be added without changing the ledger.
- **Revisit:** Phase 0 Sharesies check.

### D-04 — Start from an opening snapshot, not full history (2026-11-26, Accepted)
- **Why:** history exists but isn't exportable; re-typing years of trades is impractical.
- **Consequences:** performance is measured from the opening date; pre-opening returns are unknown (L-04).

### D-05 — Non-NZX holdings tracked, not scored (2026-11-26, Accepted)
- **Why:** owner holds a mix incl. outside NZX; scoring them needs other data sources.

### D-06 — Scoring from free, above-board data; news as links only (2026-11-26, Accepted)
- **Why:** owner: "not paid and all above board". Automated news sentiment needs paid/AI services
  or scraping. Fundamentals for NZX are not reliably free → optional manual entry.

### D-07 — End-of-day only, no live prices (2026-11-26, Accepted)
- **Why:** NZX real-time data is licensed; no free legal live feed for an app. Weekly investing doesn't need it.

### D-08 — Email deferred (2026-11-26, Accepted) · D-09 — Tax report deferred, tax fields recorded (2026-11-26, Accepted)

### D-10 — TypeScript everywhere (2026-11-26, Accepted)
- **Why:** shared `core/` between engine and app; owner's previous project was React + TS.
- **Alternative:** Python engine + JS app — two implementations of the maths to keep in sync.

### D-11 — Scores computed client-side from published raw metrics (2026-11-26, Accepted)
- **Why:** keeps weights private, instant re-scoring, history re-computable.
- **Consequence:** a future email summary would need weights + favourites as a GitHub secret.

### D-12 — Fixed-point decimal (decimal.js), floats only for statistics (2026-11-26, Accepted)

### D-13 — Average cost (2026-11-26, Accepted)
- **Why:** matches how Sharesies shows "amount put in"; simple; NZ long-term holders generally aren't taxed on gains,
  so lot-matching (FIFO) adds complexity without benefit. **Alternative:** FIFO — could be added later as a report.

### D-14 — XIRR headline, TWR (Modified Dietz) secondary (2026-11-26, Accepted)
- **Why:** XIRR reflects your weekly contributions; TWR is the fair comparison with an index fund.

### D-15 — Append-only ledger with reversals/adjustments (2026-11-26, Accepted)

### D-16 — Plain CSV/JSON files in a vault folder, ZIP-format backups (2026-11-26, Accepted)
- **Why:** readable in decades without this app; owner wants offline/external-drive storage.

### D-17 — Default plan mode: auto-invest split with review (2026-11-26, Proposed)
- **Why:** owner already runs a Sharesies weekly auto-invest; this needs the least weekly effort and the fewest ledger entries.
  Dynamic weekly mode is also built. **Owner to confirm (O-03).**

### D-18 — "Risk" score: 10 = lowest risk (2026-11-26, Proposed)
- **Why:** every score then reads "higher = better by your criteria", so the overall score is a simple weighted average.

### D-19 — Price provider (Pending owner decision — research done 2026-11-27)
Desk research of official pricing/terms pages (not yet tested hands-on):

| Provider | Free NZX? | Free limits | Dividends | Redistribution |
|---|---|---|---|---|
| EODHD | Unconfirmed (pages conflict) | 20 calls/day, **1 year** history | Yes | Forbidden; personal use only |
| Alpha Vantage | No NZ exchange listed | 25/day; full history premium | Premium | — |
| Twelve Data | NZX (XNZE) "requires licence / not supported" | 800/day | No | "internal non-display" |
| Marketstack | Unconfirmed | 100/**month** | Yes | non-commercial |
| FMP | US-only on free (inferred) | 250/day | — | — |
| Tiingo | Not stated, likely no | 1,000/day | — | "Internal use only" |
| Yahoo / yfinance | — | — | — | Automated access forbidden → excluded |
| **Frankfurter (FX)** | n/a | no key, no daily cap | n/a | Allowed → **FX primary** |

**Finding that changes D-01/D-02:** no free provider allows republishing NZX prices in a **public** repo,
and NZX licenses redistribution. Free data also gives only ~1 year of history for ~20 tickers/day, so
"score every NZX company on 5–10 years of history" is not achievable at $0 legally.
Proposed response: see D-20.

### D-20 — Market data fetched privately, for a watchlist, with history built up over time (2026-11-27, Proposed)
- Market data is fetched **with your own free key, for your own use**, and stored **only in your vault**
  (no market data in the public repo). Public repo = code + docs only.
- Preferred route: the app fetches directly in the browser when opened (needs the provider to allow
  browser/CORS calls — Phase 0 test). Fallback: a **private** GitHub repo + Actions (free minutes) holding the data.
- Scored universe becomes a **watchlist** (holdings + favourites + core fund, up to the daily call limit, ~15–18).
- History: 1-year backfill, then grows daily. Long-run metrics show "missing (history building — available from <date>)".
  Dividend history can be typed in once per company from its investor-relations page (public facts).
- **Alternative:** a paid plan (breaks $0). **Owner chose the $0 watchlist (Option A) on 2026-11-27 → Accepted.**

### D-21 — Manual-first market data; automated provider optional (2026-11-27, Proposed)
- Owner had trouble signing up to EODHD. Marketstack checked: each symbol counts as one request, and free = 100 per month,
  so ~20 tickers daily doesn't fit ([v1 docs](https://docs.apilayer.com/marketstack/docs/api-endpoints-v1)).
- Dual-listed NZX companies on the ASX don't help: same licensing/redistribution limits, AUD prices, and it's not the line you hold.
- Proposed: **you type a weekly closing price** per watchlist company (from Sharesies, ~5 min/week), and the app builds its
  own weekly history. Dividends are entered when paid; past dividends are typed once from company investor-relations pages.
  Optional backfill: import any price history you can legitimately download by hand, via a CSV template.
- Price metrics switch to **weekly** data (e.g. volatility from weekly returns × √52) — `04` §10.1 to be updated.
- The provider adapter stays, so EODHD (or another) can be switched on later with no redesign.
- **Update 2026-11-28:** the owner can download daily price CSVs from investing.com and copy-paste dividend tables.
  Checked against a real FSF sample (2020–2026): enough for every daily price metric except the 10-year ones.
  So the plan is now: **investing.com download (~monthly) = main price source**, dividends pasted from the same site, and
  typing weekly prices = fallback. Metrics stay **daily**. Files stay in the private vault (personal use, no redistribution).
- Sample findings the importers must handle (each is a test case):
  - Saturday/Sunday rows. Many in 2022–23 are about 15% off the real price → drop and report.
  - Holiday filler rows: no volume, repeated price → drop and report.
  - "K"/"M" volume suffixes, DD/MM/YYYY dates, newest row first.
  - A 22% drop on 2026-04-01, a capital return, which the 40% detector would miss → lower `suspicious_jump_pct` to 15.
  - Dividend paste: some amounts look divided by 0.85 → flag them. Type letters O and B are ambiguous → the owner confirms
    dividend, special dividend or capital return. Ex-date 2026-04-08 vs price drop 2026-04-01 → the ex-date ↔ price-drop
    cross-check flags it. The Yield column is ignored.
- `samples/` and `market-data/` are git-ignored and blocked by the guard.

### D-22 — Dividend source priority, and splitting combined lines (2026-11-28, Accepted)
- Checking the FSF paste against declarations the owner found confirmed that investing.com can (a) divide amounts by 0.85
  and (b) **merge an ordinary and a special dividend into one line** (Mar 2026: 24c interim + 16c special shown as 0.4705882 = 0.40 ÷ 0.85).
- Priority when sources disagree: **company announcement > NZX record > aggregator sites** (investing.com, Stock Analysis, etc.).
  Aggregator figures may also be "adjusted" (one source scaled older FCG dividends by ~⅔), and some summaries mix FCG with FSF.
- The dividend preview will let the owner **split one line into several** (e.g. ordinary + special) and record which source
  confirmed each amount. Specials stay out of `div_yield_ttm` by default (`include_special_dividends_in_yield = false`).

### D-23 — Watchlist/holdings list is private (2026-11-28, Accepted)
- Earlier docs put `universe.csv` in the public repo. A list of tickers the owner holds is personal, so the universe/watchlist
  now lives **only in the vault**. The repo never contains tickers the owner holds.
- First watchlist (owner's NZX holdings): 8 companies scored, 9 funds/ETFs tracked only. Kept in the vault, not here.

### D-24 — Vault on a USB thumb drive (2026-11-28, Accepted — resolves O-02)
- Vault = a folder on the owner's USB stick (removable, NTFS, ~118 GB). Writing from the work PC was tested and works.
- The owner created `Backups/` and `Market_Data_Files/` subfolders; the app adopts these names (downloads drop-in = `Market_Data_Files`).
- `Backups/` on the same stick is for quick restores only. A **second backup location off the stick** (e.g. personal OneDrive)
  is strongly recommended, and the app will prompt for it. Thumb drives are the least reliable storage, so 2 copies in 2 places is the rule.
- Drive letter may change between PCs; the app re-asks for the folder (browser security also asks once per session).
- Update 2026-11-28: the owner set up the vault in a subfolder of the stick and moved `Backups/` and `Market_Data_Files/`
  inside it. The first end-to-end test passed: connect → set up → edit watchlist → save from Edge on the work PC.

### D-25 — First slice of Phase 2: measures, scores and corporate actions (2026-11-28, Accepted)
- Built on the owner's imported prices before loading more data by hand. New: Companies tab (ranked list + funds),
  company page (price chart, every measure with its inputs, score working), Score settings tab, corporate actions.
- **Dividend coverage** = the earliest ex-date stored for the ticker. Earlier years count as missing, not zero, because a pasted
  table may not go back further. A "complete year" is a calendar year fully after that date and before the snapshot year.
- **DPS** (dividends per share) for yield, growth, streak and cuts = ordinary + PIE distributions. Specials and capital returns
  are left out (one-offs, D-22). Total return includes specials; capital returns are handled by the price adjustment instead.
- **Snapshot date** = the latest price date across the watchlist. Each ticker uses its latest close on or before it.
- **Corporate actions** live in the vault as `corporate-actions.csv` (appended, hand-confirmed). The adjustment follows 04 §6.
  An action that can't be turned into a factor makes the metrics crossing it missing (`unadjusted_corporate_action`).
- **Big-move warnings** on a company page: a ≥ 15% day-to-day move on the adjusted series is explained by a recorded action
  (±5 days), a dividend ex-date, or a "keep" decision with a reason other than "unknown". A decision marked capital return/split
  with no recorded action still warns, because earlier prices aren't adjusted yet.
- Display-only price measures (not scored): price change 1y, 3y and 5y per year, and price vs 200-day average ("trend").
- Liquidity needs ≥ 20 trading days (the spec only set the volume rule); NZX holidays aren't known yet, so "5 trading days" counts weekdays.
- First run on the owner's data: all scores show Insufficient data, as expected. 6 companies had only a 1-month price download,
  and no dividends are loaded yet. Volatility (a ranked measure) needs at least 5 companies with a year of prices.

### D-26 — dividends.co.nz paste reader; dividends in another currency (2026-11-28, Accepted)
- The dividend paste screen now reads dividends.co.nz tables as well as investing.com, and detects which one was pasted.
  Manual copying for personal reference only (the site forbids scraping, D-21). Only ex-date, pay date and amount are used.
- Amounts like "AUD 0.83" keep their currency; "$0.814" (no currency stated) gets a warning and defaults to the watchlist currency.
- Older history can list one dividend twice, 1–3 days apart (~2.4% apart). The earlier-dated row is flagged as a likely
  duplicate; one button removes them all after review. Weekend ex-dates are flagged.
- Kinds aren't given by the site, so every row starts unconfirmed; one button sets all unconfirmed rows to Ordinary (PIE for funds).
- Dividends in a different currency from the price (ANZ: AUD dividends, NZD price on NZX) can't be used for yield or total
  return until exchange rates are loaded (Phase 1 FX), so those show `currency_mismatch`. Growth and cuts compare only the
  run of years, ending last year, in which every dividend is in one currency. Streak is currency-independent.

### D-27 — Exchange rates from Frankfurter v2 (2026-11-28, Accepted)
- Source: `https://api.frankfurter.dev/v2/rates?base=AUD&quotes=NZD&from=…&to=…` (free, no key, open data, CORS allowed,
  so the browser app calls it directly). v1 is marked deprecated, so v2 is used. v2 returns every calendar day (weekends included).
- Stored in the vault as `fx/<BASE>-<QUOTE>.csv` (schema `fx v1`). Rates are kept exactly as received; stored rates are never
  overwritten (differences reported). The update stops at yesterday because today's rate can still change.
- Conversion (04 §7): a dividend in another currency is converted at the rate on the latest stored date ≤ its ex-date,
  no more than 7 days earlier; otherwise the metric is missing with the reason. The working shows each conversion.
- Only pairs actually needed are fetched: dividend currency → the ticker's price currency (today: AUD → NZD for ANZ).
- Check: ANZ Nov 2026 AUD 0.83 × 1.2286 = NZD 1.0197, against investing.com's 1.0221, which confirms D-26's finding that
  investing.com shows converted amounts. Yield 4.31% on the 27 Nov 2026 close.
