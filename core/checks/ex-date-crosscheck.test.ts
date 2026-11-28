import { describe, expect, it } from "vitest";
import { crossCheckExDates } from "./ex-date-crosscheck.ts";

// Invented prices (safe to commit), shaped like a capital return listed with the wrong ex-date.
const closes = [
  { date: "2026-03-30", close: "9.00" },
  { date: "2026-03-31", close: "9.10" },
  { date: "2026-04-01", close: "7.10" }, // real fall of 2.00
  { date: "2026-04-02", close: "7.12" },
  { date: "2026-04-07", close: "7.15" },
  { date: "2026-04-13", close: "6.95" },
  { date: "2026-04-14", close: "7.30" },
];

describe("ex-date cross-check", () => {
  it("is consistent when the price falls by roughly the dividend on the ex-date", () => {
    const [c] = crossCheckExDates([{ exDate: "2026-04-01", amountPerShare: "2.00" }], closes);
    expect(c).toMatchObject({ status: "consistent", tradingDayUsed: "2026-04-01", fallOnExDate: "2.0000" });
  });

  it("points to the real fall when the listed ex-date looks wrong", () => {
    const [c] = crossCheckExDates([{ exDate: "2026-04-08", amountPerShare: "2.00" }], closes);
    expect(c?.status).toBe("mismatch");
    expect(c?.tradingDayUsed).toBe("2026-04-13"); // first trading day on/after the ex-date
    expect(c?.biggestNearbyFall).toEqual({ date: "2026-04-01", fall: "2.0000" });
    expect(c?.message).toContain("Is the ex-date really 2026-04-08?");
  });

  it("says when the price rose instead of fell", () => {
    const [c] = crossCheckExDates([{ exDate: "2026-04-14", amountPerShare: "0.10" }], closes, { windowTradingDays: 0 });
    expect(c?.status).toBe("mismatch");
    expect(c?.message).toContain("rose 0.35");
  });

  it("reports no price data rather than guessing", () => {
    const [before, after] = crossCheckExDates(
      [{ exDate: "2015-04-08", amountPerShare: "0.10" }, { exDate: "2030-01-01", amountPerShare: "0.10" }],
      closes,
    );
    expect(before?.status).toBe("no_price_data"); // first price row has no previous close
    expect(after?.status).toBe("no_price_data");
  });

  it("does not depend on the order of the price rows", () => {
    const shuffled = [...closes].reverse();
    expect(crossCheckExDates([{ exDate: "2026-04-01", amountPerShare: "2.00" }], shuffled)[0]?.status).toBe("consistent");
  });
});
