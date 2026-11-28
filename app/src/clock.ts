/** The app layer owns the clock; core logic is always given "now" (docs/02 §5). */

/** Local time with offset, e.g. "2026-11-28T17:05:12+13:00" (docs/03 §1 timestamp rule). */
export function nowStamp(d = new Date()): string {
  const pad = (n: number) => String(Math.abs(n)).padStart(2, "0");
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` +
    `${sign}${pad(Math.trunc(off / 60))}:${pad(off % 60)}`
  );
}

/** Today's local calendar date, "YYYY-MM-DD". */
export function today(d = new Date()): string {
  return nowStamp(d).slice(0, 10);
}
