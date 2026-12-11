"use client";

import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { allRangeLabel, fromRangeLabel, longerThanDataNote, type FitHistoryWindow } from "@/lib/amc-stock/fit-section-inputs";
import type { AmcStockCorrelationEntry } from "@/lib/amc-stock/correlation-summary";
import { fromRangeDate, RANGE_OPTIONS, rangeMonths, type RangeOption } from "@/lib/aum/date-range";
import { RangeFromButton } from "@/components/amc/range-from-button";
import type { MonthlyFlowPoint } from "@/lib/aum/industry-flows";
import {
  buildIndustrySipLedger,
  buildMonthlyFlowSeries,
  type MonthlyFlowMetric,
  clampAvgMonths,
  DEFAULT_AVG_MONTHS,
  DEFAULT_NET_FLOW_AVG_MONTHS,
  DEFAULT_BULK_FLOW_AVG_MONTHS,
  MAX_AVG_MONTHS,
  meanSdPopulation,
  MIN_AVG_MONTHS,
  rollMonthlyAverages,
  monthKey,
  monthLabel,
  monthShortLabel,
  shiftMonth,
  type IndustrySipRow,
} from "@/lib/aum/industry-sip";
import {
  completeMonthlyAverages,
  MAX_SIP_SHIFT_MONTHS,
  MIN_CORRELATION_MONTHS,
  peDailySeries,
  shiftedSipCorrelation,
  sipShiftText,
  type DatedValue,
  type SipOverlayKey,
} from "@/lib/aum/industry-sip-overlay";
import { formatLedgerInr, formatLedgerPct } from "@/lib/aum/period-ledger";
import { trimToLastContinuousRun } from "@/lib/aum/series-math";
import {
  addDays,
  clampAvgDays,
  dailyCorrelation,
  DEFAULT_AVG_DAYS,
  fitPeOnAumYoyByAvgDays,
  fitPeOnGrowth,
  growthPePairs,
  MAX_AVG_DAYS,
  MIN_AVG_DAYS,
  MIN_CORRELATION_DAYS,
  rollingAverage,
  rollingYoy,
} from "@/lib/aum/rolling-yoy";
import { ratioDailySeries } from "@/lib/valuation/ratio-ladder";
import { toIstDateString } from "@/lib/utils/market-hours";
import { withLiveValuationPoint } from "@/lib/valuation/provisional";
import { useAmcValuation } from "@/hooks/use-amc-valuation";
import type { IndustryAmfiAumPoint } from "@/lib/aum/industry-amfi-series";
import { Pct } from "./sections";
import { useOwnerSession, markSignedOut } from "@/hooks/use-owner-session";
import {
  DEFAULT_INDUSTRY_SIP_VIEW_SETTINGS,
  type IndustrySipViewSettings,
  type SipFlowKey,
  type SipTrendBasis,
} from "@/lib/aum/industry-sip-view-settings";
import { GrowthPeRegression } from "./growth-pe-regression";

// The Industry SIP section (below SIP & Score): AMFI's monthly industry SIP
// as a trend graph — the Summary tab's SIP Contributions Trend in the
// ledger look — above a period ledger of sums. The SIP itself is
// industry-wide; the AMC tabs stay (2026-12-03) because the Compare toggles
// stack the selected AMC's Ratio, Regression ratio and PE under the chart.

// The trend chart uses the dashboard's period list and follows Ratio /
// Regression's period (a pick here holds until that period changes). Its All,
// and 4Y while the history is shorter, start where the daily AUM history does
// (2 Jan 2023), so it covers the same dates as Ratio / Regression.
const MONTH_COUNTS: { value: number | null; label: string }[] = [
  { value: 12, label: "12" },
  { value: 24, label: "24" },
  { value: 36, label: "36" },
  { value: null, label: "All" },
];

const pctText = (v: number) => formatLedgerPct(v)?.text ?? "—";

// Series and bands are shared with the weekly report (lib/aum/industry-sip).
const meanSd = meanSdPopulation;

// Round axis ends and ticks to a 1 / 2 / 2.5 / 5 step, so the axis reads
// 10,000 / 20,000 rather than the padded data range's own odd ends.
function niceScale(values: number[]): {
  domain: [number, number];
  ticks: number[];
} {
  if (values.length === 0) return { domain: [0, 1], ticks: [0, 1] };
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi > lo ? hi - lo : Math.max(Math.abs(hi), 1);
  const rough = (span * 1.2) / 5;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= rough)!;
  const start = Math.floor((lo - span * 0.05) / step) * step;
  const end = Math.ceil((hi + span * 0.05) / step) * step;
  const ticks: number[] = [];
  for (let t = start; t <= end + step / 2; t += step) ticks.push(Number(t.toFixed(10)));
  return { domain: [start, end], ticks };
}

const BANDS = [
  { key: "plus2", label: "+2 SD", k: 2, color: "#a30c15" },
  { key: "plus1", label: "+1 SD", k: 1, color: "#e05a62" },
  { key: "mean", label: "Mean", k: 0, color: "#686b72" },
  { key: "minus1", label: "-1 SD", k: -1, color: "#3fa45a" },
  { key: "minus2", label: "-2 SD", k: -2, color: "#08711e" },
] as const;

function Segment<T extends string | number | null>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <span className="is-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.label} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </span>
  );
}

/** The selected AMC and the Ratio / Regression toolbar settings its lines are built with. */
export interface SipCompareAmc {
  slug: string;
  /** The tab label, e.g. "HDFC". */
  name: string;
  entry: AmcStockCorrelationEntry;
  maDays: number;
  aumOnlyAveraging: boolean;
  extraLagDays: number;
}

/** The industry's AMFI-anchored daily AUM (the AUM Summary's Industry tab). */
export interface SipIndustryAum {
  points: readonly IndustryAmfiAumPoint[];
  /** The latest AMFI month-end anchor, "YYYY-MM". */
  lastAmfiMonth: string | null;
}

/** What the trend chart draws: industry SIP, the AMC's AUM, the industry's AUM, or a flow. */
type Basis = SipTrendBasis;

// Compare offers these two only (2026-12-07, the user's call): the Regression
// ratio line was taken off both the SIP and the AUM YoY charts.
const COMPARE_KEYS: SipOverlayKey[] = ["ratio", "pe"];

const OVERLAY_LABEL: Record<SipOverlayKey, string> = {
  ratio: "Ratio",
  regression: "Regression ratio",
  pe: "PE ratio",
};
const OVERLAY_COLOR: Record<SipOverlayKey, string> = {
  ratio: "#d97706",
  regression: "#7c3aed",
  pe: "#059669",
};
const OVERLAY_VALUE: Record<SipOverlayKey, (v: number) => string> = {
  ratio: (v) => v.toFixed(5),
  regression: (v) => v.toFixed(3),
  pe: (v) => `${v.toFixed(1)}x`,
};
const OVERLAY_TICK: Record<SipOverlayKey, (v: number) => string> = {
  ratio: (v) => v.toFixed(4),
  regression: (v) => v.toFixed(2),
  pe: (v) => `${v.toFixed(0)}x`,
};
const signed = (r: number) => `${r >= 0 ? "+" : "−"}${Math.abs(r).toFixed(2)}`;
// The SIP chart and the AMC charts share one cursor in Monthly view (same months, same order).
const SYNC_ID = "industry-sip-compare";
// The monthly flow charts on the trend's Chart dropdown.
type FlowKey = SipFlowKey;
const FLOW_NAME: Record<FlowKey, string> = { sip: "SIP", netflow: "Net flow", bulk: "Bulk flow" };
const FLOW_TITLE: Record<FlowKey, string> = {
  sip: "Industry SIP",
  netflow: "Industry equity net flows",
  bulk: "Industry equity bulk flows",
};
const FLOW_BAND: Record<FlowKey, string> = {
  sip: "Industry SIP contributions",
  netflow: "Industry equity net flows",
  bulk: "Industry equity bulk flows (net flows − SIP)",
};
const FLOW_METRIC: Record<FlowKey, MonthlyFlowMetric> = {
  sip: "sipContributionsCr",
  netflow: "equityNetFlowsCr",
  bulk: "equityBulkFlowsCr",
};
const FLOW_DEFAULT_MONTHS: Record<FlowKey, number> = {
  sip: DEFAULT_AVG_MONTHS,
  netflow: DEFAULT_NET_FLOW_AVG_MONTHS,
  bulk: DEFAULT_BULK_FLOW_AVG_MONTHS,
};
// AUM YoY on: the AUM YoY chart and the AMC lines share one cursor by date.
const AUM_SYNC_ID = "industry-sip-aum-yoy";
const AUM_COLOR = "#0e7490";

