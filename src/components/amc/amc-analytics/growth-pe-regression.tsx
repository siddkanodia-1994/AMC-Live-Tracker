"use client";

import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from "recharts";
import { AsideCard } from "@/components/amc/regression-deep-dive";
import { dateShade } from "@/components/amc/regression-scatter-chart";
import type { AvgDaysFit, GrowthPeFit } from "@/lib/aum/rolling-yoy";
import { FitStatGrid } from "./fit-stat-strip";

// PE regressed on YoY growth (2026-12-10, the user's ask): above the
// Growth ÷ PE chart, the least-squares line PE = M × YoY% + C over the same
// (growth, PE) pairs that chart divides, laid out like the AMC Analytics
// Regression card (headline vs model, equation, n / fit line, Corr and R²
// tiles) without its pass / warn diagnostic tiles, then PE actual vs model over
// time and, below it, the scatter with the fitted line (2026-12-11, the user's order). Colours match the share
// price regression's charts so "the fit" reads the same across tabs.

const FIT_LINE = "#3B63C9";
const RICH_FILL = "#CDA97E"; // PE above model
const CHEAP_FILL = "#93A8DD"; // PE below model
const LATEST_RING = "#111827";
const TIP_STYLE = { backgroundColor: "#1b2130", color: "#eef1f6" };

const pe1 = (v: number) => `${v.toFixed(1)}x`;
const pct1 = (v: number) => `${v.toFixed(1)}%`;

