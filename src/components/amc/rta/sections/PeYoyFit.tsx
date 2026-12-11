/* eslint-disable react-hooks/immutability -- port: verbatim from rta-live-aum-tracker (no lint config there; this rule postdates it). The flagged memoised fit cache is filled lazily inside its useMemo closure; left unchanged so it behaves exactly as the old site. */
"use client";
// Ported from saketmehrotratusk/rta-live-aum-tracker @ 029e69e (components/sections/PeYoyFit.tsx). Changes, all "port:": imports point at src/lib/rta; recharts 3.9 type notes; JSX leading spaces as {" "}.
// PE vs industry AUM YoY (replica of the AMC tracker's per-AMC "PE vs Industry total AUM YoY" fit, for the
// selected RTA): least-squares PE = a × YoY%[t] + b over the days shown, today's model PE and the gap,
// Corr / R², R² by Avg days (click to use), and Actual vs Model PE with the gap shaded.
import { useMemo } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { AumRow } from "@/lib/rta/data";
import { fmtLong, fmtMonYY } from "@/lib/rta/stats";

export const AVG_DAYS = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 250] as const;
const C = { actual: "#111", model: "#3b5bdb", above: "#c8a77c", below: "#8fa6e0" };

const yearBack = (d: string) => `${Number(d.slice(0, 4)) - 1}${d.slice(4)}`;

/** Trailing average of the last n values (null until n values exist, or if any is missing). */
export function trailAvg(xs: (number | null)[], n: number): (number | null)[] {
  return xs.map((_, i) => {
    if (i < n - 1) return null;
    let s = 0;
    for (let k = i - n + 1; k <= i; k++) {
      if (xs[k] == null) return null;
      s += xs[k]!;
    }
    return s / n;
  });
}

/** YoY of the n-trading-day average vs the n-day average ending on the last trading day on/before a year earlier. */
export function aumYoy(rows: AumRow[], basis: "tot" | "eq", n: number): (number | null)[] {
  const avg = trailAvg(rows.map((r) => r[basis]), n);
  let j = 0;
  return rows.map((r, i) => {
    const t = yearBack(r.d);
    while (j + 1 < rows.length && rows[j + 1].d <= t) j++;
    if (rows[j].d > t || avg[i] == null) return null;
    const a0 = avg[j];
    return a0 ? avg[i]! / a0 - 1 : null;
  });
}

/** Average of the last n values that exist (a value series with gaps, e.g. PE on price days). */
export function lastNAvg(xs: (number | null)[], n: number): (number | null)[] {
  return xs.map((_, i) => {
    let s = 0, c = 0;
    for (let k = i; k >= 0 && c < n; k--) if (xs[k] != null) {
      s += xs[k]!;
      c++;
    }
    return c === n ? s / n : null;
  });
}

export function ols(pairs: [number, number][], minN = 10) {
  const n = pairs.length;
  if (n < minN) return null;
  let sx = 0, sy = 0;
  for (const [x, y] of pairs) {
    sx += x;
    sy += y;
  }
  const mx = sx / n, my = sy / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (const [x, y] of pairs) {
    sxy += (x - mx) * (y - my);
    sxx += (x - mx) ** 2;
    syy += (y - my) ** 2;
  }
  if (!sxx || !syy) return null;
  const a = sxy / sxx, b = my - a * mx, r = sxy / Math.sqrt(sxx * syy);
  return { a, b, r, r2: r * r, n };
}

const strength = (r: number) => {
  const x = Math.abs(r);
  return x >= 0.7 ? "Strong" : x >= 0.4 ? "Moderate" : x >= 0.2 ? "Weak" : "Very weak";
};

export default function PeYoyFit({
  rows,
  basis,
  basisLabel,
  peD,
  start,
  n,
  smooth,
  onPickN,
  rta,
}: {
  rows: AumRow[];
  basis: "tot" | "eq";
  basisLabel: string; // e.g. "Industry total AUM"
  peD: (number | null)[]; // raw daily TTM PE aligned to rows (null on non-price days)
  start: string; // first day of the window
  n: number;
  smooth: boolean;
  onPickN: (n: number) => void;
  rta: string;
}) {
  const fitFor = useMemo(() => {
    const cache = new Map<number, FitPt[]>();
    function build(k: number): FitPt[] {
      const yoy = aumYoy(rows, basis, k);
      const pe = smooth ? lastNAvg(peD, k) : peD;
      return rows
        .map((r, i) => ({ d: r.d, x: yoy[i] == null ? null : yoy[i]! * 100, y: pe[i] }))
        .filter((p): p is FitPt => p.d >= start && p.x != null && p.y != null);
    }
    return (k: number) => cache.get(k) ?? cache.set(k, build(k)).get(k)!;
  }, [rows, basis, peD, start, smooth]);
  return (
    <FitView
      pts={fitFor(n)}
      scan={AVG_DAYS.map((k) => ({ k, label: `${k}D`, r2: ols(fitFor(k).map((p) => [p.x, p.y]))?.r2 ?? null }))}
      n={n}
      onPickN={onPickN}
      xLabel={`${basisLabel} YoY`}
      unit="days"
      scanLabel="Avg days"
      peLbl={smooth ? `${n}-day avg PE` : "PE"}
      basisNote={`${n}-day avg AUM${smooth ? ` and ${n}-day avg PE` : ", daily PE"}`}
      rta={rta}
    />
  );
}

