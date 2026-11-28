# NZX Legacy Portfolio (working title)

> **Personal research and record-keeping tool. Not financial advice.**
> This app ranks companies by criteria *you* choose and records what *you* did.
> It never tells you to buy or sell, never predicts prices, and never trades.

## What it is

A personal helper for building a long-term share portfolio through regular weekly
investing. It:

- **Plans** — shows how this week's (or this month's) contribution would be split
  across your holdings to move them toward the target weights you set.
- **Scores** — gives every NZX-listed company three scores (Opportunity, Risk,
  Longevity, 0–10) plus an overall score, built only from metrics and weights you
  choose, with the full working shown.
- **Tracks** — holdings, cost base, value, contributions, dividends (incl.
  imputation credits) and performance over time.
- **Records** — keeps plain, durable CSV/JSON records that will still be readable in
  30 years without this app.

## What it is NOT

| Not this | Why it matters |
|---|---|
| A broker | It never places trades. You trade manually in Sharesies. |
| Connected to your broker | It never holds broker usernames, passwords or API keys. |
| Financial advice | Scores are "ranked by your criteria". No buy/sell calls, no price targets. |
| Auto-trading / a controller | Every decision and every trade is yours. |
| A live market screen | End-of-day prices only. Live prices: use Sharesies or nzx.com. |
| An inheritance tool | The *records* are built to last decades; inheritance itself is out of scope. |

## Status

| Item | State |
|---|---|
| Planning docs | **Draft v0.1 — 2026-11-26**, awaiting owner review |
| Phase 0 (setup + checks) | Not started — blocked on the confirm list below |
| Code | None written |

## Reading order

1. `00-README.md` — this file
2. `01-requirements.md` — what it must do (numbered FRs/NFRs)
3. `02-architecture.md` — how it's put together, and why it costs $0
4. `03-data-model.md` — every record and file format
5. `04-calculation-rules.md` — the exact maths (money, cost base, performance, allocation, scoring)
6. `04b-config-reference.md` — every setting you can change
7. `05-build-plan.md` — phases, each with tested exit criteria
8. `DECISIONS.md` — decision log (why things are the way they are)
9. `KNOWN_LIMITATIONS.md` — honest list of what it can't do

## Decisions already made (2026-11-26)

Full reasoning in `DECISIONS.md`.

| # | Decision |
|---|---|
| D-01 | Cost must be $0: GitHub Actions + public GitHub repo + GitHub Pages + your PC. |
| D-02 | Public/private split: market data is public on GitHub; **all personal data stays on your PC / external drive only.** |
| D-03 | Broker is **Sharesies**. No CSV export is assumed. Records are entered through a low-effort "confirm" form and periodic holdings snapshots, not bulk import. |
| D-04 | You already have holdings and a weekly auto-invest. History starts with an **opening snapshot** (units + amount put in per holding) on a chosen date. |
| D-05 | Holdings outside the NZX (e.g. ASX, US, managed funds) are **tracked** but **not scored** in v1. |
| D-06 | Scoring uses **free, above-board data only**: price and dividend history (automatic) plus optional figures you type in from annual reports. News is **links only** — not scored automatically. |
| D-07 | No live prices. End-of-day only. |
| D-08 | Email/notifications deferred. Alerts are on-screen only in v1. |
| D-09 | Tax reports are deferred (Sharesies handles tax), but dividends are recorded with all tax fields so a report can be added later. |
| D-10 | One language (TypeScript) for the data engine and the app, so the maths is written and tested once. |
| D-11 | Scores are calculated **in your browser** from published raw metrics, using your private weights. |
| D-12 | Money is fixed-point decimal everywhere. Never floating point. |
| D-13 | Cost base method: **average cost**. |
| D-14 | Performance: **money-weighted return (XIRR)** as the headline, **time-weighted return** alongside for comparing to an index. |
| D-15 | Ledger is append-only. Corrections are new, logged adjustment entries. |

## Open decisions (with the default used meanwhile)

| # | Question | Default until you decide |
|---|---|---|
| O-01 | Which free price provider? (terms + NZX coverage must be verified) | Decided in Phase 0 spike. Manual price CSV always available as fallback. |
| O-02 | Where does your private data folder live — external drive, personal OneDrive, or work PC? | External drive folder, with backups also to a second location. Confirm the work PC allows USB drives. |
| O-03 | Weekly plan: **static** (keep Sharesies auto-invest, app suggests a new % split when drift is too big) or **dynamic** (app gives exact $ per holding each week; you place orders manually)? | **Static with review** (lowest effort; works with your existing auto-invest). Dynamic mode built too, switchable. |
| O-04 | Target weights: core vs satellites | 70% core fund(s) / 30% individual companies, satellites equal-weight. You will change these. |
| O-05 | How often you update holdings from Sharesies | Monthly snapshot (≈5 minutes), plus optional weekly "confirm buys". |
| O-06 | Scoring universe for manual (annual-report) figures | Favourites + current holdings only. Automatic metrics cover all NZX ordinary shares. |
| O-07 | "Risk" score direction | 10 = **lowest** risk, so higher is always "better by your criteria" for every score. |
| O-08 | Starting metric set and weights | Set listed in `04b-config-reference.md` §4. All editable in the UI. |
| O-09 | Score-change alert threshold | 1.0 point week-on-week on any of the 4 scores. |
| O-10 | Fee model to plan with | Configurable (% with min/cap, or $0 if on a Sharesies plan). You enter your actual fee terms. |

## Disclaimer text (shown in-app)

> NZX Legacy Portfolio is a personal research and record-keeping tool. It is not
> financial advice and does not recommend buying or selling any investment.
> Scores rank companies only by criteria you have chosen and may be based on
> incomplete or delayed data. Always check figures against your broker.
