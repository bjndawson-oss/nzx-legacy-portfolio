# Known limitations

Honest list of what the app can't do, or does only approximately. Each has a mitigation where one exists.

| # | Limitation | Effect | Mitigation |
|---|---|---|---|
| L-01 | **Not advice.** Scores only reflect the metrics and weights you chose, applied to past data. | High scores say nothing about future returns. | Labelled everywhere; no buy/sell language. |
| L-02 | **End-of-day prices only**, possibly delayed by a day if a run is late. | No live prices. | Price date shown everywhere; links to Sharesies/nzx.com for live prices. |
| L-03 | **Free data may be incomplete or change terms.** Coverage of NZX small caps, dividends and imputation data is often patchy. | Missing metrics, stale tickers. | Missing shown explicitly; manual CSV fallback; pluggable providers. |
| L-04 | **No Sharesies export (assumed).** History before the opening snapshot isn't itemised. | Performance starts from the opening date; past trades unknown. | Opening snapshot carries units + cost base; add an export adapter if one appears. |
| L-05 | **Manual entry can contain typos.** | Wrong units/costs. | Exact reconciliation against Sharesies snapshots; append-only corrections. |
| L-06 | **Uninvested Sharesies wallet cash isn't tracked.** | Performance is for holdings only. | "Contributions to date" shown separately. |
| L-07 | **GitHub Actions schedules can run late, skip under load, and are disabled after 60 days without repo activity** (public repos). | Stale data. | Data-status page shows the last run date; app warns when data is > 3 trading days old; re-enable in one click. |
| L-08 | **Corporate actions need your confirmation.** The engine only flags suspicious jumps. | Unconfirmed splits make metrics wrong. | Affected metrics are marked missing/warned until confirmed. |
| L-09 | **Fundamentals (debt, earnings) are manual.** | Scores use mostly price/dividend history unless you enter figures. | Manual metrics are off by default; prompted only for favourites + holdings. |
| L-10 | **News isn't analysed.** | Scores ignore recent announcements. | Links to NZX announcements/news; optional manual news flag. |
| L-11 | **Browser-dependent storage.** Folder access works in Edge/Chrome only; work PC policy may block USB drives or clear browser data. | Data could seem "lost" in the browser. | Real files in the vault folder + dated backups in a second place; restore drill in Phase 4. |
| L-12 | **No tax calculations** (FIF, IR3). Offshore holdings above NZ$50k cost may fall under FIF rules. | App isn't a tax tool. | Sharesies tax statements; dividends recorded with full tax fields for a later report. |
| L-13 | **Non-NZX holdings aren't scored**, and FX uses reference rates, not Sharesies' exact rate, for valuation. | Small differences in NZD values. | Cost base uses Sharesies' actual NZD amount where entered. |
| L-14 | **Score history uses today's weights** on old snapshots. | "History" isn't what you saw at the time. | Score-log keeps what was actually shown for favourites. |
| L-15 | **Single user, single vault.** No sync between devices. | Using two PCs needs backup/restore. | Backup file is portable. |
| L-16 | **Statistics use floating point** (volatility, XIRR). | Tiny last-digit differences vs Excel. | Rounded to 6 dp; tests use tolerance only for these. |
