/**
 * Reader for a dividend table copy-pasted from investing.com (DECISIONS D-21).
 *
 * The pasted text arrives with records split oddly across lines, e.g.
 *   Sep 30, 2026<TAB>0.3882352<TAB>
 *   O
 *   Oct 15, 2026<TAB>32.41%
 * so the reader works on the text as a stream of tokens, not line by line.
 * Every fragment it can't read is reported — nothing is skipped silently.
 *
 * Results are DRAFTS for the owner to review: the site's type letters are
 * ambiguous (O/B can be a dividend or a capital return), and some amounts look
 * scaled (e.g. 0.4705882 = 0.40 ÷ 0.85), so those get warnings. The Yield column is ignored.
 */
import { parseMonthNameDate, type IsoDate } from "../dates.ts";
import { Dec, decToString, parseDec } from "../money/decimal.ts";

export const INVESTING_DIVIDENDS_SOURCE = "investing.com-paste";

export type DividendKindSuggestion = "ordinary" | "unconfirmed";

export interface DividendDraft {
  exDate: IsoDate;
  payDate: IsoDate;
  amountPerShare: string;
  /** Letter shown by the site (F, I, O, B …) or "" if none. Kept for the record. */
  siteType: string;
  /** F (final) / I (interim) → ordinary. Anything else needs the owner to confirm the kind. */
  suggestedKind: DividendKindSuggestion;
  warnings: string[];
  source: string;
  /** Currency code shown by the site ("AUD"), or absent/"" if not stated */
  currency?: string;
  /** Probably the same payment as a neighbouring row */
  likelyDuplicate?: boolean;
}

export interface DividendPasteResult {
  ok: boolean;
  /** Newest first, as pasted. */
  drafts: DividendDraft[];
  errors: { message: string }[];
}

const DATE = String.raw`[A-Z][a-z]{2} \d{1,2}, \d{4}`;
const RECORD = new RegExp(
  String.raw`(${DATE})\s+(\S+)\s+(?:([A-Z])\s+)?(${DATE})(?:\s+(-?[\d.,]+%|--|-))?`,
  "g",
);
const HEADER = /Ex-Dividend Date\s+Dividend\s+Type\s+Payment Date\s+Yield/i;

/** Gross-up factors an amount might have been divided by (NZ 28% company tax → 0.72; 0.85 seen in real data). */
const SCALE_FACTORS = ["0.85", "0.72"];

function scaleWarning(amount: Dec): string | null {
  if (amount.decimalPlaces() <= 4) return null;
  for (const f of SCALE_FACTORS) {
    const product = amount.times(f);
    const cents = product.toDecimalPlaces(2);
    if (product.minus(cents).abs().lt("0.000001")) {
      return `Amount looks scaled: ${decToString(amount)} ≈ ${cents.toFixed(2)} ÷ ${f}. The cash dividend declared may be ${cents.toFixed(2)} — check the company announcement.`;
    }
  }
  return `Unusual precision (${amount.decimalPlaces()} decimal places) — check the company announcement.`;
}

export function readInvestingDividendPaste(text: string): DividendPasteResult {
  const errors: DividendPasteResult["errors"] = [];
  const drafts: DividendDraft[] = [];
  const body = text.replace(HEADER, " ");

  let cursor = 0;
  const reportGap = (upTo: number) => {
    const gap = body.slice(cursor, upTo).trim();
    if (gap !== "") errors.push({ message: `Couldn't read this part of the paste: "${gap.slice(0, 80)}"` });
  };

  for (const m of body.matchAll(RECORD)) {
    reportGap(m.index);
    cursor = m.index + m[0].length;

    const [, exText = "", amountText = "", siteType = "", payText = ""] = m;
    const exDate = parseMonthNameDate(exText);
    const payDate = parseMonthNameDate(payText);
    const amountClean = amountText.replace(/,/g, "");
    const amount = parseDec(amountClean);
    if (exDate === null || payDate === null) {
      errors.push({ message: `Invalid date in "${m[0].trim()}"` });
      continue;
    }
    if (amount === null || amount.lte(0)) {
      errors.push({ message: `${exText}: amount "${amountText}" is not a positive number` });
      continue;
    }

    const warnings: string[] = [];
    if (payDate < exDate) warnings.push(`Payment date ${payDate} is before the ex-date ${exDate}.`);
    const scaled = scaleWarning(amount);
    if (scaled) warnings.push(scaled);
    const suggestedKind: DividendKindSuggestion = siteType === "F" || siteType === "I" ? "ordinary" : "unconfirmed";
    if (suggestedKind === "unconfirmed") {
      warnings.push(
        `Type "${siteType || "blank"}" is ambiguous — please confirm: ordinary dividend, special dividend or capital return.`,
      );
    }

    const duplicate = drafts.find((d) => d.exDate === exDate && amount.eq(d.amountPerShare));
    if (duplicate) {
      errors.push({ message: `${exDate}: the same dividend appears twice — second copy ignored` });
      continue;
    }

    drafts.push({
      exDate,
      payDate,
      amountPerShare: amountClean, // kept exactly as written (e.g. "0.40")
      siteType,
      suggestedKind,
      warnings,
      source: INVESTING_DIVIDENDS_SOURCE,
    });
  }
  reportGap(body.length);

  if (drafts.length === 0 && errors.length === 0) errors.push({ message: "No dividends found in the paste" });
  return { ok: errors.length === 0, drafts, errors };
}