function dayText(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function dayLabel(date: string): string {
  return monthShortLabel(date.slice(0, 7));
}

// The hover box on the SIP YoY chart and each AMC chart: the point's value
// and how many SDs it sits from the mean, then every band level in the
// chart's own units (2026-12-03, the user's pick).
function LevelsTooltip({
  active,
  payload,
  label,
  title,
  valueName,
  when,
  fmt,
  stats,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ value?: unknown }>;
  label?: unknown;
  title: string;
  valueName: string;
  when: (label: string) => string;
  fmt: (v: number) => string;
  stats: { mean: number; sd: number } | null;
}) {
  if (!active || !payload?.length) return null;
  const v = payload[0].value;
  const value = typeof v === "number" && Number.isFinite(v) ? v : null;
  const z = value !== null && stats && stats.sd > 0 ? (value - stats.mean) / stats.sd : null;
  return (
    <div className="is-tip">
      <div className="is-tip-h">
        {title} · {when(String(label))}
      </div>
      <div className="is-tip-row is-tip-val">
        <span>{valueName}</span>
        <b>{value === null ? "—" : fmt(value)}</b>
        <span>{z === null ? "" : `(${z >= 0 ? "+" : "−"}${Math.abs(z).toFixed(2)}σ)`}</span>
      </div>
      {stats &&
        BANDS.map((b) => (
          <div key={b.key} className="is-tip-row" style={{ color: b.color }}>
            <span>{b.label.replace("-", "−")}</span>
            <b>{fmt(stats.mean + b.k * stats.sd)}</b>
            <span />
          </div>
        ))}
    </div>
  );
}

// One AMC line under the SIP chart, in its own units and its own Mean / ±1 /
// ±2 SD bands, on the same months (Monthly) or every session (Daily). Its
// heading gives how it moves with SIP YoY % (month averages): Corr and R²,
// with SIP shifted by the lead / lag the stepper is on.
// "SIP leads by 2 months" → "Net flow leads by 2 months" on the net flow chart.
function flowShiftText(shift: number, flowName: string): string {
  return sipShiftText(shift).replace(/^SIP/, flowName);
}

