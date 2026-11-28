# 04b — Configuration reference

Every setting you can change. **Where** says which file holds it:
`settings` / `scoring` = your private vault (`settings.json`, `scoring-config.json`),
`engine` = public repo (`engine/config.json`), `universe` = `public-data/universe.csv`.
Defaults are starting points only — not recommendations.

## 1. Data engine (public)

| Setting | Where | Default | Meaning |
|---|---|---|---|
| `schedule_utc` | engine (workflow cron) | `0 7 * * 1-5` and retry `0 18 * * 1-5` | 07:00 UTC = 7–8 pm NZ time (after NZX close in both NZST and NZDT); the 18:00 UTC retry only fills gaps |
| `providers_order` | engine | set in Phase 0 | global default source order |
| `provider_limits` | engine | from provider terms | max requests per day/minute; the run stops cleanly at the limit |
| `history_start` | engine | `2010-01-01` (or what the free tier allows) | earliest date to backfill |
| `suspicious_jump_pct` | engine | `15` | day-to-day move that triggers a "please explain" flag (was 40; lowered 2026-11-28 after the FSF capital return, a 22% move, would have been missed). A spike that reverts next day is labelled "likely bad data" |
| `metrics_snapshot_weekday` | engine | `friday` | which run produces the weekly metric snapshot |
| `cut_tolerance_pct` | engine | `5` | a dividend cut is a fall of more than this % year-on-year |
| `include_special_dividends_in_yield` | engine | `false` | count special dividends in `div_yield_ttm` |
| `sources`, `provider_symbols`, `listed_date`, `status` | universe | per ticker | see `03` §2.1 |

## 2. Contribution & plan

| Setting | Where | Default | Meaning |
|---|---|---|---|
| `contribution.amount` | settings | — (you enter) | NZD per period |
| `contribution.frequency` | settings | `weekly` | `weekly` / `fortnightly` / `monthly` |
| `plan_mode` | settings | `auto_invest_split` | or `dynamic` (see `04` §9) |
| `targets[]` | settings | 70% core / 30% satellites, split equally | ticker, role (`core`/`satellite`), target % (must total 100.00) |
| `min_order` | settings | `0.00` | smallest single buy to suggest (dynamic mode) |
| `fee_model.kind` | settings | `none` | `none` / `percent_capped` |
| `fee_model.percent`, `min`, `cap` | settings | `0` | your actual Sharesies terms |
| `drift_threshold_pct` | settings | `3.00` | percentage points from target before a new split is suggested |
| `review_every_weeks` | settings | `4` | auto-invest review horizon |
| `split_dp` | settings | `0` | decimal places allowed in the auto-invest % split |

## 3. Portfolio & valuation

| Setting | Where | Default | Meaning |
|---|---|---|---|
| `opening_date` | settings | — (you choose) | date of your opening snapshot |
| `stale_after_trading_days` | settings | `5` | price age that triggers an amber flag |
| `snapshot_reminder_days` | settings | `31` | nudge to type in a holdings snapshot |
| `performance.default_period` | settings | `since_opening` | also 1y, 3y, 5y, tax year, custom |
| `dividend_crosscheck_pct` | settings | `1.0` | expected vs entered dividend difference that gets flagged |
| `tax_year_start` | settings | `04-01` | NZ tax year start (MM-DD) |

## 4. Scoring

### 4.1 Per score

| Setting | Default | Meaning |
|---|---|---|
| `scores.<score>.min_coverage_pct` | `60` | below this → "Insufficient data" |
| `overall.weights` | Opportunity 1, Risk 1, Longevity 1 | relative weights of the 3 scores |
| `overall.min_coverage_pct` | `67` | needs ≥ 2 of 3 scores at equal weights |
| `manual_max_age_months` | `18` | older manual metrics count as missing |
| `alerts.score_change_threshold` | `1.0` | week-on-week change that is flagged |
| `favourites[].alert_threshold_override` | — | per-favourite override |

### 4.2 Starting metric set (every value editable in the UI)

| Score | Metric | Weight | Normalise | lo / hi or bands | Missing rule |
|---|---|---|---|---|---|
| Opportunity | `div_yield_ttm` | 3 | linear, higher | 0.00 / 0.08 | exclude |
| Opportunity | `price_vs_5y_avg` | 2 | linear, lower | 0.70 / 1.30 | exclude |
| Opportunity | `pos_52w` | 1 | linear, lower | 0.00 / 1.00 | exclude |
| Opportunity | `div_growth_5y` | 2 | linear, higher | −0.05 / 0.10 | exclude |
| Risk | `volatility_1y` | 3 | percentile, lower | — | exclude |
| Risk | `max_drawdown_5y` | 2 | linear, lower | 0.10 / 0.60 | exclude |
| Risk | `liquidity_90d` | 1 | percentile, higher | — | exclude |
| Risk | `debt_to_equity` *(manual)* | 0 (off) | linear, lower | 0.0 / 2.0 | exclude |
| Risk | `interest_cover` *(manual)* | 0 (off) | linear, higher | 1.5 / 10 | exclude |
| Longevity | `years_listed` | 2 | linear, higher | 2 / 30 | exclude |
| Longevity | `div_streak` | 3 | linear, higher | 0 / 15 | exclude |
| Longevity | `div_cuts_10y` | 2 | linear, lower | 0 / 4 | exclude |
| Longevity | `total_return_10y` | 1 | linear, higher | −0.02 / 0.12 | exclude |
| Longevity | `profitable_years_10` *(manual)* | 0 (off) | linear, higher | 5 / 10 | exclude |
| Longevity | `payout_ratio` *(manual)* | 0 (off) | bands | ≤0.3→6, ≤0.7→10, ≤0.9→6, else→2 | exclude |
| any | `news_flag` *(manual)* | 0 (off) | linear, higher | −2 / +2 | exclude |

Manual metrics start at weight 0, so they don't create "missing" noise until you start entering them.

### 4.3 Scoring universe

| Setting | Default | Meaning |
|---|---|---|
| Scored | `type=equity` on NZX, `status=active` | ETFs, funds, bonds and non-NZX are tracked but not scored |
| Manual-metric list | favourites + holdings | companies where the UI prompts you for annual-report figures |

## 5. Vault, backup & display

| Setting | Where | Default | Meaning |
|---|---|---|---|
| `vault.location` | browser (remembered handle) | you pick | e.g. `E:\NZX-Legacy-Vault` |
| `backup.location` | browser (remembered handle) | you pick | must differ from the vault location |
| `backup.warn_after_days` | settings | `7` | amber warning age |
| `backup.keep_last` | settings | `20` | older backup files are listed, but never auto-deleted (you choose) |
| `display.date_format` | settings | `DD MMM YYYY` | display only; files always store ISO dates |
| `display.theme` | settings | `system` | light / dark / system |
