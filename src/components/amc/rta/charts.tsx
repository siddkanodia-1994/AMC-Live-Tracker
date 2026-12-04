"use client";
// Recharts charts styled to match the AMC tracker (same strokes, dashes and palette).
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import type { FitRow } from "@/lib/rta/fit";
import { fmtLong, fmtMonYY, inr } from "@/lib/rta/stats";

const GRID = { className: "stroke-border", stroke: "#ccc", strokeDasharray: "3 3" } as const;
const TICK = { fill: "#666", fontSize: 12 } as const;
const tooltipStyle = {
  contentStyle: {
    background: "var(--color-popover, var(--popover))",
    border: "1px solid var(--color-border, var(--border))",
    borderRadius: 8,
    fontSize: 12,
    color: "var(--color-popover-foreground, var(--popover-foreground))",
  },
  labelStyle: { color: "var(--color-muted-foreground, var(--muted-foreground))" },
};

const SD_COLORS: Record<number, string> = {
  2: "var(--color-red-600)",
  1: "var(--color-red-400)",
  0: "var(--color-muted-foreground)",
  [-1]: "var(--color-emerald-400)",
  [-2]: "var(--color-emerald-600)",
};
const SD_LABEL: Record<number, string> = { 2: "+2 SD", 1: "+1 SD", 0: "Mean", [-1]: "-1 SD", [-2]: "-2 SD" };

