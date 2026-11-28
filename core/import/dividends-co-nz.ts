/**
 * Reader for a dividend-history table copy-pasted from dividends.co.nz (manual copying for personal
 * reference is allowed by the site's terms; automated scraping is not, see D-21).
 *
 *   Ex Dividend Date  Payable Date  Cash Dividend / Share  Amount Change  Adjusted Price  Close Price
 *   12/11/2026        18/12/2026    AUD 0.83NZX notice     1.51%
 *   14/11/2016        N/A           $0.794                 -2.45%         19.34           29.42
 *
 * Dates are day-first. The amount may carry a currency ("AUD 0.83") or just "$" (currency not stated),
 * and may run straight into a link label ("NZX notice"). Only ex-date, pay date and amount are used;
 * the change/adjusted/close columns are ignored.
 *
 * Older history sometimes lists the same dividend twice, one or two days apart, with amounts ~2.4%
 * apart. Those pairs are marked as likely duplicates for you to resolve (nothing is dropped silently).
 */
import { daysBetween, isWeekend, parseDayMonthYear } from "../dates.ts";
import { parseDec } from "../money/decimal.ts";
import type { DividendDraft, DividendPasteResult } from "./investing-dividends.ts";

export const DIVIDENDS_CO_NZ_SOURCE = "dividends.co.nz-paste";

const HEADER = /Ex Dividend Date\s+Payable Date\s+Cash Dividend/i;
const ROW = /^(\d{1,2}\/\d{1,2}\/\d{4})\s+(\d{1,2}\/\d{1,2}\/\d{4}|N\/A|-)\s+(?:([A-Z]{3})\s*)?(\$)?(\d+(?:\.\d+)?)(.*)$/;

/** True if the text looks like a dividends.co.nz table (header, or rows starting DD/MM/YYYY DD/MM/YYYY|N/A). */
export function looksLikeDividendsCoNz(text: string): boolean {
  if (HEADER.test(text)) return true;
  return text.split(/\r?\n/).some((l) => ROW.test(l.trim()));
}

export function readDividendsCoNzPaste(text: string): DividendPasteResult {
  const drafts: DividendDraft[] = [];
  const errors: { message: string }[] = [];

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || HEADER.test(line)) continue;
    const m = ROW.exec(line);
    const ex = m ? parseDayMonthYear(m[1] ?? "") : null;
    const amount = m ? parseDec(m[5] ?? "") : null;
    if (!m || !ex || !amount) {
      errors.push({ message: `Couldn't read this line: "${line.slice(0, 80)}"` });
      continue;
    }
    const pay = m[2] && /^\d/.test(m[2]) ? parseDayMonthYear(m[2]) : "";
    if (pay === null) {
      errors.push({ message: `Couldn't read the payable date on: "${line.slice(0, 80)}"` });
      continue;
    }
    const warnings: string[] = [];
    const currency = m[3] ?? "";
    if (!currency) warnings.push("The site shows \"$\" without a currency. Check whether this is NZD or another currency.");
    if (isWeekend(ex)) warnings.push("Ex-date falls on a weekend, which is unusual. Check it.");
    if (pay && pay < ex) warnings.push("Paid before the ex-date. One of the dates is probably wrong.");
    drafts.push({
      exDate: ex, payDate: pay, amountPerShare: m[5] ?? "", currency, siteType: "", suggestedKind: "unconfirmed",
      warnings, source: DIVIDENDS_CO_NZ_SOURCE,
    });
  }

  // Likely duplicates: two rows 1–3 days apart. The later-dated one is usually the real ex-date.
  const sorted = [...drafts].sort((a, b) => (a.exDate < b.exDate ? -1 : 1));
  for (let i = 1; i < sorted.length; i++) {
    const earlier = sorted[i - 1]!;
    const later = sorted[i]!;
    const gap = daysBetween(earlier.exDate, later.exDate);
    if (gap >= 1 && gap <= 3) {
      earlier.warnings.push(`Likely the same dividend as ${later.exDate} (${later.amountPerShare}), listed twice. Remove one of them.`);
      earlier.likelyDuplicate = true;
    }
  }

  // The site lists exact duplicates sometimes; report those as errors to resolve
  const seen = new Map<string, number>();
  for (const d of drafts) seen.set(d.exDate, (seen.get(d.exDate) ?? 0) + 1);
  for (const [date, n] of seen) if (n > 1) errors.push({ message: `${date} appears ${n} times in the paste` });

  return { ok: errors.length === 0, drafts, errors };
}
