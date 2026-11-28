import { useEffect, useMemo, useRef, useState } from "react";
import { addYears } from "../../../core/dates.ts";
import { adjustPrices, type CorporateAction } from "../../../core/market/corporate-actions.ts";
import type { StoredPrice } from "../../../core/market/store.ts";
import { showDate } from "../analysis.ts";

type Range = "1Y" | "3Y" | "5Y" | "All";
const RANGES: Range[] = ["1Y", "3Y", "5Y", "All"];
const H = 260;
const M = { top: 12, right: 12, bottom: 26, left: 52 };

/** Nice round tick values covering [lo, hi]. */
function ticks(lo: number, hi: number, count = 5): number[] {
  const span = hi - lo || Math.abs(hi) || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Number(v.toFixed(10)));
  return out;
}

export function PriceChart({ prices, actions, ticker }: { prices: StoredPrice[]; actions: CorporateAction[]; ticker: string }) {
  const [range, setRange] = useState<Range>("5Y");
  const [adjusted, setAdjusted] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const [width, setWidth] = useState(800);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => e && setWidth(Math.max(300, e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const all = useMemo(
    () => adjustPrices(prices.map((p) => ({ date: p.date, close: p.close })), actions).points.map((p) => ({ date: p.date, raw: Number(p.close), adj: p.adjusted.toNumber() })),
    [prices, actions],
  );
  const last = all.at(-1);
  if (!last) return <p className="muted">No prices stored yet. Import a price file under Import data.</p>;

  const from = range === "All" ? "" : addYears(last.date, -Number(range[0]));
  const pts = all.filter((p) => p.date >= from);
  const val = (p: (typeof pts)[number]) => (adjusted ? p.adj : p.raw);
  const vals = pts.map(val);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const pad = (hi - lo) * 0.05 || hi * 0.05;
  const yt = ticks(lo - pad, hi + pad);
  const y0 = Math.min(lo - pad, yt[0] ?? lo);
  const y1 = Math.max(hi + pad, yt.at(-1) ?? hi);
  const t0 = Date.parse(pts[0]!.date);
  const t1 = Date.parse(last.date);
  const iw = width - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const x = (date: string) => M.left + (t1 === t0 ? iw / 2 : ((Date.parse(date) - t0) / (t1 - t0)) * iw);
  const y = (v: number) => M.top + ih - ((v - y0) / (y1 - y0)) * ih;
  const path = pts.map((p, i) => `${i ? "L" : "M"}${x(p.date).toFixed(1)},${y(val(p)).toFixed(1)}`).join("");

  // x ticks: years for long ranges, months for 1Y
  const xt: { date: string; label: string }[] = [];
  const firstYear = Number(pts[0]!.date.slice(0, 4));
  const lastYear = Number(last.date.slice(0, 4));
  if (range === "1Y" || lastYear - firstYear < 2) {
    for (let d = new Date(`${pts[0]!.date.slice(0, 7)}-01T00:00:00Z`); d.getTime() <= t1; d.setUTCMonth(d.getUTCMonth() + 2)) {
      const iso = d.toISOString().slice(0, 10);
      if (Date.parse(iso) >= t0) xt.push({ date: iso, label: d.toLocaleDateString("en-NZ", { month: "short", year: "2-digit", timeZone: "UTC" }) });
    }
  } else {
    const step = lastYear - firstYear > 6 ? 2 : 1;
    for (let yv = firstYear + 1; yv <= lastYear; yv += step) xt.push({ date: `${yv}-01-01`, label: String(yv) });
  }

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const t = t0 + ((e.clientX - rect.left - M.left) / iw) * (t1 - t0);
    let a = 0;
    let b = pts.length - 1;
    while (b - a > 1) {
      const mid = (a + b) >> 1;
      if (Date.parse(pts[mid]!.date) < t) a = mid;
      else b = mid;
    }
    setHover(Math.abs(Date.parse(pts[a]!.date) - t) < Math.abs(Date.parse(pts[b]!.date) - t) ? a : b);
  };
  const h = hover !== null ? pts[hover] : undefined;
  const visibleActions = actions.filter((a) => a.effectiveDate >= pts[0]!.date && a.effectiveDate <= last.date);
  const fmt = (v: number) => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2));

  return (
    <div>
      <div className="chart-controls">
        <div className="subtabs" role="group" aria-label="Date range">
          {RANGES.map((r) => (
            <button key={r} className={r === range ? "tab active" : "tab"} onClick={() => setRange(r)}>{r}</button>
          ))}
        </div>
        <label className="small">
          <input type="checkbox" className="check" checked={adjusted} onChange={(e) => setAdjusted(e.target.checked)} /> Adjust for corporate actions
          {actions.length === 0 && <span className="muted"> (none recorded)</span>}
        </label>
      </div>
      <div ref={box} className="chart-box">
        <svg width={width} height={H} role="img" aria-label={`${ticker} closing price chart`} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
          {yt.map((v) => (
            <g key={v}>
              <line x1={M.left} x2={width - M.right} y1={y(v)} y2={y(v)} className="grid-line" />
              <text x={M.left - 6} y={y(v)} className="axis-label" textAnchor="end" dominantBaseline="middle">{fmt(v)}</text>
            </g>
          ))}
          {xt.map((t) => (
            <text key={t.date} x={x(t.date)} y={H - 6} className="axis-label" textAnchor="middle">{t.label}</text>
          ))}
          {visibleActions.map((a) => (
            <g key={a.effectiveDate + a.type}>
              <line x1={x(a.effectiveDate)} x2={x(a.effectiveDate)} y1={M.top} y2={M.top + ih} className="marker-line" />
              <text x={x(a.effectiveDate) + 4} y={M.top + 10} className="axis-label">{a.type.replace("_", " ")}</text>
            </g>
          ))}
          <path d={path} className="price-line" />
          {h && (
            <g>
              <line x1={x(h.date)} x2={x(h.date)} y1={M.top} y2={M.top + ih} className="crosshair" />
              <circle cx={x(h.date)} cy={y(val(h))} r={4} className="price-dot" />
            </g>
          )}
        </svg>
        {h && (
          <div className="chart-tip" style={{ left: Math.min(x(h.date) + 10, width - 170), top: 8 }}>
            <strong>{showDate(h.date)}</strong>
            <div>Close {h.raw.toFixed(2)}</div>
            {Math.abs(h.adj - h.raw) > 1e-9 && <div className="muted">Adjusted {h.adj.toFixed(4)}</div>}
          </div>
        )}
      </div>
      <p className="small muted">
        Daily closing price{adjusted ? ", adjusted to today's basis for recorded corporate actions" : " as traded"}. {pts.length} trading days, {showDate(pts[0]!.date)} to {showDate(last.date)}.
        Source: your imported investing.com files.
      </p>
    </div>
  );
}