export function RatioChart({
  rows,
  m,
  s,
  view,
  showPrice,
  ticker,
}: {
  rows: FitRow[];
  m: number;
  s: number;
  view: "ratio" | "abs";
  showPrice: boolean;
  ticker: string;
}) {
  const data = rows.map((r) => ({ d: r.d, ratio: r.ratio, price: r.price, fair: m * r.aumMa, aum: r.aumMa }));
  if (view === "abs") {
    return (
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid {...GRID} />
          <XAxis dataKey="d" tickFormatter={fmtLong} tick={TICK} minTickGap={48} />
          <YAxis yAxisId="p" tick={TICK} width={64} domain={["auto", "auto"]} tickFormatter={(v) => `₹${inr(v)}`} />
          <Tooltip {...tooltipStyle} labelFormatter={(l) => fmtLong(String(l))}
            // @ts-expect-error -- port: recharts 3.9 types `value` as ValueType | undefined; the old site's (recharts 2.15) formatter is kept verbatim
            formatter={(v: number) => `₹${inr(v, 2)}`} />
          <Line yAxisId="p" dataKey="price" name={`${ticker} close`} stroke="var(--color-foreground)" strokeWidth={2} dot={false} isAnimationActive={false} />
          <Line yAxisId="p" dataKey="fair" name="Mean-ratio value" stroke="var(--color-primary)" strokeWidth={1.5} strokeDasharray="5 3" dot={false} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    );
  }
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={data} margin={{ top: 8, right: showPrice ? 8 : 36, bottom: 0, left: 0 }}>
        <CartesianGrid {...GRID} />
        <XAxis dataKey="d" tickFormatter={fmtLong} tick={TICK} minTickGap={48} />
        <YAxis
          yAxisId="r"
          tick={TICK}
          width={72}
          domain={[(lo: number) => Math.min(lo, m - 2.2 * s), (hi: number) => Math.max(hi, m + 2.2 * s)]}
          tickFormatter={(v) => Number(v).toFixed(6)}
        />
        {showPrice && <YAxis yAxisId="p" orientation="right" tick={TICK} width={64} domain={["auto", "auto"]} tickFormatter={(v) => `₹${inr(v)}`} />}
        <Tooltip
          {...tooltipStyle}
          labelFormatter={(l) => fmtLong(String(l))}
          // @ts-expect-error -- port: recharts 3.9 types `value` as ValueType | undefined; the old site's (recharts 2.15) formatter is kept verbatim
          formatter={(v: number, n: string) => (n === "Ratio" ? v.toFixed(6) : `₹${inr(v, 2)}`)}
        />
        {[2, 1, 0, -1, -2].map((k) => (
          <ReferenceLine
            key={k}
            yAxisId="r"
            y={m + k * s}
            stroke={SD_COLORS[k]}
            strokeDasharray={k === 0 ? undefined : "4 4"}
            label={{ value: SD_LABEL[k], position: "right", fill: SD_COLORS[k], fontSize: 10 }}
          />
        ))}
        <Line yAxisId="r" dataKey="ratio" name="Ratio" stroke="var(--color-primary)" strokeWidth={2} dot={false} isAnimationActive={false} />
        {showPrice && (
          <Line yAxisId="p" dataKey="price" name={`${ticker} share price`} stroke="#7c3aed" strokeWidth={1.5} dot={false} isAnimationActive={false} />
        )}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function ActualVsModel({ rows }: { rows: FitRow[] }) {
  const data = rows.map((r) => ({
    d: r.d,
    close: r.price,
    model: r.model,
    above: r.price >= r.model ? [r.model, r.price] : [r.model, r.model],
    below: r.price < r.model ? [r.price, r.model] : [r.model, r.model],
  }));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid {...GRID} />
        <XAxis dataKey="d" tickFormatter={fmtLong} tick={TICK} minTickGap={48} />
        <YAxis tick={TICK} width={72} domain={["auto", "auto"]} tickFormatter={(v) => `₹${inr(v, 2)}`} />
        <Tooltip
          {...tooltipStyle}
          labelFormatter={(l) => fmtLong(String(l))}
          // @ts-expect-error -- port: recharts 3.9 types `value` as ValueType | undefined; the old site's (recharts 2.15) formatter is kept verbatim
          formatter={(v: number | number[], n: string) => (Array.isArray(v) ? [null, null] : [`₹${inr(v, 2)}`, n])}
        />
        <Area dataKey="above" name="Close above model" stroke="none" fill="#CDA97E" fillOpacity={0.85} isAnimationActive={false} legendType="none" />
        <Area dataKey="below" name="Close below model" stroke="none" fill="#93A8DD" fillOpacity={0.85} isAnimationActive={false} legendType="none" />
        <Line dataKey="close" name="Close" stroke="var(--color-foreground)" strokeWidth={2} dot={false} isAnimationActive={false} />
        <Line dataKey="model" name="Model (fair value)" stroke="#3B63C9" strokeWidth={1.5} strokeDasharray="5 3" dot={false} isAnimationActive={false} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function ModelRatioChart({ rows, m, s }: { rows: FitRow[]; m: number; s: number }) {
  const data = rows.map((r) => ({ d: r.d, v: r.modelRatio }));
  const last = data[data.length - 1];
  const lines: [number, string, string | undefined][] = [
    [2, "#c4c6ca", "4 3"],
    [1, "#9a9ca1", "4 3"],
    [0, "var(--color-foreground)", undefined],
    [-1, "#9a9ca1", "4 3"],
    [-2, "#c4c6ca", "4 3"],
  ];
  const lbl: Record<number, string> = { 2: "+2 SD", 1: "+1 SD", 0: "Mean", [-1]: "−1 SD", [-2]: "−2 SD" };
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 8, right: 40, bottom: 0, left: 0 }}>
        <CartesianGrid {...GRID} />
        <XAxis dataKey="d" tickFormatter={fmtLong} tick={TICK} minTickGap={64} />
        <YAxis tick={TICK} width={56} domain={[m - 2.6 * s, m + 2.6 * s]} tickFormatter={(v) => Number(v).toFixed(3)} />
        <Tooltip {...tooltipStyle} labelFormatter={(l) => fmtLong(String(l))}
          // @ts-expect-error -- port: recharts 3.9 types `value` as ValueType | undefined; the old site's (recharts 2.15) formatter is kept verbatim
          formatter={(v: number) => [v.toFixed(4), "Close ÷ model"]} />
        {lines.map(([k, c, dash]) => (
          <ReferenceLine key={k} y={m + k * s} stroke={c} strokeDasharray={dash} label={{ value: lbl[k], position: "right", fill: "var(--color-muted-foreground)", fontSize: 11 }} />
        ))}
        <Line dataKey="v" stroke="#7c3aed" strokeWidth={1.5} dot={false} isAnimationActive={false} />
        <ReferenceDot x={last.d} y={last.v} r={5} stroke="#111827" strokeWidth={2.5} fill="var(--color-background)" />
      </LineChart>
    </ResponsiveContainer>
  );
}

function shade(t: number): string {
  // rgb(203,213,240) (older) → rgb(30,58,138) (recent)
  const a = [203, 213, 240], b = [30, 58, 138];
  const c = a.map((v, i) => Math.round(v + (b[i] - v) * t));
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}