function num(v: number, dp: number): string {
  return Math.abs(v).toLocaleString("en-IN", { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

interface Row {
  date: string;
  growth: number;
  pe: number;
  model: number;
  fill: string;
  rich: [number, number] | null;
  cheap: [number, number] | null;
}

function PointTip({ row, when }: { row: Row; when: (d: string) => string }) {
  const gap = row.model !== 0 ? ((row.pe - row.model) / row.model) * 100 : null;
  return (
    <div className="rounded-lg px-3 py-2.5 text-xs" style={TIP_STYLE}>
      <div className="mb-1.5 font-semibold">{when(row.date)}</div>
      <div>YoY growth: {pct1(row.growth)}</div>
      <div>PE: {pe1(row.pe)}</div>
      <div className="flex items-center gap-1.5">
        <span className="inline-block size-2.5 rounded-sm" style={{ backgroundColor: FIT_LINE }} />
        Model: {pe1(row.model)}
      </div>
      {gap !== null && (
        <div className="mt-1 font-semibold" style={{ color: "#b9c0cf" }}>
          PE vs model {gap >= 0 ? "+" : ""}
          {gap.toFixed(1)}%
        </div>
      )}
    </div>
  );
}

function Dot(props: { cx?: number; cy?: number; payload?: Row }) {
  const { cx, cy, payload } = props;
  if (cx === undefined || cy === undefined || !payload) return null;
  return <circle cx={cx} cy={cy} r={4.5} fill={payload.fill} stroke="var(--color-background)" strokeWidth={0.75} />;
}

function LatestRing(props: { cx?: number; cy?: number }) {
  const { cx, cy } = props;
  if (cx === undefined || cy === undefined) return null;
  return <circle cx={cx} cy={cy} r={8} fill="var(--color-background)" stroke={LATEST_RING} strokeWidth={2.5} />;
}

export function GrowthPeRegression({
  amcName,
  growthName,
  fit,
  daily,
  when,
  tick,
  avgDaysFits = null,
  avgDays = null,
  onPickAvgDays,
  failed,
  loading,
}: {
  amcName: string;
  /** e.g. "Industry SIP YoY" or "AUM YoY", as the chart below names it. */
  growthName: string;
  fit: GrowthPeFit | null;
  daily: boolean;
  /** Full date text for a point's key (a day or a month). */
  when: (key: string) => string;
  /** Short x-axis label for a point's key. */
  tick: (key: string) => string;
  /** AUM YoY only: the fit's R² at each Avg days value, to pick the best averaging. */
  avgDaysFits?: AvgDaysFit[] | null;
  /** The Avg days in use (AUM YoY only). */
  avgDays?: number | null;
  onPickAvgDays?: (days: number) => void;
  failed: boolean;
  loading: boolean;
}) {
  const unit = daily ? "days" : "months";
  if (!fit) {
    return (
      <div className="rounded-lg border bg-card p-4 text-sm text-muted-foreground" aria-label="PE regressed on YoY growth">
        <p className="text-xs font-semibold tracking-wide uppercase">PE vs {growthName} · regression</p>
        {failed ? "Couldn't load the PE data." : loading ? "Loading…" : `Not enough paired ${unit} of growth and PE in this range to fit a line.`}
      </div>
    );
  }
  const last = fit.points.length - 1;
  const rows: Row[] = fit.points.map((p, i) => ({
    ...p,
    fill: dateShade(last > 0 ? i / last : 1),
    rich: p.pe >= p.model ? [p.model, p.pe] : null,
    cheap: p.pe < p.model ? [p.pe, p.model] : null,
  }));
  const latest = rows[last];
  const gapPct = latest.model !== 0 ? ((latest.pe - latest.model) / latest.model) * 100 : null;
  const xs = rows.map((r) => r.growth);
  const xMin = Math.min(...xs);
  const xMax = Math.max(...xs);
  const slopeDp = Math.abs(fit.slope) < 0.01 ? 6 : 4;

  return (
    <div className="space-y-3 is-gpe-reg" aria-label={`PE regressed on ${growthName} · ${amcName}`}>
      <AsideCard aside={<FitStatGrid r={fit.r} r2={fit.r2} explains="of the PE move explained" />}>
        <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          PE vs {growthName} · {amcName}
        </p>
        <div className="flex flex-wrap items-baseline gap-3">
          <span className="font-mono text-2xl font-semibold tabular-nums">{pe1(latest.pe)}</span>
          <span className="text-xs text-muted-foreground">vs model PE</span>
          <span className="font-mono text-2xl font-semibold tabular-nums text-blue-600 dark:text-blue-400">{pe1(latest.model)}</span>
        </div>
        <p className="text-sm text-muted-foreground">
          PE is{" "}
          <span className={gapPct !== null && gapPct < 0 ? "font-semibold text-emerald-600 dark:text-emerald-400" : "font-semibold text-red-600 dark:text-red-400"}>
            {gapPct === null ? "—" : `${Math.abs(gapPct).toFixed(2)}% ${gapPct < 0 ? "below" : "above"}`}
          </span>{" "}
          the line at today&apos;s {growthName} of {pct1(latest.growth)}. Each 1% point of growth goes with {fit.slope >= 0 ? "+" : "−"}
          {num(fit.slope, 2)}x of PE over these {unit}.
        </p>
        <div className="overflow-x-auto rounded-md border bg-background px-3 py-2 font-mono text-xs">
          PE = {fit.slope < 0 ? "−" : ""}
          {num(fit.slope, slopeDp)} × YoY%[t] {fit.intercept >= 0 ? "+" : "−"} {num(fit.intercept, 2)}
        </div>
        <div className="font-mono text-[11px] leading-relaxed text-muted-foreground">
          n {fit.n} {unit} · fitted {when(rows[0].date)} → {when(latest.date)} · R² {fit.r2.toFixed(2)}, r {fit.r.toFixed(2)} (in-sample) · YoY in % points
        </div>
        {avgDaysFits && avgDaysFits.length > 0 && <AvgDaysStrip fits={avgDaysFits} current={avgDays} onPick={onPickAvgDays} />}
      </AsideCard>

      <div className="space-y-1 rounded-lg border bg-card p-4">
        <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">PE: actual vs model</p>
        <div className="h-[300px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={rows} margin={{ top: 8, right: 16, left: 8, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" className="stroke-border" vertical={false} />
              <XAxis dataKey="date" tickFormatter={tick} tick={{ fontSize: 11 }} minTickGap={daily ? 40 : 24} />
              <YAxis domain={["auto", "auto"]} tickFormatter={(v: number) => `${v.toFixed(0)}x`} width={48} tick={{ fontSize: 12 }} />
              <Tooltip
                content={(p) => {
                  const row = p.active ? (p.payload?.[0]?.payload as Row | undefined) : undefined;
                  return row ? <PointTip row={row} when={when} /> : null;
                }}
              />
              <Area dataKey="rich" stroke="none" fill={RICH_FILL} fillOpacity={0.85} isAnimationActive={false} connectNulls={false} />
              <Area dataKey="cheap" stroke="none" fill={CHEAP_FILL} fillOpacity={0.85} isAnimationActive={false} connectNulls={false} />
              <Line dataKey="model" stroke={FIT_LINE} strokeWidth={2} strokeDasharray="5 3" dot={false} isAnimationActive={false} />
              <Line dataKey="pe" stroke="#111827" strokeWidth={2} dot={false} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-5 border-t-2" style={{ borderColor: "#111827" }} />
            Actual PE
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-5 border-t-2 border-dashed" style={{ borderColor: FIT_LINE }} />
            Model PE
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block size-3 rounded-sm" style={{ backgroundColor: RICH_FILL }} />
            Above model
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block size-3 rounded-sm" style={{ backgroundColor: CHEAP_FILL }} />
            Below model
          </span>
        </div>
      </div>
      <div className="space-y-1 rounded-lg border bg-card p-4">
        <p className="text-xs text-muted-foreground">
          <span className="font-semibold tracking-wide uppercase">{growthName} → PE</span> · each {daily ? "day" : "month"}, shaded by date
        </p>
        <div className="h-[340px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart margin={{ top: 8, right: 16, left: 8, bottom: 20 }}>
              <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
              <XAxis
                type="number"
                dataKey="growth"
                domain={["auto", "auto"]}
                tickFormatter={(v: number) => `${v.toFixed(0)}%`}
                tick={{ fontSize: 12 }}
                label={{ value: `${growthName}, %`, position: "insideBottom", offset: -12, fontSize: 12 }}
              />
              <YAxis type="number" dataKey="pe" domain={["auto", "auto"]} tickFormatter={(v: number) => `${v.toFixed(0)}x`} width={48} tick={{ fontSize: 12 }} />
              <Tooltip
                cursor={{ strokeDasharray: "3 3" }}
                content={(p) => {
                  const row = p.active ? (p.payload?.[0]?.payload as Row | undefined) : undefined;
                  return row ? <PointTip row={row} when={when} /> : null;
                }}
              />
              <Scatter data={rows} shape={<Dot />} isAnimationActive={false} />
              <ReferenceLine
                segment={[
                  { x: xMin, y: fit.slope * xMin + fit.intercept },
                  { x: xMax, y: fit.slope * xMax + fit.intercept },
                ]}
                stroke={FIT_LINE}
                strokeWidth={2}
                strokeDasharray="6 4"
                ifOverflow="extendDomain"
              />
              <Scatter data={[latest]} shape={<LatestRing />} isAnimationActive={false} />
            </ScatterChart>
          </ResponsiveContainer>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="inline-block size-3 rounded-sm" style={{ backgroundColor: dateShade(0) }} />
            Older
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block size-3 rounded-sm" style={{ backgroundColor: dateShade(1) }} />
            Recent
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block size-3 rounded-full border-2" style={{ borderColor: LATEST_RING }} />
            Latest ({when(latest.date)})
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-5 border-t-2 border-dashed" style={{ borderColor: FIT_LINE }} />
            Best fit
          </span>
        </div>
      </div>

    </div>
  );
}

// R² of the same fit at each Avg days value (AUM YoY only), best one marked;
// a click moves the Avg days box there.
function AvgDaysStrip({ fits, current, onPick }: { fits: AvgDaysFit[]; current: number | null; onPick?: (days: number) => void }) {
  const best = fits.reduce((a, b) => (b.r2 > a.r2 ? b : a));
  return (
    <div className="space-y-1 pt-1">
      <p className="text-[11px] text-muted-foreground">
        R² by Avg days on this window · best <strong className="text-foreground">{best.days}D</strong> ({(best.r2 * 100).toFixed(1)}%) · click to use
      </p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="R² by Avg days">
        {fits.map((f) => {
          const isBest = f.days === best.days;
          const isCurrent = f.days === current;
          return (
            <button
              key={f.days}
              type="button"
              aria-pressed={isCurrent}
              onClick={() => onPick?.(f.days)}
              title={`${f.days}-day average: R² ${(f.r2 * 100).toFixed(1)}%, r ${f.r >= 0 ? "+" : "−"}${Math.abs(f.r).toFixed(2)}, ${f.n} days`}
              className={`rounded-md border px-2 py-0.5 font-mono text-[11px] tabular-nums ${
                isCurrent ? "border-foreground bg-foreground text-background" : isBest ? "border-emerald-500 text-emerald-700 dark:text-emerald-400" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {f.days}D {(f.r2 * 100).toFixed(0)}%
            </button>
          );
        })}
      </div>
    </div>
  );
}
