/**
 * Fixed-point decimal helpers (docs/04-calculation-rules.md §1–2).
 * All money/price/unit values travel as decimal STRINGS and are only ever
 * turned into Decimal objects here — never into JavaScript numbers.
 */
import { Decimal as DecimalBase } from "decimal.js";

/** Project-wide Decimal: 34 significant digits, half-up rounding (04 §1.1, §2). */
export const Dec = DecimalBase.clone({ precision: 34, rounding: DecimalBase.ROUND_HALF_UP });
export type Dec = InstanceType<typeof Dec>;

const PLAIN_DECIMAL = /^-?\d+(\.\d+)?$/;

/**
 * Strictly parse a plain decimal string ("12", "-0.5", "1234.50").
 * Rejects thousands separators, currency symbols, exponents and blanks (04 §11 "Money").
 */
export function parseDec(text: string): Dec | null {
  const t = text.trim();
  if (!PLAIN_DECIMAL.test(t)) return null;
  return new Dec(t);
}

/** Canonical string form: no exponent, no trailing zeros beyond what the value needs. */
export function decToString(value: Dec): string {
  return value.toFixed();
}

/** Round half-up to a fixed number of decimal places and return the string (e.g. cents = 2). */
export function roundTo(value: Dec, dp: number): string {
  return value.toFixed(dp, Dec.ROUND_HALF_UP);
}