export function ScatterFit({ rows, a, b }: { rows: FitRow[]; a: number; b: number }) {
  const n = rows.length;
  const pts = rows.map((r, i) => ({ x: r.aumMa, y: r.price, d: r.d, fill: shade(i / Math.max(1, n - 1)) }));
  const xs = pts.map((p) => p.x);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const last = pts[n - 1];
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ScatterChart margin={{ top: 8, right: 16, bottom: 16, left: 0 }}>
        <CartesianGrid {...GRID} />
        <XAxis
          type="number"
          dataKey="x"
          domain={["auto", "auto"]}
          tick={TICK}
          tickFormatter={(v) => `₹${inr(v)}`}
          label={{ value: "AUM MA, ₹ cr", position: "insideBottom", offset: -8, fill: "#666", fontSize: 12 }}
        />
        <YAxis type="number" dataKey="y" domain={["auto", "auto"]} tick={TICK} width={64} tickFormatter={(v) => `₹${inr(v)}`} />
        <ZAxis range={[64, 64]} />
        <Tooltip
          {...tooltipStyle}
          cursor={{ strokeDasharray: "3 3" }}
          content={({ payload }) => {
            const p = payload?.[0]?.payload as (typeof pts)[number] | undefined;
            if (!p) return null;
            return (
              <div style={{ ...tooltipStyle.contentStyle, padding: "6px 8px" }}>
                <div>{fmtLong(p.d)}</div>
                <div>AUM MA ₹{inr(p.x)} cr</div>
                <div>Close ₹{inr(p.y, 2)}</div>
              </div>
            );
          }}
        />
        <ReferenceLine
          segment={[
            { x: x0, y: a + b * x0 },
            { x: x1, y: a + b * x1 },
          ]}
          stroke="#3B63C9"
          strokeWidth={2}
          strokeDasharray="6 4"
        />
        <Scatter
          data={pts}
          isAnimationActive={false}
          shape={(props: { cx?: number; cy?: number; payload?: { fill: string } }) => (
            <circle cx={props.cx} cy={props.cy} r={4.5} fill={props.payload?.fill} stroke="var(--color-background)" strokeWidth={0.75} />
          )}
        />
        <ReferenceDot x={last.x} y={last.y} r={6} stroke="#111827" strokeWidth={2.5} fill="none" />
      </ScatterChart>
    </ResponsiveContainer>
  );
}

export const BAND_COLORS = { series: "#1f2a5c", avg: "#4b5563", p1: "#e07b26", p2: "#b22222", m1: "#7cad5b", m2: "#2f4f2f", p05: "#f2b27c", p15: "#cc5528", m05: "#b3d69c", m15: "#4f7a3c" };

export function BandChart({ data, m, s, name }: { data: { d: string; v: number }[]; m: number; s: number; name: string }) {
  const lo = Math.min(m - 2.2 * s, ...data.map((x) => x.v));
  const hi = Math.max(m + 2.2 * s, ...data.map((x) => x.v));
  const step = Math.max(1, Math.round(data.length / 18));
  const ticks = data.filter((_, i) => i % step === 0).map((x) => x.d);
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid className="stroke-border" stroke="#ccc" vertical={false} />
        <XAxis dataKey="d" ticks={ticks} tickFormatter={fmtMonYY} tick={{ fill: "#666", fontSize: 11 }} angle={-45} textAnchor="end" height={48} interval={0} />
        <YAxis tick={{ fill: "#666", fontSize: 11 }} width={44} domain={[Math.floor(lo), Math.ceil(hi)]} tickFormatter={(v) => Number(v).toFixed(2)} />
        <Tooltip {...tooltipStyle} labelFormatter={(l) => fmtLong(String(l))}
          // @ts-expect-error -- port: recharts 3.9 types `value` as ValueType | undefined; the old site's (recharts 2.15) formatter is kept verbatim
          formatter={(v: number) => [`${v.toFixed(1)}x`, name]} />
        <ReferenceLine y={m} stroke={BAND_COLORS.avg} strokeWidth={2} />
        <ReferenceLine y={m + s} stroke={BAND_COLORS.p1} strokeWidth={2} strokeDasharray="8 6" />
        <ReferenceLine y={m + 2 * s} stroke={BAND_COLORS.p2} strokeWidth={2} strokeDasharray="8 6" />
        <ReferenceLine y={m - s} stroke={BAND_COLORS.m1} strokeWidth={2} strokeDasharray="8 6" />
        <ReferenceLine y={m - 2 * s} stroke={BAND_COLORS.m2} strokeWidth={2} strokeDasharray="8 6" />
        <ReferenceLine y={m + 0.5 * s} stroke={BAND_COLORS.p05} strokeWidth={1.5} strokeDasharray="2 4" />
        <ReferenceLine y={m + 1.5 * s} stroke={BAND_COLORS.p15} strokeWidth={1.5} strokeDasharray="2 4" />
        <ReferenceLine y={m - 0.5 * s} stroke={BAND_COLORS.m05} strokeWidth={1.5} strokeDasharray="2 4" />
        <ReferenceLine y={m - 1.5 * s} stroke={BAND_COLORS.m15} strokeWidth={1.5} strokeDasharray="2 4" />
        <Line dataKey="v" stroke={BAND_COLORS.series} strokeWidth={2.5} dot={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}