export type FitPt = { d: string; x: number; y: number };

/** Fit card + Actual vs Model chart for paired (YoY %, PE) points; scan = R² per averaging length (click to use). */
export function FitView({
  pts,
  scan,
  n,
  onPickN,
  xLabel,
  unit,
  scanLabel,
  peLbl,
  basisNote,
  rta,
  minN = 10,
}: {
  pts: FitPt[];
  scan: { k: number; label: string; r2: number | null }[];
  n: number;
  onPickN: (n: number) => void;
  xLabel: string; // e.g. "Industry total AUM YoY"
  unit: "days" | "months";
  scanLabel: string; // "Avg days" | "Avg months"
  peLbl: string;
  basisNote: string;
  rta: string;
  minN?: number;
}) {
  const cur = { pts, f: ols(pts.map((p) => [p.x, p.y]), minN) };
  const best = scan.reduce<{ k: number; label: string; r2: number } | null>((b, s) => (s.r2 != null && (!b || s.r2 > b.r2) ? { k: s.k, label: s.label, r2: s.r2 } : b), null);
  if (!cur.f || !cur.pts.length) return <p className="aa-note">Not enough {unit} with both PE and {xLabel} to fit.</p>;
  const { a, b, r, r2 } = cur.f;
  const last = cur.pts[cur.pts.length - 1];
  const model = a * last.x + b;
  const gap = last.y / model - 1;
  const chart = cur.pts.map((p) => {
    const m = a * p.x + b;
    return { d: p.d, act: p.y, mod: m, above: p.y > m ? [m, p.y] : [m, m], below: p.y < m ? [p.y, m] : [m, m] };
  });
  const ys = chart.flatMap((c) => [c.act, c.mod]);
  const lo = Math.floor(Math.min(...ys) / 2) * 2, hi = Math.ceil(Math.max(...ys) / 2) * 2;
  const months = chart.filter((x, i) => i === 0 || x.d.slice(0, 7) !== chart[i - 1].d.slice(0, 7));
  const step = Math.max(1, Math.round(months.length / (unit === "months" ? 9 : 14)));
  const ticks = months.filter((_, i) => i % step === 0).map((x) => x.d);
  const sgn = (v: number, dp: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(dp)}`;
  const box = { border: "1px solid #eee", background: "#fafafa", padding: "14px 16px", flex: 1, minWidth: 180 } as React.CSSProperties;

  return (
    <div className="space-y-3 border-t pt-3">
      <div style={{ display: "flex", gap: 24, flexWrap: "wrap" }}>
        <div style={{ flex: "2 1 520px", minWidth: 0 }} className="space-y-2">
          <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            PE vs {xLabel} · {rta}
          </p>
          <p style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
            <span className="font-mono" style={{ fontSize: 28, fontWeight: 600 }}>
              {last.y.toFixed(1)}x
            </span>
            <span className="text-xs text-muted-foreground">vs model PE</span>
            <span className="font-mono" style={{ fontSize: 28, fontWeight: 600, color: C.model }}>
              {model.toFixed(1)}x
            </span>
          </p>
          <p className="text-sm">
            {rta} {peLbl} is{" "}
            <b style={{ color: gap < 0 ? "#137333" : "#b3261e" }}>
              {Math.abs(gap * 100).toFixed(2)}% {gap < 0 ? "below" : "above"}
            </b>{" "}
            the line at today&apos;s {xLabel} of {last.x.toFixed(1)}%. Each 1% point of growth goes with {sgn(a, Math.abs(a) >= 0.1 ? 2 : Math.abs(a) >= 0.01 ? 3 : 4)}x of PE over these {unit}.
          </p>
          <p className="font-mono text-sm" style={{ background: "#aab3bd", borderRadius: 6, padding: "8px 14px" }}>
            PE = {a.toFixed(4)} × YoY%[t] {b >= 0 ? "+" : "−"} {Math.abs(b).toFixed(2)}
          </p>
          <p className="font-mono text-xs text-muted-foreground">
            n {cur.pts.length} {unit} · fitted {fmtLong(cur.pts[0].d)} → {fmtLong(last.d)} · R² {r2.toFixed(2)}, r {r.toFixed(2)} (in-sample) · YoY in % points · {basisNote}
          </p>
          <p className="text-xs text-muted-foreground">
            R² by {scanLabel} on this window{best ? (
              <>
                {" "}
                · best <b>{best.label}</b> ({(best.r2 * 100).toFixed(1)}%)
              </>
            ) : null}{" "}
            · click to use
          </p>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {scan.map((s) => (
              <button
                key={s.k}
                type="button"
                className="font-mono"
                onClick={() => onPickN(s.k)}
                style={{
                  fontSize: 12,
                  padding: "4px 10px",
                  borderRadius: 6,
                  border: "1px solid #ddd",
                  background: s.k === n ? "#111" : "#fff",
                  color: s.k === n ? "#fff" : "#333",
                }}
              >
                {s.label} {s.r2 == null ? "—" : `${Math.round(s.r2 * 100)}%`}
              </button>
            ))}
          </div>
        </div>
        <div style={{ flex: "1 1 360px", borderLeft: "1px solid #eee", paddingLeft: 20 }} className="space-y-2">
          <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Fit at these settings</p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <div style={box}>
              <p className="text-xs tracking-wide text-muted-foreground uppercase">Correlation (r)</p>
              <p className="font-mono" style={{ fontSize: 24, fontWeight: 600, color: r >= 0 ? "#137333" : "#b3261e" }}>
                {sgn(r * 100, 1)}%
              </p>
              <span style={{ fontSize: 11, fontWeight: 600, background: "#fdf0c8", padding: "2px 8px", borderRadius: 4 }}>{strength(r)}</span>
            </div>
            <div style={box}>
              <p className="text-xs tracking-wide text-muted-foreground uppercase">R²</p>
              <p className="font-mono" style={{ fontSize: 24, fontWeight: 600 }}>
                {(r2 * 100).toFixed(1)}%
              </p>
              <p className="text-xs text-muted-foreground">of the PE move explained</p>
            </div>
          </div>
        </div>
      </div>

      <div>
        <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">PE: actual vs model · {rta}</p>
        <div className="w-full" style={{ height: 320 }}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chart} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="#eee" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="d" ticks={ticks} tickFormatter={fmtMonYY} tick={{ fill: "#666", fontSize: 11 }} interval={0} />
              <YAxis domain={[lo, hi]} tick={{ fill: "#666", fontSize: 11 }} width={44} tickFormatter={(v) => `${v}x`} />
              <Tooltip
                content={({ active, payload, label }) => {
                  const p = active && payload?.length ? (payload[0].payload as (typeof chart)[number]) : null;
                  if (!p) return null;
                  return (
                    <div style={{ background: "#fff", border: "1px solid #ddd", borderRadius: 6, padding: "8px 12px", fontSize: 12 }}>
                      <div style={{ fontWeight: 600, marginBottom: 4 }}>{fmtLong(String(label))}</div>
                      <div>Actual {p.act.toFixed(1)}x</div>
                      <div style={{ color: C.model }}>Model {p.mod.toFixed(1)}x</div>
                      <div style={{ color: p.act >= p.mod ? "#8a6a3a" : "#3b5bdb" }}>
                        Gap {sgn((p.act / p.mod - 1) * 100, 1)}%
                      </div>
                    </div>
                  );
                }}
              />
              <Area dataKey="above" stroke="none" fill={C.above} fillOpacity={0.85} isAnimationActive={false} />
              <Area dataKey="below" stroke="none" fill={C.below} fillOpacity={0.8} isAnimationActive={false} />
              <Line dataKey="mod" stroke={C.model} strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
              <Line dataKey="act" stroke={C.actual} strokeWidth={2} dot={false} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <div className="flex flex-wrap text-xs text-muted-foreground" style={{ columnGap: 20, rowGap: 4 }}>
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-6 border-t-2" style={{ borderColor: C.actual }} />{" "}Actual PE
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-6 border-t-2" style={{ borderColor: C.model, borderTopStyle: "dashed" }} />{" "}Model PE
          </span>
          <span className="flex items-center gap-1.5">
            <span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 5, background: C.above }} />{" "}Above model
          </span>
          <span className="flex items-center gap-1.5">
            <span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 5, background: C.below }} />{" "}Below model
          </span>
        </div>
      </div>
    </div>
  );
}