function OverlayChart({
  k,
  amc,
  rows,
  failed,
  months,
  daily: dailyView,
  sipYoyAll,
  sipShift,
  runningMonth,
  aumYoy,
  avgDays,
  lineAvgDays,
  flowName,
  avgMonths,
}: {
  k: SipOverlayKey;
  amc: SipCompareAmc;
  rows: DatedValue[] | null;
  /** The line's data couldn't be loaded (PE). */
  failed: boolean;
  months: readonly string[];
  daily: boolean;
  /** Every month's SIP YoY (the whole history, so a shift can reach before the chart's first month). */
  sipYoyAll: ReadonlyMap<string, number>;
  sipShift: number;
  /** Today's month, still running: left out of the month averages. */
  runningMonth: string | null;
  /** AUM YoY on: the AMC's N-day AUM YoY; `rows` are then N-day averages on its dates. */
  aumYoy: DatedValue[] | null;
  avgDays: number;
  /** AUM YoY on: the N of the line's own average, or null when it's each day's value. */
  lineAvgDays: number | null;
  /** The monthly trend's flow: "SIP", "Net flow" or "Bulk flow". */
  flowName: string;
  /** Monthly trend: the N of its N-month average; the line's month averages are put on the same N months. */
  avgMonths: number;
}) {
  const vsAum = aumYoy !== null;
  const daily = dailyView || vsAum;
  const aumCorr = useMemo(() => (aumYoy && rows ? dailyCorrelation(aumYoy, rows) : null), [aumYoy, rows]);
  const monthly = useMemo(
    () => (rows ? rollMonthlyAverages(completeMonthlyAverages(rows, runningMonth), vsAum ? 1 : avgMonths) : null),
    [rows, runningMonth, vsAum, avgMonths]
  );
  const avgNote = avgMonths > 1 ? `, ${avgMonths}M avg` : "";
  const corr = monthly ? shiftedSipCorrelation(sipYoyAll, monthly, months, sipShift) : null;
  const data = useMemo(
    () =>
      !rows || !monthly
        ? []
        : daily
          ? rows.map((r) => ({ key: r.date, v: r.value }))
          : months.map((m) => ({ key: m, v: monthly.get(m) ?? null })),
    [rows, monthly, daily, months]
  );
  // Daily: one tick per month at its first session, so two ticks never read the same month.
  const dailyTicks = useMemo(() => {
    if (!daily || !rows) return undefined;
    const firsts: string[] = [];
    let last = "";
    for (const r of rows) {
      const m = r.date.slice(0, 7);
      if (m !== last) firsts.push(r.date);
      last = m;
    }
    return firsts;
  }, [daily, rows]);
  const values = data.map((d) => d.v).filter((v): v is number => v !== null);
  const stats = meanSd(values);
  const scale = niceScale([...values, ...(stats ? BANDS.map((b) => stats.mean + b.k * stats.sd) : [])]);
  const what =
    k === "ratio"
      ? `Share price ÷ ${amc.maDays}D-avg AUM${amc.aumOnlyAveraging ? "" : ` (price ${amc.maDays}D-avg too)`}`
      : k === "regression"
        ? "Share price ÷ Best fit line price"
        : "TTM PE";
  return (
    <div className="is-ov" aria-label={`${OVERLAY_LABEL[k]} · ${amc.name}`}>
      <div className="is-ov-head">
        <b style={{ color: OVERLAY_COLOR[k] }}>
          <span className="is-sw" style={{ background: OVERLAY_COLOR[k] }} />
          {OVERLAY_LABEL[k]} · {amc.name}
        </b>
        <span>
          {what} ·{" "}
          {vsAum
            ? lineAvgDays
              ? `${lineAvgDays}-trading-day average, daily`
              : "each day's value"
            : daily
              ? "daily, to the latest close"
              : avgMonths > 1
                ? `${avgMonths}-month averages`
                : "month averages"}{" "}
          · bands: Mean ±1 / ±2 SD of the {daily ? "days" : "months"} shown
        </span>
        {failed ? (
          <span>Couldn&apos;t load the {OVERLAY_LABEL[k]} data</span>
        ) : rows === null ? (
          <span>Loading…</span>
        ) : vsAum ? (
          aumCorr ? (
            <span>
              vs AUM YoY ({avgDays}D avg): Corr <strong>{signed(aumCorr.r)}</strong> · R² <strong>{aumCorr.r2.toFixed(2)}</strong> ·{" "}
              {aumCorr.n} days
            </span>
          ) : (
            <span>Under {MIN_CORRELATION_DAYS} days of overlap with AUM YoY to compare</span>
          )
        ) : corr ? (
          <span>
            vs {flowName} YoY
            {avgNote || sipShift !== 0
              ? ` (${[avgNote.slice(2), sipShift !== 0 ? flowShiftText(sipShift, flowName) : ""].filter(Boolean).join(", ")})`
              : ""}
            : Corr <strong>{signed(corr.r)}</strong> · R² <strong>{corr.r2.toFixed(2)}</strong> · {corr.n} months
          </span>
        ) : (
          <span>
            Under {MIN_CORRELATION_MONTHS} months of overlap with {flowName} YoY
            {sipShift !== 0 ? ` (${flowShiftText(sipShift, flowName)})` : ""} to compare
          </span>
        )}
      </div>
      <div className="is-ov-chart">
        {values.length === 0 ? (
          <p className="aa-note">{rows === null || failed ? "" : `No ${OVERLAY_LABEL[k]} data in this range.`}</p>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={data}
              margin={{ top: 8, right: 48, left: 8, bottom: 4 }}
              syncId={vsAum ? AUM_SYNC_ID : daily ? undefined : SYNC_ID}
              syncMethod={vsAum ? "value" : "index"}
            >
              <CartesianGrid stroke="#eef0f3" vertical={false} />
              <XAxis
                dataKey="key"
                ticks={dailyTicks}
                tickFormatter={daily ? dayLabel : monthShortLabel}
                tick={{ fontSize: 11, fill: "#686b72" }}
                minTickGap={daily ? 40 : 24}
              />
              <YAxis
                domain={scale.domain}
                ticks={scale.ticks}
                tickFormatter={OVERLAY_TICK[k]}
                tick={{ fontSize: 11, fill: "#686b72" }}
                width={48}
              />
              <Tooltip
                content={(p) => (
                  <LevelsTooltip
                    active={p.active}
                    payload={p.payload}
                    label={p.label}
                    title={`${OVERLAY_LABEL[k]} · ${amc.name}`}
                    valueName={k === "pe" ? "PE" : "Ratio"}
                    when={(key) => (daily ? key : monthLabel(key))}
                    fmt={OVERLAY_VALUE[k]}
                    stats={stats}
                  />
                )}
              />
              {stats &&
                BANDS.map((b) => (
                  <ReferenceLine
                    key={b.key}
                    y={stats.mean + b.k * stats.sd}
                    stroke={b.color}
                    strokeDasharray={b.k === 0 ? undefined : "4 4"}
                    label={{
                      value: b.label,
                      position: "right",
                      fontSize: 10,
                      fill: b.color,
                    }}
                  />
                ))}
              <Line
                type="monotone"
                dataKey="v"
                stroke={OVERLAY_COLOR[k]}
                strokeWidth={2}
                dot={false}
                connectNulls
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

// The trend chart's AUM basis (2026-12-07, the user's design): the AMC's
// daily equity AUM on an N-day average. YoY %: each session's average over
// its last N sessions against the N sessions ending a year earlier, with Mean ±1 / ±2
// SD of the days shown; Absolute: the N-day average itself, in ₹ Cr.
function AumMainChart({
  name,
  what,
  historyStart,
  yoyRows,
  absRows,
  mode,
  avgDays,
  firstPossible,
}: {
  /** Whose AUM: the AMC's name, or "Industry equity" / "Industry total". */
  name: string;
  /** The read-out's wording for the series, e.g. "equity AUM" or "total industry AUM". */
  what: string;
  /** The daily AUM history's first date. */
  historyStart: string | null;
  yoyRows: DatedValue[];
  absRows: DatedValue[];
  mode: "abs" | "yoy";
  avgDays: number;
  /** The first date the history allows for this N. */
  firstPossible: string | null;
}) {
  const rows = mode === "yoy" ? yoyRows : absRows;
  const values = rows.map((r) => r.value);
  const yoyValues = yoyRows.map((r) => r.value);
  const stats = meanSd(yoyValues);
  const current = yoyValues.at(-1) ?? null;
  const z = stats && current !== null && stats.sd > 0 ? (current - stats.mean) / stats.sd : null;
  const scale = niceScale(mode === "yoy" ? [...values, ...(stats ? BANDS.map((b) => stats.mean + b.k * stats.sd) : [])] : values);
  const data = rows.map((r) => ({ key: r.date, v: r.value }));
  const ticks = useMemo(() => {
    const firsts: string[] = [];
    let last = "";
    for (const r of rows) {
      const m = r.date.slice(0, 7);
      if (m !== last) firsts.push(r.date);
      last = m;
    }
    return firsts;
  }, [rows]);
  const days = `${avgDays} trading day${avgDays === 1 ? "" : "s"}`;
  return (
    <>
      <p className="is-read">
        {stats && current !== null && (
          <>
            Mean YoY {pctText(stats.mean)} · Current {pctText(current)}
            {z !== null && (
              <>
                {" "}
                ·{" "}
                <span className={z >= 0 ? "is-z-pos" : "is-z-neg"}>
                  Z-score {z >= 0 ? "+" : ""}
                  {z.toFixed(2)}σ
                </span>
              </>
            )}{" "}
            · {stats.n} days ·{" "}
          </>
        )}
        {mode === "yoy"
          ? `Avg daily ${what} over the last ${days} vs the same ${days} a year earlier`
          : `Avg daily ${what} over the last ${days}`}
        {historyStart && firstPossible && mode === "yoy" && (
          <>
            {" "}
            · starts {dayText(firstPossible)} (daily AUM from {dayText(historyStart)}; days are trading days)
          </>
        )}
      </p>
      <div className="is-chart">
        {data.length === 0 ? (
          <p className="aa-note">No AUM YoY in this range: the daily AUM history needs a year plus {days} behind each point.</p>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 12, right: 48, left: 8, bottom: 4 }} syncId={AUM_SYNC_ID} syncMethod="value">
              <CartesianGrid stroke="#eef0f3" vertical={false} />
              <XAxis dataKey="key" ticks={ticks} tickFormatter={dayLabel} tick={{ fontSize: 11, fill: "#686b72" }} minTickGap={40} />
              <YAxis
                domain={scale.domain}
                ticks={scale.ticks}
                tickFormatter={(v: number) => (mode === "yoy" ? `${Math.round(v * 100)}%` : formatLedgerInr(v))}
                tick={{ fontSize: 11, fill: "#686b72" }}
                width={mode === "yoy" ? 48 : 72}
              />
              <Tooltip
                content={(p) => (
                  <LevelsTooltip
                    active={p.active}
                    payload={p.payload}
                    label={p.label}
                    title={`${name} AUM · ${avgDays}D avg`}
                    valueName={mode === "yoy" ? "YoY" : "₹ Cr"}
                    when={(key) => dayText(key)}
                    fmt={mode === "yoy" ? pctText : (v) => formatLedgerInr(v)}
                    stats={mode === "yoy" ? stats : null}
                  />
                )}
              />
              {mode === "yoy" &&
                stats &&
                BANDS.map((b) => (
                  <ReferenceLine
                    key={b.key}
                    y={stats.mean + b.k * stats.sd}
                    stroke={b.color}
                    strokeDasharray={b.k === 0 ? undefined : "4 4"}
                    label={{
                      value: b.label,
                      position: "right",
                      fontSize: 10,
                      fill: b.color,
                    }}
                  />
                ))}
              <Line type="monotone" dataKey="v" stroke={AUM_COLOR} strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </>
  );
}

// Growth ÷ PE (2026-12-07, the user's third chart, under the PE chart):
// the trend chart's growth (industry SIP YoY, or the AMC's AUM YoY) in %
// points over the AMC's PE, on the PE line's own dates and averaging, with
// Mean ±1 / ±2 SD of the points shown.
const GPE_COLOR = "#be185d";
function GrowthPeChart({
  title,
  what,
  rows,
  daily,
  failed,
  loading,
}: {
  title: string;
  what: string;
  rows: DatedValue[];
  daily: boolean;
  failed: boolean;
  loading: boolean;
}) {
  const values = rows.map((r) => r.value);
  const stats = meanSd(values);
  const current = values.at(-1) ?? null;
  const z = stats && current !== null && stats.sd > 0 ? (current - stats.mean) / stats.sd : null;
  const scale = niceScale([...values, ...(stats ? BANDS.map((b) => stats.mean + b.k * stats.sd) : [])]);
  const data = rows.map((r) => ({ key: r.date, v: r.value }));
  const ticks = useMemo(() => {
    if (!daily) return undefined;
    const firsts: string[] = [];
    let last = "";
    for (const r of rows) {
      const m = r.date.slice(0, 7);
      if (m !== last) firsts.push(r.date);
      last = m;
    }
    return firsts;
  }, [daily, rows]);
  const fmt = (v: number) => v.toFixed(2);
  return (
    <div className="is-ov" aria-label={title}>
      <div className="is-ov-head">
        <b style={{ color: GPE_COLOR }}>
          <span className="is-sw" style={{ background: GPE_COLOR }} />
          {title}
        </b>
        <span>
          {what} · bands: Mean ±1 / ±2 SD of the {daily ? "days" : "months"} shown
        </span>
        {failed ? (
          <span>Couldn&apos;t load the PE data</span>
        ) : loading ? (
          <span>Loading…</span>
        ) : (
          stats &&
          current !== null && (
            <span>
              Mean {fmt(stats.mean)} · Current <strong>{fmt(current)}</strong>
              {z !== null && (
                <>
                  {" "}
                  ·{" "}
                  <span className={z >= 0 ? "is-z-pos" : "is-z-neg"}>
                    Z-score {z >= 0 ? "+" : ""}
                    {z.toFixed(2)}σ
                  </span>
                </>
              )}{" "}
              · {stats.n} {daily ? "days" : "months"}
            </span>
          )
        )}
      </div>
      <div className="is-ov-chart">
        {data.length === 0 ? (
          <p className="aa-note">{failed || loading ? "" : "No overlap of growth and PE in this range."}</p>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={data}
              margin={{ top: 8, right: 48, left: 8, bottom: 4 }}
              syncId={daily ? AUM_SYNC_ID : SYNC_ID}
              syncMethod={daily ? "value" : "index"}
            >
              <CartesianGrid stroke="#eef0f3" vertical={false} />
              <XAxis
                dataKey="key"
                ticks={ticks}
                tickFormatter={daily ? dayLabel : monthShortLabel}
                tick={{ fontSize: 11, fill: "#686b72" }}
                minTickGap={daily ? 40 : 24}
              />
              <YAxis domain={scale.domain} ticks={scale.ticks} tickFormatter={fmt} tick={{ fontSize: 11, fill: "#686b72" }} width={48} />
              <Tooltip
                content={(p) => (
                  <LevelsTooltip
                    active={p.active}
                    payload={p.payload}
                    label={p.label}
                    title={title}
                    valueName="Ratio"
                    when={(key) => (daily ? dayText(key) : monthLabel(key))}
                    fmt={fmt}
                    stats={stats}
                  />
                )}
              />
              {stats &&
                BANDS.map((b) => (
                  <ReferenceLine
                    key={b.key}
                    y={stats.mean + b.k * stats.sd}
                    stroke={b.color}
                    strokeDasharray={b.k === 0 ? undefined : "4 4"}
                    label={{ value: b.label, position: "right", fontSize: 10, fill: b.color }}
                  />
                ))}
              <Line type="monotone" dataKey="v" stroke={GPE_COLOR} strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

function TrendPanel({
  points,
  latest,
  followRange,
  allWindow,
  amc,
  industry,
  initial,
  onSaved,
}: {
  points: readonly MonthlyFlowPoint[];
  latest: string;
  followRange: RangeOption;
  allWindow: FitHistoryWindow | null;
  amc: SipCompareAmc | null;
  industry: SipIndustryAum | null;
  /** The owner's saved controls (or the view's defaults): what the tab opens on. */
  initial: IndustrySipViewSettings;
  onSaved: (s: IndustrySipViewSettings) => void;
}) {
  // A saved Range wins over following the Ratio / Regression period.
  const baseRange = initial.range ?? followRange;
  const [picked, setPicked] = useState<{
    range: RangeOption;
    under: RangeOption;
  } | null>(null);
  const range = picked && picked.under === baseRange ? picked.range : baseRange;
  const setRange = (v: RangeOption) => setPicked({ range: v, under: baseRange });
  // YoY % opens first (2026-12-03, the user's call); Absolute is one click away.
  const [mode, setMode] = useState<"abs" | "yoy">(initial.mode);
  // Opens with the PE chart only, in Monthly view (2026-12-03, the user's call).
  const [shown, setShown] = useState<Record<SipOverlayKey, boolean>>(initial.shown);
  const [lineView, setLineView] = useState<"monthly" | "daily">(initial.lineView);
  // On the AUM YoY chart the PE / Ratio lines are on the same N-day average,
  // or each day's own value (2026-12-07, the user's toggle).
  const [aumLineView, setAumLineView] = useState<"avg" | "daily">(initial.aumLineView);
  // What the trend chart draws (2026-12-07, the user's dropdown): industry SIP,
  // or the selected AMC's daily AUM on an N-day average (Avg days is typed).
  // Net flows added 2026-12-08 (the user's call): industry equity net flows, drawn like the SIP.
  // Bulk flows added 2026-12-08 (the user's call): equity net flows − SIP, drawn
  // exactly like net flows (YoY % blank where the year-earlier average isn't positive).
  // Industry AUM YoY added 2026-12-10 (the user's call): the industry's
  // AMFI-anchored daily AUM (the AUM Summary's Industry tab), drawn exactly
  // like the AMC's, with an Equity / Total toggle (opens on Equity).
  const [basis, setBasis] = useState<Basis>(initial.basis);
  const [indKind, setIndKind] = useState<"equity" | "total">(initial.indKind);
  const indOn = basis === "ind" && !!industry && industry.points.length > 0;
  const aumOn = (basis === "aum" && amc !== null) || indOn;
  const flowKey: FlowKey = basis === "aum" || basis === "ind" ? "sip" : basis;
  // The daily AUM the AUM charts use: the AMC's equity AUM, or the industry's.
  const aumSeries = useMemo<DatedValue[] | null>(() => {
    if (indOn && industry) return industry.points.map((p) => ({ date: p.date, value: indKind === "equity" ? p.equityCr : p.totalCr }));
    if (basis === "aum" && amc)
      return trimToLastContinuousRun(amc.entry.aumHistory).map((p) => ({ date: p.date, value: p.liveAumCr }));
    return null;
  }, [indOn, industry, indKind, basis, amc]);
  const aumName = indOn ? (indKind === "equity" ? "Industry equity" : "Industry total") : (amc?.name ?? "");
  const aumWhat = indOn ? (indKind === "equity" ? "industry equity AUM" : "total industry AUM") : "equity AUM";
  const flowName = FLOW_NAME[flowKey];
  const flowTitle = FLOW_TITLE[flowKey];
  // The monthly charts average whole months: Avg months, typed, each chart its
  // own box (2026-12-08, the user's call: SIP opens on 1, net and bulk flows on 3).
  const [monthsText, setMonthsText] = useState<Record<FlowKey, string>>({
    sip: String(initial.avgMonths.sip),
    netflow: String(initial.avgMonths.netflow),
    bulk: String(initial.avgMonths.bulk),
  });
  const avgMonthsText = monthsText[flowKey];
  const setAvgMonthsText = (v: string) => setMonthsText((t) => ({ ...t, [flowKey]: v }));
  const avgMonths = useMemo(
    () =>
      clampAvgMonths(
        avgMonthsText.trim() === "" || Number(avgMonthsText) === 0 ? FLOW_DEFAULT_MONTHS[flowKey] : Number(avgMonthsText)
      ),
    [avgMonthsText, flowKey]
  );
  const [avgText, setAvgText] = useState(String(initial.avgDays));
  // An empty or zero box (mid-typing) keeps the default rather than jumping to a 1-day window.
  const avgDays = useMemo(
    () => clampAvgDays(avgText.trim() === "" || Number(avgText) === 0 ? DEFAULT_AVG_DAYS : Number(avgText)),
    [avgText]
  );
  const anyShown = COMPARE_KEYS.some((k) => shown[k]);
  // Growth ÷ PE: on by default (2026-12-07, the user's call); needs the PE data even with the PE chart off.
  const [gpeOn, setGpeOn] = useState(initial.gpeOn);
  const { data: valuation, error: valuationError } = useAmcValuation(amc && (shown.pe || gpeOn) ? amc.slug : null);
  const full = useMemo(() => buildMonthlyFlowSeries(points, FLOW_METRIC[flowKey], avgMonths), [points, flowKey, avgMonths]);
  const startKey = allWindow ? monthKey(allWindow.from) : null;
  const { series, capped } = useMemo(() => {
    // A From date keeps its month onward (monthly data: 15 Jun 2024 keeps June).
    const from = fromRangeDate(range);
    const months = rangeMonths(range);
    const last = from ? full.filter((p) => p.key >= monthKey(from)) : months ? full.slice(-months) : full;
    const isCapped = startKey !== null && last.length > 0 && last[0].key < startKey;
    return {
      series: isCapped ? last.filter((p) => p.key >= startKey) : last,
      capped: isCapped,
    };
  }, [full, range, startKey]);
  const rangeOptions = RANGE_OPTIONS.map((o) => ({
    value: o.value,
    label: o.value === "all" ? allRangeLabel(allWindow) : o.label,
  }));
  const yoys = series.map((p) => p.yoyPct).filter((v): v is number => v !== null);
  const stats = meanSd(yoys);
  const current = yoys.at(-1) ?? null;
  const z = stats && current !== null && stats.sd !== 0 ? (current - stats.mean) / stats.sd : null;
  const bandValues = stats ? BANDS.map((b) => stats.mean + b.k * stats.sd) : [];
  const absScale = niceScale(series.map((p) => p.value));
  const yoyScale = niceScale([...yoys, ...bandValues]);
  const tooltipStyle = {
    background: "#fff",
    border: "1px solid #d9d9d4",
    borderRadius: 0,
    fontSize: 12,
  };

  // The AMC lines: the Ratio and Regression tabs' own series on the toolbar's
  // Moving avg / AUM-only avg, and the PE chart's TTM PE (with today's live
  // point). All start at this chart's first month -- the Ratio and the
  // Regression fit take that as a From date -- rather than counting the
  // range back from today, so a 6M / 1Y range covers the same months as the
  // SIP chart (whose latest month lags today by AMFI's ~10-day publishing).
  const months = useMemo(() => series.map((p) => p.key), [series]);
  // SIP lead / lag (±6, the user's stepper): the SIP line is drawn `sipShift`
  // months later (+, SIP leads) or earlier (−), so each month on the axis
  // shows the SIP being compared with the AMC lines' same month. Taken from
  // the whole history, so a shift can bring in SIP from before the window.
  // The bands, Mean and Z-score stay those of the months as published.
  const [sipShift, setSipShift] = useState(initial.sipShift);
  const sipYoyAll = useMemo(() => new Map(full.flatMap((p) => (p.yoyPct === null ? [] : [[p.key, p.yoyPct] as const]))), [full]);
  const plotted = useMemo(() => {
    if (sipShift === 0) return series;
    const byKey = new Map(full.map((p) => [p.key, p]));
    return months.map((x) => {
      const src = byKey.get(shiftMonth(x, -sipShift));
      return { key: x, value: src?.value ?? null, yoyPct: src?.yoyPct ?? null };
    });
  }, [series, full, months, sipShift]);
  const sipMonthAt = (x: string) =>
    sipShift === 0 ? monthLabel(x) : `${monthLabel(shiftMonth(x, -sipShift))} ${flowName}, drawn at ${monthLabel(x)}`;
  // The axes cover what's drawn: a shift can bring in SIP from outside the window.
  const shownYoyScale =
    sipShift === 0 ? yoyScale : niceScale([...plotted.flatMap((p) => (p.yoyPct === null ? [] : [p.yoyPct])), ...bandValues]);
  const shownAbsScale = sipShift === 0 ? absScale : niceScale(plotted.flatMap((p) => (p.value === null ? [] : [p.value])));
  const windowStart = months.length ? `${months[0]}-01` : null;
  const lineRange: RangeOption = windowStart ? (`from:${windowStart}` as RangeOption) : range;
  // Today's (IST) month is still running: no month average for it in the correlations.
  const runningMonth = toIstDateString(new Date()).slice(0, 7);
  // AUM YoY: the AMC's N-session AUM YoY over the whole history, then from
  // the chart's first month on; its first date is the earliest the history allows.
  const aumYoyAll = useMemo(() => (aumSeries ? rollingYoy(aumSeries, avgDays) : null), [aumSeries, avgDays]);
  const aumFirstPossible = aumYoyAll?.[0]?.date ?? null;
  // For an AMC whose PE starts after the window (a recent listing), the AUM
  // charts start on the PE line's first date instead (2026-12-11, the user's
  // ask): its first PE date, i.e. the listing day (the user's pick over the
  // averaged PE line's first date, which comes N sessions later).
  const peStart = useMemo(() => {
    if (!aumOn || !valuation) return null;
    return valuation.points.find((p) => p.pe !== null && Number.isFinite(p.pe))?.date ?? null;
  }, [aumOn, valuation]);
  const aumStart = windowStart && peStart ? (peStart > windowStart ? peStart : windowStart) : (windowStart ?? peStart);
  const aumYoy = useMemo(
    () => (aumYoyAll && aumStart ? aumYoyAll.filter((r) => r.date >= aumStart) : aumYoyAll),
    [aumYoyAll, aumStart]
  );
  // Absolute on the AUM basis: the N-day average AUM itself, from the window's start.
  const aumAbs = useMemo(() => {
    if (!aumSeries) return null;
    const all = rollingAverage(aumSeries, avgDays);
    return aumStart ? all.filter((r) => r.date >= aumStart) : all;
  }, [aumSeries, avgDays, aumStart]);
  // With AUM YoY on, the AMC lines are built from far enough before the
  // window that its first session has N sessions behind it (N sessions ≈
  // 1.5N calendar days with weekends and holidays; 2N + 10 to be safe), put
  // on the same N-session average and cut to AUM YoY's dates, so every chart
  // starts the same day.
  const lookbackStart = aumOn && windowStart ? addDays(windowStart, -(2 * avgDays + 10)) : windowStart;
  const builtRange: RangeOption = aumOn && lookbackStart ? (`from:${lookbackStart}` as RangeOption) : lineRange;
  const lines = useMemo(() => {
    const out: Record<SipOverlayKey, DatedValue[] | null> = {
      ratio: null,
      regression: null,
      pe: null,
    };
    if (!amc) return out;
    const { entry } = amc;
    if (shown.ratio) {
      out.ratio = ratioDailySeries(entry.aumHistory, entry.stockPriceSeries, {
        maDays: amc.maDays,
        range: builtRange,
        aumOnlyAveraging: amc.aumOnlyAveraging,
      });
    }
    if ((shown.pe || gpeOn) && valuation) {
      out.pe = peDailySeries(
        withLiveValuationPoint(valuation.points, entry.stockPriceSeries.at(-1), entry.stockPriceSeries),
        lookbackStart
      );
    }
    if (aumYoy) {
      const from = aumYoy[0]?.date ?? null;
      for (const k of COMPARE_KEYS) {
        const rows = out[k];
        if (rows) out[k] = (aumLineView === "avg" ? rollingAverage(rows, avgDays) : rows).filter((r) => from !== null && r.date >= from);
      }
    }
    return out;
  }, [amc, shown, gpeOn, builtRange, lookbackStart, valuation, aumYoy, avgDays, aumLineView]);
  // Growth ÷ PE on the PE line's own dates: AUM YoY day by day, or the SIP
  // YoY drawn at each month (so a lead / lag carries through) against that
  // month's average PE (Monthly) or each day's PE (Daily).
  const gpeDaily = aumOn || lineView === "daily";
  const gpePairs = useMemo(() => {
    const pe = lines.pe;
    if (!gpeOn || !pe) return null;
    if (aumOn) {
      const g = new Map((aumYoy ?? []).map((r) => [r.date, r.value]));
      return growthPePairs(pe, (d) => g.get(d));
    }
    const sipAt = new Map(plotted.flatMap((p) => (p.yoyPct === null ? [] : [[p.key, p.yoyPct] as const])));
    if (lineView === "daily") return growthPePairs(pe, (d) => sipAt.get(d.slice(0, 7)));
    const peMonthly = rollMonthlyAverages(completeMonthlyAverages(pe, runningMonth), avgMonths);
    const monthRows = months.flatMap((m) => {
      const v = peMonthly.get(m);
      return v === undefined ? [] : [{ date: m, value: v }];
    });
    return growthPePairs(monthRows, (m) => sipAt.get(m));
  }, [gpeOn, lines, aumOn, aumYoy, plotted, lineView, runningMonth, months, avgMonths]);
  const gpeRows = useMemo(() => gpePairs?.map((p) => ({ date: p.date, value: p.growth / p.pe })) ?? null, [gpePairs]);
  // PE regressed on the same growth: PE = M × YoY% + C (2026-12-10, the user's ask).
  const gpeFit = useMemo(() => (gpePairs ? fitPeOnGrowth(gpePairs) : null), [gpePairs]);
  // R² of the PE-on-AUM-YoY fit at each Avg days value, on this AMC and window
  // (2026-12-11, the user's ask: which averaging fits best).
  const avgDaysFits = useMemo(() => {
    if (!aumOn || !gpeOn || !amc || !valuation || !aumSeries) return null;
    const pe = peDailySeries(withLiveValuationPoint(valuation.points, amc.entry.stockPriceSeries.at(-1), amc.entry.stockPriceSeries), null);
    return fitPeOnAumYoyByAvgDays(aumSeries, pe, windowStart, aumLineView === "avg");
  }, [aumOn, gpeOn, amc, valuation, aumSeries, windowStart, aumLineView]);
  const overlayKeys = COMPARE_KEYS;
  const stickyTop = useSiteHeaderHeight();
  const [pinned, setPinned] = usePinnedControls();
  // Save (owner only, 2026-12-11, the user's ask): every viewer's tab opens on
  // the controls as they are now. The Range is saved only once it was picked
  // here; otherwise the tab keeps following the Ratio / Regression period.
  const { owner } = useOwnerSession();
  const viewNow = useMemo<IndustrySipViewSettings>(
    () => ({
      basis,
      indKind,
      mode,
      range: picked && picked.under === baseRange ? picked.range : initial.range,
      avgDays,
      avgMonths: Object.fromEntries(
        (["sip", "netflow", "bulk"] as const).map((k) => [
          k,
          clampAvgMonths(monthsText[k].trim() === "" || Number(monthsText[k]) === 0 ? FLOW_DEFAULT_MONTHS[k] : Number(monthsText[k])),
        ])
      ) as Record<FlowKey, number>,
      shown,
      gpeOn,
      lineView,
      aumLineView,
      sipShift,
    }),
    [basis, indKind, mode, picked, baseRange, initial.range, avgDays, monthsText, shown, gpeOn, lineView, aumLineView, sipShift]
  );
  const [savedNow, setSavedNow] = useState<IndustrySipViewSettings>(initial);
  const unchanged = JSON.stringify(viewNow) === JSON.stringify(savedNow);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch(VIEW_DEFAULTS_KEY, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(viewNow),
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 403) await markSignedOut();
      if (!res.ok) throw new Error(body.error ?? "Save failed");
      setSavedNow(viewNow);
      onSaved(viewNow);
      toast.success("Saved: the Industry SIP tab now opens like this for everyone");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="pl-panel is-trend" aria-label="Industry SIP trend">
      <div className="pl-band">
        {aumOn ? (
          <>
            {indOn ? aumName : `${aumName} equity`} AUM · {mode === "yoy" ? "YoY growth" : "trend"}{" "}
            <span className="pl-band-unit">
              ₹ Cr · {avgDays}-day average
              {indOn && industry?.lastAmfiMonth ? ` · AMFI month-ends to ${monthLabel(industry.lastAmfiMonth)}` : ""} · daily to{" "}
              {aumSeries?.at(-1) ? dayText(aumSeries.at(-1)!.date) : "—"}
            </span>
          </>
        ) : (
          <>
            {FLOW_BAND[flowKey]} · {mode === "yoy" ? "YoY growth" : "trend"}{" "}
            <span className="pl-band-unit">
              ₹ Cr · AMFI{avgMonths > 1 ? ` · ${avgMonths}-month average` : ""} · data to {monthLabel(latest)}
            </span>
          </>
        )}
      </div>
      <div className={pinned ? "is-sticky" : undefined} style={pinned ? { top: stickyTop } : undefined}>
        <div className="is-ctrl">
          <label className="is-basis">
            Chart
            <select
              value={basis}
              onChange={(e) => setBasis(e.target.value as Basis)}
              aria-label="What the trend chart shows"
            >
              <option value="sip">Industry SIP growth</option>
              <option value="aum" disabled={!amc}>
                {amc ? amc.name : "AMC"} AUM YoY growth
              </option>
              <option value="ind" disabled={!industry || industry.points.length === 0}>
                Industry AUM YoY growth
              </option>
              <option value="netflow">Industry net flows growth</option>
              <option value="bulk">Bulk flows</option>
            </select>
          </label>
          {!aumOn && (
            <label className="is-avg">
              Avg months
              <input
                type="number"
                inputMode="numeric"
                min={MIN_AVG_MONTHS}
                max={MAX_AVG_MONTHS}
                step={1}
                value={avgMonthsText}
                onChange={(e) => setAvgMonthsText(e.target.value)}
                onBlur={() => setAvgMonthsText(String(avgMonths))}
                aria-label="Months in the average"
              />
            </label>
          )}
          {aumOn && (
            <label className="is-avg">
              Avg days
              <input
                type="number"
                inputMode="numeric"
                min={MIN_AVG_DAYS}
                max={MAX_AVG_DAYS}
                step={1}
                value={avgText}
                onChange={(e) => setAvgText(e.target.value)}
                onBlur={() => setAvgText(String(avgDays))}
                aria-label="Days in the average"
              />
            </label>
          )}
          <span>Range</span>
          <Segment label="Date range" options={rangeOptions} value={range} onChange={setRange} />
          <span className="is-seg">
            <RangeFromButton value={range} onChange={setRange} label={fromRangeLabel(range, allWindow)} max={allWindow?.to} />
          </span>
          <Segment
            label="Chart mode"
            options={[
              { value: "abs" as const, label: "Absolute" },
              { value: "yoy" as const, label: "YoY %" },
            ]}
            value={mode}
            onChange={setMode}
          />
          {basis === "ind" && (
            <Segment
              label="Industry AUM"
              options={[
                { value: "equity" as const, label: "Industry Equity" },
                { value: "total" as const, label: "Total" },
              ]}
              value={indKind}
              onChange={setIndKind}
            />
          )}
          {capped && range !== "all" && longerThanDataNote(range, allWindow) && (
            <span style={{ color: "#686b72", fontSize: 12 }}>{longerThanDataNote(range, allWindow)}</span>
          )}
          <span className="is-seg is-pin">
            <button
              type="button"
              aria-pressed={pinned}
              onClick={() => setPinned(!pinned)}
              title={
                pinned
                  ? "The controls stay on screen while you scroll. Click to let them scroll away and give the charts the full screen."
                  : "The controls scroll away with the page. Click to keep them on screen while you scroll."
              }
            >
              {pinned ? "Unpin controls" : "Pin controls"}
            </button>
          </span>
          {owner && (
            <span className="is-seg is-save">
              <button
                type="button"
                aria-pressed={unchanged}
                disabled={saving || unchanged}
                onClick={save}
                title={
                  unchanged
                    ? "This is the saved view: every viewer's Industry SIP tab opens like this."
                    : "Save these controls (Chart, Avg days, Range, mode, toggles and Compare lines) as the view every viewer's Industry SIP tab opens on."
                }
              >
                {saving ? "Saving…" : unchanged ? "Saved view" : "Save view"}
              </button>
            </span>
          )}
        </div>
        <div className="is-ctrl">
          <span>Compare {amc ? amc.name : ""}</span>
          <span className="is-seg" role="group" aria-label="Compare with the AMC's lines">
            {overlayKeys.map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={shown[k]}
                disabled={!amc}
                onClick={() => setShown((s) => ({ ...s, [k]: !s[k] }))}
                title={
                  amc ? `Show ${amc.name}'s ${OVERLAY_LABEL[k]} under the ${aumOn ? `${aumName} AUM` : flowName} chart` : "Loading the AMC's data…"
                }
              >
                <span className="is-sw" style={{ background: OVERLAY_COLOR[k] }} />
                {OVERLAY_LABEL[k]}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={gpeOn}
              disabled={!amc}
              onClick={() => setGpeOn((v) => !v)}
              title={amc ? `Show ${aumOn ? `${aumName} AUM` : flowName} YoY ÷ ${amc.name}'s PE` : "Loading the AMC's data…"}
            >
              <span className="is-sw" style={{ background: GPE_COLOR }} />
              Growth ÷ PE
            </button>
          </span>
          {aumOn && (overlayKeys.some((k) => shown[k]) || gpeOn) && (
            <Segment
              label="PE and Ratio lines"
              options={[
                { value: "avg" as const, label: `${avgDays}D avg` },
                { value: "daily" as const, label: "Daily" },
              ]}
              value={aumLineView}
              onChange={setAumLineView}
            />
          )}
          {(anyShown || gpeOn) && !aumOn && (
            <Segment
              label="AMC lines"
              options={[
                { value: "monthly" as const, label: "Monthly" },
                { value: "daily" as const, label: "Daily" },
              ]}
              value={lineView}
              onChange={setLineView}
            />
          )}
          {!aumOn && (
            <>
              <span>{flowName} lead / lag</span>
              <span className="is-seg is-step" role="group" aria-label={`${flowName} lead or lag, in months`}>
                <button
                  type="button"
                  aria-label={`Shift ${flowName} one month earlier`}
                  disabled={sipShift <= -MAX_SIP_SHIFT_MONTHS}
                  onClick={() => setSipShift((s) => Math.max(-MAX_SIP_SHIFT_MONTHS, s - 1))}
                >
                  −
                </button>
                <output aria-live="polite" title={flowShiftText(sipShift, flowName)}>
                  {sipShift === 0 ? "0" : `${sipShift > 0 ? "+" : "−"}${Math.abs(sipShift)}`} mo
                </output>
                <button
                  type="button"
                  aria-label={`Shift ${flowName} one month later`}
                  disabled={sipShift >= MAX_SIP_SHIFT_MONTHS}
                  onClick={() => setSipShift((s) => Math.min(MAX_SIP_SHIFT_MONTHS, s + 1))}
                >
                  +
                </button>
                <button type="button" disabled={sipShift === 0} onClick={() => setSipShift(0)}>
                  Reset
                </button>
              </span>
              <span>{flowShiftText(sipShift, flowName)}</span>
            </>
          )}
        </div>
      </div>
      {aumOn && aumYoy && aumAbs ? (
        <AumMainChart
          name={aumName}
          what={aumWhat}
          historyStart={aumSeries?.[0]?.date ?? null}
          yoyRows={aumYoy}
          absRows={aumAbs}
          mode={mode}
          avgDays={avgDays}
          firstPossible={aumFirstPossible}
        />
      ) : (
        <>
          {mode === "yoy" && stats && current !== null && z !== null && (
            <p className="is-read">
              Mean YoY {pctText(stats.mean)} · Current {pctText(current)} ·{" "}
              <span className={z >= 0 ? "is-z-pos" : "is-z-neg"}>
                Z-score {z >= 0 ? "+" : ""}
                {z.toFixed(2)}σ
              </span>{" "}
              · {stats.n} months
              {sipShift !== 0 && (
                <>
                  {" "}
                  · line drawn {Math.abs(sipShift)} month
                  {Math.abs(sipShift) === 1 ? "" : "s"} {sipShift > 0 ? "later" : "earlier"} ({flowShiftText(sipShift, flowName)})
                </>
              )}
            </p>
          )}
          <div className="is-chart">
            <ResponsiveContainer width="100%" height="100%">
              {mode === "abs" ? (
                <LineChart data={plotted} margin={{ top: 12, right: 24, left: 8, bottom: 4 }} syncId={SYNC_ID}>
                  <CartesianGrid stroke="#eef0f3" vertical={false} />
                  <XAxis dataKey="key" tickFormatter={monthShortLabel} tick={{ fontSize: 11, fill: "#686b72" }} minTickGap={24} />
                  <YAxis
                    domain={shownAbsScale.domain}
                    ticks={shownAbsScale.ticks}
                    tickFormatter={(v: number) => formatLedgerInr(v)}
                    tick={{ fontSize: 11, fill: "#686b72" }}
                    width={64}
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    labelFormatter={(k) => sipMonthAt(String(k))}
                    formatter={(v) => [
                      typeof v === "number" ? `₹${formatLedgerInr(v)} Cr` : "—",
                      avgMonths > 1 ? `${flowName} (${avgMonths}M avg)` : flowName,
                    ]}
                  />
                  <Line
                    type="monotone"
                    dataKey="value"
                    stroke="#2563eb"
                    strokeWidth={2}
                    dot={false}
                    connectNulls
                    isAnimationActive={false}
                  />
                </LineChart>
              ) : (
                <LineChart data={plotted} margin={{ top: 12, right: 48, left: 8, bottom: 4 }} syncId={SYNC_ID}>
                  <CartesianGrid stroke="#eef0f3" vertical={false} />
                  <XAxis dataKey="key" tickFormatter={monthShortLabel} tick={{ fontSize: 11, fill: "#686b72" }} minTickGap={24} />
                  <YAxis
                    domain={shownYoyScale.domain}
                    ticks={shownYoyScale.ticks}
                    tickFormatter={(v: number) => `${Math.round(v * 100)}%`}
                    tick={{ fontSize: 11, fill: "#686b72" }}
                    width={48}
                  />
                  <Tooltip
                    content={(p) => (
                      <LevelsTooltip
                        active={p.active}
                        payload={p.payload}
                        label={p.label}
                        title={`${flowTitle} YoY${avgMonths > 1 ? ` (${avgMonths}M avg)` : ""}`}
                        valueName="YoY"
                        when={sipMonthAt}
                        fmt={pctText}
                        stats={stats}
                      />
                    )}
                  />
                  {stats &&
                    BANDS.map((b) => (
                      <ReferenceLine
                        key={b.key}
                        y={stats.mean + b.k * stats.sd}
                        stroke={b.color}
                        strokeDasharray={b.k === 0 ? undefined : "4 4"}
                        label={{
                          value: b.label,
                          position: "right",
                          fontSize: 10,
                          fill: b.color,
                        }}
                      />
                    ))}
                  <Line
                    type="monotone"
                    dataKey="yoyPct"
                    stroke="#2563eb"
                    strokeWidth={2}
                    dot={false}
                    connectNulls
                    isAnimationActive={false}
                  />
                </LineChart>
              )}
            </ResponsiveContainer>
          </div>
        </>
      )}
      {amc &&
        overlayKeys
          .filter((k) => shown[k])
          .map((k) => (
            <OverlayChart
              key={`${k}-${amc.slug}`}
              k={k}
              amc={amc}
              rows={lines[k]}
              failed={k === "pe" && Boolean(valuationError) && !valuation}
              months={months}
              daily={lineView === "daily"}
              sipYoyAll={sipYoyAll}
              sipShift={sipShift}
              runningMonth={runningMonth}
              aumYoy={aumYoy}
              avgDays={avgDays}
              lineAvgDays={aumLineView === "avg" ? avgDays : null}
              flowName={flowName}
              avgMonths={avgMonths}
            />
          ))}
      {amc && gpeOn && (
        <GrowthPeRegression
          amcName={amc.name}
          growthName={aumOn ? (indOn ? `${aumName} AUM YoY` : "AUM YoY") : `${flowTitle} YoY`}
          fit={gpeFit}
          daily={gpeDaily}
          when={gpeDaily ? dayText : monthLabel}
          tick={gpeDaily ? dayLabel : monthShortLabel}
          avgDaysFits={avgDaysFits}
          avgDays={aumOn ? avgDays : null}
          onPickAvgDays={(d) => setAvgText(String(d))}
          failed={Boolean(valuationError) && !valuation}
          loading={!valuation && !valuationError}
        />
      )}
      {amc && gpeOn && (
        <GrowthPeChart
          title={`${aumOn ? `${aumName} AUM YoY` : `${flowTitle} YoY`} ÷ PE · ${amc.name}`}
          what={
            aumOn
              ? `${aumName} AUM YoY (${avgDays}D avg, % points) ÷ ${indOn ? `${amc.name} ` : ""}TTM PE (${aumLineView === "avg" ? `${avgDays}-trading-day average` : "each day's value"}), daily`
              : `${flowTitle} YoY (${avgMonths > 1 ? `${avgMonths}M avg, ` : ""}% points${sipShift !== 0 ? `, ${flowShiftText(sipShift, flowName)}` : ""}) ÷ ${amc.name} TTM PE (${lineView === "daily" ? "each day's value, daily" : avgMonths > 1 ? `${avgMonths}-month averages` : "month averages"})`
          }
          rows={gpeRows ?? []}
          daily={gpeDaily}
          failed={Boolean(valuationError) && !valuation}
          loading={!valuation && !valuationError}
        />
      )}
    </section>
  );
}

// The trend's title band and controls float under the site's sticky header
// while the charts scroll; this tracks that header's height (it wraps on
// narrow screens), so the controls sit just below it rather than under it.
function useSiteHeaderHeight(): number {
  const [h, setH] = useState(0);
  useEffect(() => {
    const el = document.getElementById("site-header");
    if (!el) return;
    const read = () => setH(el.getBoundingClientRect().height);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return h;
}

// Whether the trend's controls float while the charts scroll. Pinned by
// default; the choice is remembered in this browser so someone who prefers
// the charts full-height doesn't have to unpin on every visit.
const PIN_STORAGE_KEY = "industry-sip-controls-pinned";

function usePinnedControls(): [boolean, (v: boolean) => void] {
  const [pinned, setPinnedState] = useState(true);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- mount-time localStorage read, kept out of the initializer so SSR/first paint match
      if (localStorage.getItem(PIN_STORAGE_KEY) === "false") setPinnedState(false);
    } catch {
      // localStorage unavailable: stay pinned.
    }
  }, []);
  const setPinned = (v: boolean) => {
    setPinnedState(v);
    try {
      localStorage.setItem(PIN_STORAGE_KEY, String(v));
    } catch {
      // Not persisted; the toggle still works for this visit.
    }
  };
  return [pinned, setPinned];
}

function Block({ title, step, rows, cur = true }: { title: string; step: string | null; rows: IndustrySipRow[]; cur?: boolean }) {
  return (
    <>
      <tr className="is-blk">
        <th scope="col">{title}</th>
        <td>Val (₹ Cr)</td>
        <td>{step ?? ""}</td>
        <td>YoY %</td>
      </tr>
      {rows.map((r, i) => (
        <tr key={r.key} className={cur && i === 0 ? "ss-cur" : r.muted ? "is-muted" : undefined}>
          <th scope="row">{r.label}</th>
          <td className={i === 0 && cur ? "ss-strong" : undefined}>{formatLedgerInr(r.value)}</td>
          <td className="ss-chg">{r.step !== undefined ? <Pct change={r.step} /> : null}</td>
          <td className="ss-chg">{r.yoy !== undefined ? <Pct change={r.yoy} /> : null}</td>
        </tr>
      ))}
    </>
  );
}

function LedgerPanel({ points }: { points: readonly MonthlyFlowPoint[] }) {
  const [months, setMonths] = useState<number | null>(12);
  const ledger = useMemo(() => buildIndustrySipLedger(points, months ?? points.length), [points, months]);
  if (!ledger) return null;
  return (
    <section className="pl-panel" aria-label="Industry SIP ledger">
      <div className="pl-band">
        Industry SIP contributions · ledger <span className="pl-band-unit">₹ Cr · sums of monthly SIP · AMFI</span>
      </div>
      <div className="is-ctrl">
        <span>Months</span>
        <Segment label="Months shown" options={MONTH_COUNTS} value={months} onChange={setMonths} />
      </div>
      <div className="ss-scroll">
        <table className="ss-t is-t">
          <tbody>
            <Block title="Financial Year" step={null} rows={ledger.financialYear} />
            <Block title="Quarter" step="QoQ %" rows={ledger.quarter} />
            <Block title="Month" step="MoM %" rows={ledger.month} />
          </tbody>
        </table>
      </div>
    </section>
  );
}

const VIEW_DEFAULTS_KEY = "/api/industry-sip-view-defaults";

async function viewDefaultsFetcher(url: string): Promise<{ settings: IndustrySipViewSettings }> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Request failed with status ${res.status}`);
  return res.json();
}

export function IndustrySipView({
  points,
  followRange,
  allWindow,
  amc = null,
  industry = null,
}: {
  points: readonly MonthlyFlowPoint[] | undefined;
  /** Ratio / Regression's period, which the trend chart follows. */
  followRange: RangeOption;
  /** The daily AUM history (2 Jan 2023 → today): the trend chart's All. */
  allWindow: FitHistoryWindow | null;
  /** The selected AMC, whose lines the Compare toggles stack under the chart. */
  amc?: SipCompareAmc | null;
  /** The industry's AMFI-anchored daily AUM (the AUM Summary's Industry tab). */
  industry?: SipIndustryAum | null;
}) {
  // The owner's saved controls; the trend waits for them so it opens on them
  // (a failed read opens on the view's own defaults).
  const { data: saved, error: savedError, mutate: mutateSaved } = useSWR<{ settings: IndustrySipViewSettings }>(
    VIEW_DEFAULTS_KEY,
    viewDefaultsFetcher,
    { revalidateOnFocus: false }
  );
  if (!points || (!saved && !savedError)) return <p className="aa-note">Loading AMFI&apos;s industry SIP…</p>;
  if (points.length === 0) return <p className="aa-note">No industry SIP data yet.</p>;
  const initial = saved?.settings ?? DEFAULT_INDUSTRY_SIP_VIEW_SETTINGS;
  const latest = monthKey([...points].sort((a, b) => (a.monthEndDate < b.monthEndDate ? -1 : 1)).at(-1)!.monthEndDate);
  return (
    <div className="is-view">
      <TrendPanel
        points={points}
        latest={latest}
        followRange={followRange}
        allWindow={allWindow}
        amc={amc}
        industry={industry}
        initial={initial}
        onSaved={(settings) => void mutateSaved({ settings }, { revalidate: false })}
      />
      <LedgerPanel points={points} />
      <p className="aa-note">
        Monthly SIP contributions across all mutual funds, as published by AMFI.
        Quarters and years are sums of their months; YoY bands are the mean and ±1 / ±2 SD of the YoY % over the range shown. Compare stacks
        the selected AMC&apos;s own lines underneath, each in its own units with its Mean ±1 / ±2 SD over the same range: the Ratio as the
        Ratio tab draws it (their toolbar&apos;s Moving avg and AUM-only avg), and the PE chart&apos;s TTM PE. Corr and R² use month
        averages against SIP YoY. SIP lead / lag moves the SIP line up to 6 months later (+, SIP leads) or earlier (−), and Corr and R² pair
        each month&apos;s AMC value with the SIP drawn above it. The Chart dropdown switches the trend to the AMC&apos;s daily equity AUM
        averaged over the last N trading days (the Avg days box, counted in sessions like the Ratio and Regression moving averages) against
        the N sessions ending on the same date a year earlier; the AMC lines are then put on the same N-session average, day by day, and
        Corr and R² compare them with AUM YoY over those days. It starts about a year and N sessions after the daily AUM history does.
        Industry AUM YoY growth draws the industry&apos;s daily AUM the same way, as on the AUM Summary&apos;s Industry tab: AMFI&apos;s
        month-end AUM with the days between moved by the NIFTY 500 (debt at the set yearly growth rate); its toggle picks equity
        schemes or the industry total, and Compare still shows the selected AMC&apos;s lines against it.
        Industry net flows growth draws AMFI&apos;s monthly net inflow into equity-oriented schemes the same way as SIP. On both monthly
        charts, Avg months averages the last N months and compares them with the same N months a year earlier (SIP opens on 1, net flows on
        3); the PE and Ratio month averages are put on the same N months. A month whose year-earlier average isn&apos;t positive has no YoY.
        Bulk flows are equity net flows minus SIP contributions (AMFI&apos;s SIP total, which also holds some non-equity SIPs), drawn like net flows on a 3-month average by default. They are negative in many
        months, and those months&apos; year-later YoY is left blank.
      </p>
    </div>
  );
}
