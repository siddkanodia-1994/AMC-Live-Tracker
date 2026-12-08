"use client";

import { useOwnerSession } from "@/hooks/use-owner-session";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCr, formatPct, formatPriceInr, formatShortDate } from "@/lib/utils/format";
import { useAmcStockCorrelations } from "@/hooks/use-amc-stock-correlations";
import { useLiveCorrelationEntries } from "@/hooks/use-amc-live-prices";
import type { LiveAumSnapshot } from "@/lib/aum/types";
import {
  trimToLastContinuousRun,
  computeMovingAverage,
  computeCorrelationStats,
  computeLevelCorrelationStats,
  priceToAumRatioStats,
  ratioAtBasis,
  alignSeriesByDate,
  lagSeriesForward,
  RATIO_BASIS_OPTIONS,
  type RatioBasis,
} from "@/lib/aum/series-math";
import { RANGE_OPTIONS, computeRangeCutoffDate, filterByCutoff, isFromRange, rangeLabel as rangeLabelOf, yearsBetween, type RangeOption } from "@/lib/aum/date-range";
import { fitHistoryWindow, fromRangeLabel, type FitHistoryWindow } from "@/lib/amc-stock/fit-section-inputs";
import { RangeFromButton } from "./range-from-button";
import type { AmcStockCorrelationEntry } from "@/lib/amc-stock/correlation-summary";
import { EXTRA_LAG_OPTIONS, MA_WINDOW_OPTIONS, computeRegressionResult, type ExtraLagDays } from "@/lib/amc-stock/regression-engine";
import {
  computeAumWhatIf,
  DEFAULT_WHAT_IF_AUM_DAYS,
  parseAumInput,
  WHAT_IF_AUM_DAYS_OPTIONS,
  whatIfStartingAum,
  type RegressionLine,
} from "@/lib/amc-stock/aum-what-if";
import { FairValueExplainer } from "./fair-value-explainer";
import { RegressionDeepDive } from "./regression-deep-dive";
import { ACCORD_CODES } from "@/lib/valuation/parse-valuation-workbook";
import { ValuationBandCharts } from "./valuation-band-charts";
import { AumTrendChart } from "./aum-trend-chart";

// The AMC used as the worked example below the table -- HDFC specifically
// requested, not user-selectable (yet).
const EXPLAINER_AMC_SLUG = "hdfc-mutual-fund";

const COMPANY_BY_SLUG = new Map(Object.values(ACCORD_CODES).map((v) => [v.slug, v.company]));

const formatAumInput = (v: number) => v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const formatLakhRange = (min: number, max: number) => `${(min / 1e5).toFixed(2)}–${(max / 1e5).toFixed(2)} L cr`;

// The "AUM what-if" group's three cells: an editable AUM (default = the
// starting AUM picked in the column header's dropdown -- live or an N-day
// average), the regression line's price at that AUM, and its upside vs the
// current share price. Enter/blur commits, Esc
// cancels, unparseable input just reverts; ↺ clears the override.
function AumWhatIfCells({
  line,
  currentPrice,
  inputAumCr,
  defaultAumCr,
  defaultLabel,
  hideRangeNoteOnDefault,
  onChange,
}: {
  line: RegressionLine | null;
  currentPrice: number | null;
  inputAumCr: number | null;
  defaultAumCr: number | null;
  defaultLabel: string;
  // Live and 5D starting AUMs routinely sit a hair above the fitted range
  // (the line is fitted on a smoother 45D average, so a near-current AUM
  // at a record high tops every 45D average) -- the user chose to hide the
  // note for those untyped rows. Typed AUMs always show it.
  hideRangeNoteOnDefault: boolean;
  onChange: (aumCr: number | null) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const selectOnMouseUp = useRef(false);
  // Set by Esc so the blur that follows discards the draft even if it
  // fires before React has re-rendered with draft cleared.
  const cancelled = useRef(false);
  const aumCr = inputAumCr ?? defaultAumCr;
  if (!line || aumCr === null) {
    return (
      <>
        <TableCell className="border-l-2 border-foreground/30 text-right">—</TableCell>
        <TableCell className="text-right">—</TableCell>
        <TableCell className="text-right">—</TableCell>
      </>
    );
  }
  const { targetPrice, upsidePct, outOfRange } = computeAumWhatIf(line, aumCr, currentPrice);
  const commit = () => {
    if (cancelled.current) {
      cancelled.current = false;
      setDraft(null);
      return;
    }
    if (draft === null) return;
    const parsed = parseAumInput(draft);
    setDraft(null);
    // Focusing and leaving the box without changing the number must not
    // turn a following-the-average row into a frozen "your input".
    if (parsed !== null && Math.abs(parsed - aumCr) >= 0.005) onChange(parsed);
  };
  return (
    <>
      <TableCell className="border-l-2 border-foreground/30 text-right tabular-nums">
        <div className="flex items-center justify-end gap-1">
          {inputAumCr !== null && (
            <button
              type="button"
              onClick={() => onChange(null)}
              title={`Back to the ${defaultLabel}`}
              className="text-sm text-muted-foreground hover:text-foreground"
            >
              ↺
            </button>
          )}
          <input
            type="text"
            inputMode="decimal"
            aria-label="Input equity AAUM in crore"
            value={draft ?? formatAumInput(aumCr)}
            onFocus={(e) => {
              setDraft(String(Math.round(aumCr * 100) / 100));
              selectOnMouseUp.current = true;
              const input = e.target;
              requestAnimationFrame(() => input.select());
            }}
            // The click that focused the box would otherwise drop a caret
            // into the middle of the old number on mouse-up; keep the
            // whole value selected so typing replaces it.
            onMouseUp={(e) => {
              if (selectOnMouseUp.current) {
                e.preventDefault();
                selectOnMouseUp.current = false;
              }
            }}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") {
                cancelled.current = true;
                setDraft(null);
                requestAnimationFrame(() => (e.target as HTMLInputElement).blur());
              }
            }}
            className={`w-28 rounded-md border bg-card px-1.5 py-0.5 text-right text-sm tabular-nums ${
              inputAumCr !== null ? "border-foreground/60 font-semibold" : ""
            }`}
          />
        </div>
        <div className="text-[10px] font-normal text-muted-foreground">
          {inputAumCr !== null ? `your input · ${defaultLabel} ${defaultAumCr !== null ? defaultAumCr.toLocaleString("en-IN", { maximumFractionDigits: 0 }) : "—"}` : `default: ${defaultLabel}`}
        </div>
      </TableCell>
      <TableCell className="text-right tabular-nums">
        <div className="leading-tight">
          <div>{formatPriceInr(targetPrice)}</div>
          {outOfRange && !(hideRangeNoteOnDefault && inputAumCr === null) && (
            <div className="text-[10px] font-normal text-amber-600 dark:text-amber-400">
              outside fitted AUM range ({formatLakhRange(line.driverMin, line.driverMax)})
            </div>
          )}
        </div>
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {upsidePct !== null ? (
          <span className={upsidePct >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}>
            {formatPct(upsidePct, { alwaysSign: true })}
          </span>
        ) : (
          "—"
        )}
      </TableCell>
    </>
  );
}

// Generic Range/Extra-Lag button-group rendering -- used for both the
// table's own control row AND the regression deep-dive section's local
// copy of the same controls (same underlying state either way, per the
// user's own confirmation: changing either place updates both).
// The Range buttons plus the "From date" button (one date for every AMC;
// those listed after it start at listing).
function RangeGroup({ value, onChange, fromLabel, maxDate }: { value: RangeOption; onChange: (v: RangeOption) => void; fromLabel: string; maxDate?: string }) {
  const pill = (active: boolean) =>
    active ? "rounded-md bg-foreground px-2 py-1 text-xs text-background" : "rounded-md border px-2 py-1 text-xs text-muted-foreground hover:text-foreground";
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Range">
      <span className="text-xs text-muted-foreground">Range</span>
      {RANGE_OPTIONS.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)} className={pill(o.value === value)}>
          {o.label}
        </button>
      ))}
      <RangeFromButton value={value} onChange={onChange} label={fromLabel} max={maxDate} buttonClassName={pill} />
      {isFromRange(value) && <span className="text-xs text-muted-foreground">AMCs listed after it start at listing</span>}
    </div>
  );
}

function ButtonGroup<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex items-center gap-1.5" role="group" aria-label={label}>
      <span className="text-xs text-muted-foreground">{label}</span>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          onClick={() => onChange(o.value)}
          className={
            o.value === value
              ? "rounded-md bg-foreground px-2 py-1 text-xs text-background"
              : "rounded-md border px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
          }
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// "Moving avg (days)" -- 10D/20D/45D quick-select presets (matching the
// Regression tab's own MA Window presets) plus the existing free-text
// input, so any custom value still works. Kept separate from the generic
// ButtonGroup above since "which preset is active" compares against the
// raw text input directly, not a plain controlled value. Also shared
// between the table's control row and the deep-dive section's local copy.
function MovingAvgDaysControl({ value, onChange, idPrefix }: { value: string; onChange: (v: string) => void; idPrefix: string }) {
  const inputId = `${idPrefix}-ma-days`;
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={inputId} className="text-xs text-muted-foreground">
        Moving avg (days)
      </label>
      <div className="flex items-center gap-1" role="group" aria-label="Moving avg (days) presets">
        {MA_WINDOW_OPTIONS.map((o) => (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(String(o.value))}
            className={
              value === String(o.value)
                ? "rounded-md bg-foreground px-2 py-1 text-xs text-background"
                : "rounded-md border px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
            }
          >
            {o.label}
          </button>
        ))}
      </div>
      <input
        id={inputId}
        type="number"
        min={0}
        max={250}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="0"
        className={maInputClass}
        title="Click a preset above, or type any custom number of days"
      />
    </div>
  );
}

interface ComputedRow {
  slug: string;
  overviewName: string;
  // The strict raw, unsmoothed, single most-recent-day value -- NEVER
  // passed through the moving average, and unaffected by either control
  // (period selector or Moving avg (days)). What a user could actually see
  // quoted "right now".
  latestAumCr: number | null;
  latestPriceInr: number | null;
  // The N-day trailing moving average ending TODAY (Moving avg (days) is
  // the only thing that drives these) -- computed over the AMC's full
  // history, independent of the period selector entirely. Identical to
  // latestAumCr/latestPriceInr whenever Moving avg (days) is 0/blank (a
  // 0-day average is just today's raw value); only visibly diverges once a
  // moving-average window is actually entered. Feeds Fair value price and
  // Z-score's "today's own ratio" (see computeRow) -- this is "the revised
  // ratio" the user asked for.
  avgAumCr: number | null;
  avgPriceInr: number | null;
  corr: number | null;
  r2: number | null;
  fairValuePriceInr: number | null;
  ratioCv: number | null;
  upsidePct: number | null;
  // How many standard deviations today's own (price ÷ AUM) ratio sits from
  // its historical mean -- independent of the selected ratio basis, so it
  // still reads "how rich/cheap is this AMC right now" even when the basis
  // dropdown is set to +2 SD. Same sign convention as Upside %: positive =
  // today's ratio is above its own mean (price rich relative to AUM, so
  // fair value at the mean basis sits below the current price) = red;
  // negative = cheap = green.
  zScore: number | null;
  // The LATER (more conservative) of this row's own AUM/price truncation --
  // this row's own numbers are only valid from this date onward. Kept
  // per-row (not just aggregated across all 8) so an outlier AMC -- e.g.
  // one whose stock listed months after the others -- doesn't get silently
  // averaged away into a shared caption that's wrong for every other row.
  truncatedFromDate: string | null;
  // Regression-based fair value (Price = slope × AumMA[window][t-lag] +
  // intercept) and its own upside % -- a second, independent fair-value
  // method alongside the ratio-based one above, shown side by side rather
  // than replacing it. null whenever this AMC doesn't have enough aligned
  // history for a fit at the current settings (same as every other
  // nullable cell here -- no special-casing for thin AMCs).
  modelFairValuePriceInr: number | null;
  modelUpsidePct: number | null;
  // The same fitted line, kept so the "AUM what-if" columns can price any
  // AUM without re-running the regression.
  regressionLine: RegressionLine | null;
  // The what-if rows' starting AUM for each of the header dropdown's
  // windows (0 = today's live AUM, else an N-day average ending today) --
  // from the raw daily AUM, independent of Moving avg and Extra Lag.
  whatIfStartByDays: Record<number, number | null>;
}

// Mirrors aum-trend-chart.tsx's own per-AMC computation exactly (same
// shared series-math helpers) so a row here always matches what that AMC's
// own AUM Trend chart shows for the same moving-average setting. Fair
// value price is the one number NOT shared with the chart: it comes from
// each aligned day's own (price ÷ AUM) ratio, not a level-vs-level
// regression (see priceToAumRatioStats' comment on why -- fitting two
// non-stationary trending series against each other is a spurious-
// regression risk; Corr/R² deliberately use returns for the same reason).
// A moving average longer than an AMC's own history leaves every value
// undefined -- that row's cells fall through to "—" the same way any
// other missing figure already does in this table.
function computeRow(
  entry: AmcStockCorrelationEntry,
  maDays: number,
  ratioBasis: RatioBasis,
  range: RangeOption,
  aumOnlyAveraging: boolean,
  levelsCorrelation: boolean,
  extraLagDays: ExtraLagDays
): ComputedRow {
  const data = trimToLastContinuousRun(entry.aumHistory);
  // Moving average computed over the FULL history first, then the period
  // filter applied to the resulting dated series -- so a day near the
  // start of a narrow period still gets a real N-day trailing average
  // using data from just before the period boundary, instead of an
  // artificial warm-up gap right where the selected period begins. Exactly
  // mirrors aum-trend-chart.tsx's own pipeline, so the two stay identical
  // when linked.
  const aumDisplay = computeMovingAverage(
    data.map((d) => d.liveAumCr),
    maDays
  );
  // When aumOnlyAveraging is on, share price is never smoothed -- every
  // downstream consumer (corrStats/ratioStats/avgPriceInr, which feed Fair
  // value and Z-score) is agnostic to how this array was produced, so this
  // is the ONLY line that needs to branch for the whole toggle.
  const priceDisplay = aumOnlyAveraging
    ? entry.stockPriceSeries.map((p) => p.priceInr)
    : computeMovingAverage(
        entry.stockPriceSeries.map((p) => p.priceInr),
        maDays
      );

  // Keep the moving average's possible undefined gaps through the range
  // filter (unlike toDatedValues, which would drop them immediately) so
  // truncation below can tell "gap falls before the period" (invisible)
  // apart from "gap extends into the period" (needs a caption).
  const aumWithGapsFullRaw = data.map((d, i) => ({ date: d.date, value: aumDisplay[i] }));
  // "Extra Lag" shifts the AUM side forward by exactly this many trading
  // days -- a TRUE no-op at extraLagDays === 0 (lagSeriesForward's own
  // guarantee), which is what keeps every ratio-based column below
  // byte-for-byte identical to its pre-Extra-Lag behavior at the default
  // "None" setting. Applied BEFORE the range cutoff (mirrors
  // regression-engine.ts's own convention) so the shift pulls in real
  // pre-range history instead of leaving an artificial gap at the range
  // boundary; lagSeriesForward also preserves the series' own latest date
  // unchanged, so the cutoff computed from it below is unaffected by lag.
  const aumWithGapsFull = lagSeriesForward(aumWithGapsFullRaw, extraLagDays);
  const priceWithGapsFull = entry.stockPriceSeries.map((p, i) => ({ date: p.date, value: priceDisplay[i] }));
  // ONE cutoff, anchored to the AUM series' own latest date (the same
  // reference aum-trend-chart.tsx implicitly uses, since its merged
  // ChartPoint rows are keyed by the AUM series' dates) -- applied to BOTH
  // series, rather than letting each independently derive its own cutoff
  // from its own tail. AUM and price histories don't always share the
  // exact same latest date (e.g. one can be a day fresher than the
  // other), which would otherwise silently give the two series a
  // slightly different window for "the same" selected period.
  const cutoffDate = computeRangeCutoffDate(aumWithGapsFull, range);
  const aumWithGaps = filterByCutoff(aumWithGapsFull, cutoffDate);
  const priceWithGaps = filterByCutoff(priceWithGapsFull, cutoffDate);
  // Corr/R² and the historical ratio distribution (meanRatio/stdDev below,
  // which Fair value's "selected ratio" and Z-score are measured against)
  // are scoped to the selected period. avgAumCr/avgPriceInr and
  // latestAumCr/latestPriceInr are NOT period-scoped -- see the ComputedRow
  // comments on each.
  const aumDated = aumWithGaps.filter((d): d is { date: string; value: number } => d.value !== undefined);
  const priceDated = priceWithGaps.filter((d): d is { date: string; value: number } => d.value !== undefined);

  // "Levels (no % chg)" swaps in the raw-level correlation instead of the
  // default day-over-day % change one -- same aumDated/priceDated inputs
  // either way (already reflecting the period filter and AUM-only avg).
  const corrStats = levelsCorrelation
    ? computeLevelCorrelationStats(aumDated, priceDated)
    : computeCorrelationStats(aumDated, priceDated);
  const { xs, ys } = alignSeriesByDate(aumDated, priceDated);
  const ratioStats = priceToAumRatioStats(xs, ys);

  // Raw, unsmoothed, single most-recent-day value -- never the moving
  // average. `data` is already trimToLastContinuousRun'd; the price series
  // is used as-is, matching the existing convention of never trimming it.
  const latestAumCr = data.length > 0 ? data[data.length - 1].liveAumCr : null;
  const latestPriceInr =
    entry.stockPriceSeries.length > 0 ? entry.stockPriceSeries[entry.stockPriceSeries.length - 1].priceInr : null;
  // The N-day moving average ending today -- period-independent (see
  // ComputedRow comment). Equals latestAumCr/latestPriceInr exactly when
  // maDays <= 1 AND extraLagDays === 0. Read off the LAGGED (not the raw
  // aumDisplay) series so a non-zero Extra Lag shifts this the same way
  // it shifts the regression model's own "most recently known AUM" --
  // lagSeriesForward preserves the series' own latest date, so this is
  // still "today's row", just paired with AUM from extraLagDays sessions
  // ago when Extra Lag is set.
  const avgAumCr = aumWithGapsFull.length > 0 ? aumWithGapsFull[aumWithGapsFull.length - 1].value ?? null : null;
  const avgPriceInr = priceDisplay.length > 0 ? priceDisplay[priceDisplay.length - 1] ?? null : null;
  const selectedRatio = ratioStats ? ratioAtBasis(ratioStats, ratioBasis) : null;
  // Fair value uses the AVERAGED AUM (the "revised ratio") -- confirmed:
  // reduces noise from a single volatile day's AUM.
  const fairValuePriceInr = selectedRatio !== null && avgAumCr !== null ? selectedRatio * avgAumCr : null;
  // Upside % always compares against the RAW current price -- confirmed:
  // answers "upside from the price you could actually transact at today",
  // never a smoothed historical average.
  const upsidePct =
    fairValuePriceInr !== null && latestPriceInr !== null && latestPriceInr !== 0
      ? (fairValuePriceInr - latestPriceInr) / latestPriceInr
      : null;
  // Z-score's "today's own ratio" uses avg/avg (confirmed) -- consistent
  // with Fair value price using the averaged AUM, so both sides of the
  // ratio get the same smoothing treatment.
  const currentRatio = avgAumCr !== null && avgAumCr !== 0 && avgPriceInr !== null ? avgPriceInr / avgAumCr : null;
  const zScore =
    currentRatio !== null && ratioStats && ratioStats.stdDev !== 0
      ? (currentRatio - ratioStats.meanRatio) / ratioStats.stdDev
      : null;

  // Whenever the moving average's warm-up gap extends INTO the selected
  // period's own window, note where the row's stats actually start --
  // mirrors aum-trend-chart.tsx's own truncation-caption logic exactly, now
  // over the period-filtered series rather than the full history. A gap
  // that falls entirely before the period's own start (already warmed up
  // by the time the window begins) correctly produces no caption.
  const aumFirstIdx = maDays > 1 ? aumWithGaps.findIndex((d) => d.value !== undefined) : 0;
  // Price is never smoothed (and so never has a warm-up gap) once
  // aumOnlyAveraging is on, regardless of maDays.
  const priceFirstIdx = maDays > 1 && !aumOnlyAveraging ? priceWithGaps.findIndex((d) => d.value !== undefined) : 0;
  const aumTruncatedFromDate = aumFirstIdx > 0 ? aumWithGaps[aumFirstIdx].date : null;
  const priceTruncatedFromDate = priceFirstIdx > 0 ? priceWithGaps[priceFirstIdx].date : null;

  // Regression-based Model Fair Value / Model Upside % -- a second,
  // independent fair-value method shown alongside the ratio-based one
  // above. It applies extraLagDays exactly like the ratio columns do
  // (0 = same-day; see regression-engine.ts).
  const regressionResult = computeRegressionResult(entry.aumHistory, entry.stockPriceSeries, { maWindow: maDays, extraLagDays, range });
  const modelFairValuePriceInr = regressionResult?.fairValueAtLatest ?? null;
  const modelUpsidePct =
    regressionResult && regressionResult.latestPrice !== 0
      ? (regressionResult.fairValueAtLatest - regressionResult.latestPrice) / regressionResult.latestPrice
      : null;

  return {
    slug: entry.slug,
    overviewName: entry.overviewName,
    latestAumCr,
    latestPriceInr,
    avgAumCr,
    avgPriceInr,
    corr: corrStats?.r ?? null,
    r2: corrStats?.r2 ?? null,
    fairValuePriceInr,
    ratioCv: ratioStats?.cv ?? null,
    upsidePct,
    zScore,
    truncatedFromDate:
      aumTruncatedFromDate && priceTruncatedFromDate
        ? aumTruncatedFromDate > priceTruncatedFromDate
          ? aumTruncatedFromDate
          : priceTruncatedFromDate
        : aumTruncatedFromDate ?? priceTruncatedFromDate,
    modelFairValuePriceInr,
    modelUpsidePct,
    regressionLine: regressionResult
      ? {
          slope: regressionResult.slope,
          intercept: regressionResult.intercept,
          driverMin: regressionResult.driverMin,
          driverMax: regressionResult.driverMax,
        }
      : null,
    whatIfStartByDays: Object.fromEntries(
      WHAT_IF_AUM_DAYS_OPTIONS.map((o) => [o.value, whatIfStartingAum(data.map((d) => d.liveAumCr), o.value)])
    ),
  };
}

// One raw SheetJS cell -- either a plain value or a LIVE FORMULA with a
// JS-computed cache alongside it. A formula cell with no cached value
// renders as an error (t="e") until Excel recalculates, so every formula
// cell here also carries the equivalent plain-JS value as its cache --
// same technique already proven in crosscheck/generate-crosscheck-excel.ts.
type ExportCellValue = { f: string; value: number | string | null } | number | string | null;

function setExportCell(ws: Record<string, unknown>, addr: string, cell: ExportCellValue): void {
  if (cell === null) return;
  if (typeof cell === "object") {
    if (cell.value === null) return;
    const isStr = typeof cell.value === "string";
    ws[addr] = { t: isStr ? "str" : "n", f: cell.f, v: cell.value };
  } else if (typeof cell === "number") {
    ws[addr] = { t: "n", v: cell };
  } else {
    ws[addr] = { t: "s", v: cell };
  }
}

function ratioBasisColumnLetter(ratioBasis: RatioBasis): string {
  switch (ratioBasis) {
    case "mean":
      return "H";
    case "+1sd":
      return "I";
    case "+2sd":
      return "J";
    case "-1sd":
      return "K";
    case "-2sd":
      return "L";
  }
}

// Builds one AMC's full worksheet -- mirrors computeRow's own alignment
// pipeline (trim, smooth AUM, smooth-or-raw price per aumOnlyAveraging,
// period cutoff) exactly, but as LIVE EXCEL FORMULAS with a JS-computed
// cache per cell, not precomputed values -- per the user's own hand-built
// HDFC template (Sept 2026 audit). Deliberately its own pass rather than
// sharing computeRow's internals, same reasoning as
// fair-value-explainer.tsx's own independent alignment: it needs per-day
// granularity computeRow's return type doesn't have.
//
// Column layout (row 1 = headers, row 2.. = data; G/O/R are blank
// spacers, matching the template):
//   A-F: Date, Live AUM, Share Price, Avg AUM, Price used for ratio, Ratio
//   H-N: Mean/SD+1/SD+2/SD-1/SD-2/SD/Z Score -- repeated every row (Z-score
//     is a genuine per-day time series; Mean/SD/bands ride along on the
//     same rows, matching the template exactly)
//   P-Q: AUM Return/Price Return -- helper columns feeding Corr's formula
//   S-V: Corr/R²/Fair value price/Upside % -- single value, row 2 only
//     (whole-period "current" stats, not a per-day series)
//
// SD uses STDEVP (population), matching the app's own displayed Z-score/
// Fair value/CV exactly -- NOT STDEV (sample), which the hand-built
// template used and which reads slightly differently. Every derived
// formula degrades to a blank cell (not an Excel error) when an AMC's own
// history is too short for the current period/Moving avg to produce a
// value at all.
//
// One accepted simplification: Avg AUM's formula window is always exactly
// `maDays` real AUM rows (AUM has no internal date gaps against itself),
// but Price used for ratio/AUM Return/Price Return/Corr's formulas walk
// `maDays`/1 SHEET rows on AUM's own date spine -- usually, but (per the
// earlier weekend-anomaly audits) not provably always, the same real
// price trading days computeMovingAverage/computeCorrelationStats would
// use on price's own independent index. The CACHED value in every cell is
// still the exact correct number from the app's own functions regardless;
// only a manual Excel recalculation after editing an input could show a
// tiny divergence, and only in a date range where AUM/price genuinely
// disagree about a trading day.
function buildAmcWorksheet(
  entry: AmcStockCorrelationEntry,
  maDays: number,
  range: RangeOption,
  aumOnlyAveraging: boolean,
  levelsCorrelation: boolean,
  ratioBasis: RatioBasis
): Record<string, unknown> {
  const ws: Record<string, unknown> = {};
  const headers: Record<string, string> = {
    A: "Date",
    B: "Live AUM (cr)",
    C: "Share Price (INR)",
    D: "Avg AUM (cr)",
    E: "Price used for ratio (INR)",
    F: "Ratio (Price / AUM)",
    H: "Mean",
    I: "SD+1",
    J: "SD+2",
    K: "SD-1",
    L: "SD-2",
    M: "SD",
    N: "Z Score",
    P: "AUM Return",
    Q: "Price Return",
    S: "Corr",
    T: "R²",
    U: "Fair value price",
    V: "Upside %",
  };
  for (const [col, label] of Object.entries(headers)) setExportCell(ws, `${col}1`, label);

  const data = trimToLastContinuousRun(entry.aumHistory);
  const aumDisplay = computeMovingAverage(
    data.map((d) => d.liveAumCr),
    maDays
  );
  const priceDisplay = aumOnlyAveraging
    ? entry.stockPriceSeries.map((p) => p.priceInr)
    : computeMovingAverage(
        entry.stockPriceSeries.map((p) => p.priceInr),
        maDays
      );
  const priceRawByDate = new Map(entry.stockPriceSeries.map((p) => [p.date, p.priceInr]));
  const priceDisplayByDate = new Map(entry.stockPriceSeries.map((p, i) => [p.date, priceDisplay[i] ?? null]));

  // AUM's own date list is the spine (matches aum-trend-chart.tsx's
  // buildChartData convention) -- price/ratio columns are looked up per
  // AUM date, blank when that date has no price. Cutoff anchored to AUM's
  // own latest date, same as computeRow.
  const aumWithGapsFull = data.map((d, i) => ({ date: d.date, liveAumCr: d.liveAumCr, avgAumCr: aumDisplay[i] ?? null }));
  const cutoffDate = computeRangeCutoffDate(aumWithGapsFull, range);
  const rangedAum = filterByCutoff(aumWithGapsFull, cutoffDate);
  const lastRow = rangedAum.length + 1;

  const alignedAum: number[] = [];
  const alignedPrice: number[] = [];
  let prevAvgAum: number | null = null;
  let prevPriceForRatio: number | null = null;

  rangedAum.forEach((point, idx) => {
    const r = idx + 2;
    const priceForRatio = priceDisplayByDate.get(point.date) ?? null;
    const rawPrice = priceRawByDate.get(point.date) ?? null;
    const ratio =
      point.avgAumCr !== null && point.avgAumCr !== 0 && priceForRatio !== null ? priceForRatio / point.avgAumCr : null;

    setExportCell(ws, `A${r}`, point.date);
    setExportCell(ws, `B${r}`, point.liveAumCr);
    setExportCell(ws, `C${r}`, rawPrice);

    // A live AVERAGE formula is only valid when this row's own maDays-window
    // fits entirely within the visible sheet (idx >= maDays - 1, i.e. row
    // >= maDays + 1) -- otherwise its window reaches into pre-period history
    // that isn't in this sheet at all (e.g. a 3Y period + 45D moving avg,
    // since the warmup finishes using data from well before the 3Y cutoff),
    // and r - maDays + 1 would be zero or negative -- a malformed Excel
    // reference that corrupts the file (confirmed: row 2 under 3Y+45D
    // produced "AVERAGE(B-42:B2)"). Falls back to a plain cached value in
    // that case, which is correct either way -- the true window genuinely
    // isn't expressible as an in-sheet formula.
    const windowFitsInSheet = idx >= maDays - 1;
    if (point.avgAumCr !== null) {
      if (windowFitsInSheet) {
        setExportCell(ws, `D${r}`, { f: `AVERAGE(B${r - maDays + 1}:B${r})`, value: point.avgAumCr });
      } else {
        setExportCell(ws, `D${r}`, point.avgAumCr);
      }
    }
    if (priceForRatio !== null) {
      if (aumOnlyAveraging) {
        setExportCell(ws, `E${r}`, { f: `C${r}`, value: priceForRatio });
      } else if (windowFitsInSheet) {
        setExportCell(ws, `E${r}`, { f: `AVERAGE(C${r - maDays + 1}:C${r})`, value: priceForRatio });
      } else {
        setExportCell(ws, `E${r}`, priceForRatio);
      }
    }
    if (ratio !== null) {
      setExportCell(ws, `F${r}`, { f: `E${r}/D${r}`, value: ratio });
      alignedAum.push(point.avgAumCr as number);
      alignedPrice.push(priceForRatio as number);
    }

    if (prevAvgAum !== null && point.avgAumCr !== null && prevAvgAum !== 0) {
      setExportCell(ws, `P${r}`, {
        f: `IF(OR(D${r}="",D${r - 1}=""),"",(D${r}-D${r - 1})/D${r - 1})`,
        value: (point.avgAumCr - prevAvgAum) / prevAvgAum,
      });
    }
    if (prevPriceForRatio !== null && priceForRatio !== null && prevPriceForRatio !== 0) {
      setExportCell(ws, `Q${r}`, {
        f: `IF(OR(E${r}="",E${r - 1}=""),"",(E${r}-E${r - 1})/E${r - 1})`,
        value: (priceForRatio - prevPriceForRatio) / prevPriceForRatio,
      });
    }
    prevAvgAum = point.avgAumCr;
    prevPriceForRatio = priceForRatio;
  });

  const ratioStats = priceToAumRatioStats(alignedAum, alignedPrice);

  rangedAum.forEach((point, idx) => {
    const r = idx + 2;
    setExportCell(ws, `H${r}`, { f: `IFERROR(AVERAGE(F:F),"")`, value: ratioStats?.meanRatio ?? "" });
    setExportCell(ws, `M${r}`, { f: `IFERROR(STDEVP(F:F),"")`, value: ratioStats?.stdDev ?? "" });
    setExportCell(ws, `I${r}`, {
      f: `IF(OR(H${r}="",M${r}=""),"",H${r}+M${r})`,
      value: ratioStats ? ratioStats.meanRatio + ratioStats.stdDev : "",
    });
    setExportCell(ws, `J${r}`, {
      f: `IF(OR(I${r}="",M${r}=""),"",I${r}+M${r})`,
      value: ratioStats ? ratioStats.meanRatio + 2 * ratioStats.stdDev : "",
    });
    setExportCell(ws, `K${r}`, {
      f: `IF(OR(H${r}="",M${r}=""),"",H${r}-M${r})`,
      value: ratioStats ? ratioStats.meanRatio - ratioStats.stdDev : "",
    });
    setExportCell(ws, `L${r}`, {
      f: `IF(OR(K${r}="",M${r}=""),"",K${r}-M${r})`,
      value: ratioStats ? ratioStats.meanRatio - 2 * ratioStats.stdDev : "",
    });

    const priceForRatio = priceDisplayByDate.get(point.date) ?? null;
    const ratio =
      point.avgAumCr !== null && point.avgAumCr !== 0 && priceForRatio !== null ? priceForRatio / point.avgAumCr : null;
    const zScoreValue =
      ratio !== null && ratioStats && ratioStats.stdDev !== 0 ? (ratio - ratioStats.meanRatio) / ratioStats.stdDev : null;
    setExportCell(ws, `N${r}`, {
      f: `IF(OR(F${r}="",H${r}="",M${r}=""),"",(F${r}-H${r})/M${r})`,
      value: zScoreValue ?? "",
    });
  });

  // Whole-period summary (Corr/R²/Fair value/Upside %) -- reuses
  // computeRow's own authoritative numbers as the cache, so these can
  // never drift from what the table shows on screen for this AMC.
  // Extra Lag isn't wired into this export's own day-by-day live formulas
  // (B/D/F/P columns below) -- always 0 here so the cached summary values
  // stay internally consistent with those formulas even if Excel ever
  // recalculates them. Out of scope for this change (the user didn't ask
  // for the export to reflect Extra Lag); revisit together if wanted.
  const summary = computeRow(entry, maDays, ratioBasis, range, aumOnlyAveraging, levelsCorrelation, 0);
  const basisCol = ratioBasisColumnLetter(ratioBasis);
  const corrFormula = levelsCorrelation ? `IFERROR(CORREL(D:D,E:E),"")` : `IFERROR(CORREL(P:P,Q:Q),"")`;
  setExportCell(ws, "S2", { f: corrFormula, value: summary.corr ?? "" });
  setExportCell(ws, "T2", { f: `IF(S2="","",S2^2)`, value: summary.r2 ?? "" });
  setExportCell(ws, "U2", {
    f: `IF(OR(${basisCol}2="",D${lastRow}=""),"",${basisCol}2*D${lastRow})`,
    value: summary.fairValuePriceInr ?? "",
  });
  setExportCell(ws, "V2", {
    f: `IF(OR(U2="",C${lastRow}=""),"",(U2-C${lastRow})/C${lastRow})`,
    value: summary.upsidePct ?? "",
  });

  ws["!ref"] = `A1:V${lastRow}`;
  return ws;
}

const maInputClass =
  "w-16 rounded-md border bg-background px-2 py-1 text-xs hover:border-foreground/40 focus:outline-none focus:ring-1 focus:ring-foreground/40";
const ratioBasisSelectClass =
  "w-20 rounded-md border bg-background px-2 py-1 text-xs hover:border-foreground/40 focus:outline-none focus:ring-1 focus:ring-foreground/40";
const groupHeadClass = "border-l-2 border-foreground/30 text-center text-xs font-bold tracking-wide uppercase text-muted-foreground";

function formatZScore(z: number): string {
  return `${z >= 0 ? "+" : "−"}${Math.abs(z).toFixed(2)}σ`;
}

// Sign coloring matches Upside %'s (green = cheap/opportunity, red =
// rich/overextended); |z| >= 2 additionally gets a background pill since
// that's the threshold worth calling out at a glance in a scan of 8 rows.
function zScoreClass(z: number): string {
  const rich = z > 0;
  if (Math.abs(z) >= 2) {
    return rich
      ? "rounded px-1.5 py-0.5 font-semibold bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
      : "rounded px-1.5 py-0.5 font-semibold bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300";
  }
  if (Math.abs(z) >= 1) {
    return rich ? "font-medium text-red-600 dark:text-red-400" : "font-medium text-emerald-600 dark:text-emerald-400";
  }
  return "text-muted-foreground";
}

export function StockCorrelationTable({ liveAum }: { liveAum?: LiveAumSnapshot } = {}) {
  const { data: loaded, error, isLoading } = useAmcStockCorrelations();
  const { owner } = useOwnerSession();
  // Today's live share price and live AUM laid over each AMC's history, so
  // Share Price, fair value, upside and the what-if columns follow the
  // market every 45s instead of freezing at page load.
  const { entries: liveEntries } = useLiveCorrelationEntries(loaded?.amcs, liveAum);
  const data = useMemo(() => (loaded && liveEntries ? { ...loaded, amcs: liveEntries } : loaded), [loaded, liveEntries]);
  const [maDaysInput, setMaDaysInput] = useState("");
  // The text box itself always echoes maDaysInput instantly (below). The
  // clamped numeric value that actually drives computation is debounced
  // ~300ms behind it, so typing a multi-digit window (e.g. "45") doesn't
  // fire a full recompute (8 AMCs' worth of regression fits + a chart
  // redraw) after every single digit -- only once, after you pause.
  const maDaysImmediate = Math.max(1, Math.min(250, parseInt(maDaysInput, 10) || 1));
  const [maDays, setMaDays] = useState(maDaysImmediate);
  useEffect(() => {
    const timer = setTimeout(() => setMaDays(maDaysImmediate), 300);
    return () => clearTimeout(timer);
  }, [maDaysImmediate]);
  const [ratioBasis, setRatioBasis] = useState<RatioBasis>("mean");
  const activeBasis = RATIO_BASIS_OPTIONS.find((o) => o.value === ratioBasis) ?? RATIO_BASIS_OPTIONS[0];
  // Shared with the chart section below (and the walkthrough) -- this is
  // the single source of truth for "what period is currently selected",
  // not just this table's own concern.
  const [range, setRange] = useState<RangeOption>("3y");
  // When on, "Moving avg (days)" only smooths AUM -- share price stays raw,
  // so the ratio (and Corr/R²/Fair value/Z-score derived from it) becomes
  // raw price ÷ avg AUM instead of avg price ÷ avg AUM. See computeRow.
  const [aumOnlyAveraging, setAumOnlyAveraging] = useState(false);
  // When on, Corr/R² correlate the two series' raw LEVELS directly instead
  // of their day-over-day % change -- see computeLevelCorrelationStats.
  const [levelsCorrelation, setLevelsCorrelation] = useState(false);
  // Trading-day lag applied to the AUM side before alignment -- shared by
  // the ratio-based columns AND the Model columns (see computeRow). 0
  // ("None") is a true no-op for the ratio columns.
  const [extraLagDays, setExtraLagDays] = useState<ExtraLagDays>(0);
  // "AUM what-if" overrides (slug -> AUM ₹ cr). Rows without one use their
  // own Model AUM. Saved for every visitor only via "Save as default".
  const [aumInputs, setAumInputs] = useState<Record<string, number>>({});
  // Which AUM untyped what-if rows start from (the Input column header's
  // dropdown) -- independent of Moving avg, saved with "Save as default".
  const [whatIfAumDays, setWhatIfAumDays] = useState<number>(DEFAULT_WHAT_IF_AUM_DAYS);
  const [isSaving, setIsSaving] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);

  // Applies the saved global default exactly once, the first time it
  // arrives -- a ref (not a state flag) so this can't itself trigger a
  // re-render loop, and so a later SWR revalidation of `data` can't
  // clobber changes the user has since made in this session.
  const defaultsAppliedRef = useRef(false);
  useEffect(() => {
    if (!data?.defaults || defaultsAppliedRef.current) return;
    defaultsAppliedRef.current = true;
    setRange(data.defaults.range);
    setMaDaysInput(data.defaults.maDays > 0 ? String(data.defaults.maDays) : "");
    setRatioBasis(data.defaults.ratioBasis);
    setAumOnlyAveraging(data.defaults.aumOnlyAveraging);
    setLevelsCorrelation(data.defaults.levelsCorrelation);
    setExtraLagDays(data.defaults.extraLagDays as ExtraLagDays);
    setAumInputs(data.defaults.aumInputs ?? {});
    setWhatIfAumDays(data.defaults.whatIfAumDays ?? DEFAULT_WHAT_IF_AUM_DAYS);
  }, [data]);

  async function handleSaveDefaults() {
    setIsSaving(true);
    try {
      const res = await fetch("/api/stock-correlation-defaults", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          range,
          maDays: maDaysInput === "" ? 0 : maDays,
          ratioBasis,
          aumOnlyAveraging,
          levelsCorrelation,
          extraLagDays,
          aumInputs,
          whatIfAumDays,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? "Save failed");
      }
      toast.success("Saved as the default view for everyone");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    } finally {
      setIsSaving(false);
    }
  }

  // One sheet per AMC (full daily AUM/price/derived series for the
  // currently selected period + moving-avg + AUM-only-avg), plus a
  // Settings sheet documenting exactly what was selected when generated --
  // self-contained, so the file makes sense on its own later. Client-side
  // only (xlsx loaded lazily, same as the header's own DownloadExcelButton)
  // since every AMC's full history is already fetched via
  // useAmcStockCorrelations -- no new API route/DB query.
  async function handleDownloadExcel() {
    if (!data) return;
    setIsDownloading(true);
    try {
      const { utils, writeFileXLSX } = await import("xlsx");
      const workbook = utils.book_new();

      const rangeLabel = rangeLabelOf(range);
      const settingsRows = [
        { Setting: "Period", Value: rangeLabel },
        { Setting: "Moving avg (days)", Value: maDaysInput === "" ? 0 : maDays },
        { Setting: "AUM-only avg", Value: aumOnlyAveraging ? "On" : "Off" },
        { Setting: "Levels (no % chg) correlation", Value: levelsCorrelation ? "On" : "Off" },
        { Setting: "Ratio basis", Value: activeBasis.label },
        { Setting: "Generated at", Value: new Date().toISOString() },
      ];
      utils.book_append_sheet(workbook, utils.json_to_sheet(settingsRows), "Settings");

      for (const entry of data.amcs) {
        const worksheet = buildAmcWorksheet(entry, maDays, range, aumOnlyAveraging, levelsCorrelation, ratioBasis);
        utils.book_append_sheet(workbook, worksheet, entry.overviewName.slice(0, 31));
      }

      const dateStamp = new Date().toISOString().slice(0, 10);
      writeFileXLSX(workbook, `Stock_Correlation_${rangeLabel.replace(/\s+/g, "_")}_${dateStamp}.xlsx`);
    } finally {
      setIsDownloading(false);
    }
  }

  const rows = useMemo(() => {
    if (!data) return [];
    return data.amcs.map((entry) => computeRow(entry, maDays, ratioBasis, range, aumOnlyAveraging, levelsCorrelation, extraLagDays));
  }, [data, maDays, ratioBasis, range, aumOnlyAveraging, levelsCorrelation, extraLagDays]);

  const whatIfDefaultLabel = (WHAT_IF_AUM_DAYS_OPTIONS.find((o) => o.value === whatIfAumDays) ?? WHAT_IF_AUM_DAYS_OPTIONS[1]).description;

  const explainerEntry = useMemo(() => data?.amcs.find((a) => a.slug === EXPLAINER_AMC_SLUG) ?? null, [data]);

  const [chartAmcSlug, setChartAmcSlug] = useState(EXPLAINER_AMC_SLUG);
  const chartEntry = useMemo(() => data?.amcs.find((a) => a.slug === chartAmcSlug) ?? null, [data, chartAmcSlug]);
  // The whole table's span (earliest AUM day to the latest price), for the
  // From date button's start and years; each AMC's own rows start at its listing.
  const dataWindow = useMemo<FitHistoryWindow | null>(() => {
    const amcs = data?.amcs ?? [];
    const froms = amcs.map((a) => a.aumHistory[0]?.date).filter((d): d is string => !!d);
    const tos = amcs.map((a) => a.stockPriceSeries.at(-1)?.date).filter((d): d is string => !!d);
    if (!froms.length || !tos.length) return null;
    const from = froms.reduce((a, b) => (a < b ? a : b));
    const to = tos.reduce((a, b) => (a > b ? a : b));
    return from <= to ? { from, to, years: yearsBetween(from, to), startsAt: "data" } : null;
  }, [data]);
  const tableFromLabel = fromRangeLabel(range, dataWindow);
  // The valuation charts' own AMC dropdown -- same AMCs and order as the
  // deep-dive dropdown, labelled by the listed company's name.
  const valuationAmcOptions = useMemo(
    () => (data?.amcs ?? []).map((a) => ({ slug: a.slug, label: COMPANY_BY_SLUG.get(a.slug) ?? a.overviewName })),
    [data]
  );
  // The regression deep-dive section below follows this same AMC + the
  // table's own shared Moving avg (days)/Extra Lag/Range -- no separate
  // controls or AMC selector of its own.
  const chartRegressionResult = useMemo(
    () => (chartEntry ? computeRegressionResult(chartEntry.aumHistory, chartEntry.stockPriceSeries, { maWindow: maDays, extraLagDays, range }) : null),
    [chartEntry, maDays, extraLagDays, range]
  );
  // "R² by window" readout in the deep-dive section's own control row,
  // matching the standalone Regression tab's own readout exactly.
  const chartR2ByWindow = useMemo(() => {
    if (!chartEntry) return null;
    return MA_WINDOW_OPTIONS.map((o) => ({
      label: o.label,
      r2: computeRegressionResult(chartEntry.aumHistory, chartEntry.stockPriceSeries, { maWindow: o.value, extraLagDays, range })?.r2 ?? null,
    }));
  }, [chartEntry, extraLagDays, range]);

  // Groups rows by their own truncatedFromDate and picks the date shared by
  // the MOST rows as the one general caption, calling out any row whose
  // own date differs separately -- a single AMC with much less history
  // (e.g. a stock that only listed months after the others) shouldn't drag
  // one shared caption to a date that's wrong for every other row, the way
  // taking the max/latest across all 8 rows would.
  const truncation = useMemo(() => {
    if (maDays <= 1) return null;
    const counts = new Map<string, number>();
    for (const r of rows) {
      if (r.truncatedFromDate) counts.set(r.truncatedFromDate, (counts.get(r.truncatedFromDate) ?? 0) + 1);
    }
    if (counts.size === 0) return null;
    let commonDate = "";
    let commonCount = 0;
    for (const [date, count] of counts) {
      if (count > commonCount) {
        commonDate = date;
        commonCount = count;
      }
    }
    const exceptions = rows.filter((r) => r.truncatedFromDate && r.truncatedFromDate !== commonDate);
    return { commonDate, commonCount, exceptions };
  }, [rows, maDays]);

  if (error) {
    return <p className="text-sm text-destructive">Failed to load stock correlation data: {error.message}</p>;
  }
  if (isLoading && !data) {
    return <Skeleton className="h-96 w-full rounded-xl" />;
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <details className="max-w-2xl text-sm text-muted-foreground">
          <summary className="cursor-pointer select-none hover:text-foreground">
            Methodology &amp; how these figures are calculated
          </summary>
          <p className="mt-2">
            All 8 AMCs with their own listed share price. Live AUM/Share Price are always today&apos;s raw value.
            Avg AUM/Avg Share Price are the moving average ending today (set by Moving avg (days) below, independent
            of the selected period) — identical to Live AUM/Share Price when Moving avg (days) is 0. The period
            selector scopes Corr/R² and the historical (share price ÷ Live AUM) ratio distribution that Fair value
            and Z-score are measured against; Corr/R² use day-over-day % changes (matches each AMC&apos;s own AUM
            Trend chart). Fair value price = that historical ratio&apos;s mean (or, via Ratio basis, mean ± 1/2
            standard deviations) times Avg AUM — rather than a level-vs-level regression, which would spuriously
            overstate the fit since both series trend upward over time. Upside % always compares Fair value against
            the raw current share price, never the averaged one. Z-score is how many standard deviations today&apos;s
            own (Avg Share Price ÷ Avg AUM) ratio sits from that historical mean, highlighted when |z| ≥ 1 (and more
            strongly at ≥ 2) as notably rich or cheap relative to the AMC&apos;s own history. The
            period/moving-average/ratio-basis selection here is shared with the chart below — changing either
            updates both, and &quot;Save as default&quot; makes the current selection what every visitor sees.
            &quot;AUM-only avg&quot; changes Moving avg (days) to smooth only AUM — share price stays raw, so the
            ratio (and Corr/R²/Fair value/Z-score) becomes each day&apos;s raw share price ÷ that day&apos;s Avg AUM
            instead of Avg Share Price ÷ Avg AUM. &quot;Levels (no % chg)&quot; changes Corr/R² specifically to
            correlate the two series&apos; raw values directly instead of their day-over-day % change — this is
            the level-vs-level regression noted above as spuriously overstating the fit, kept here as an explicit
            opt-in for comparison rather than the default.
          </p>
        </details>
        <div className="flex flex-wrap items-center gap-3">
          <RangeGroup value={range} onChange={setRange} fromLabel={tableFromLabel} maxDate={dataWindow?.to} />
          <div className="flex items-center gap-2">
            <label htmlFor="summary-ratio-basis" className="text-xs text-muted-foreground">
              Ratio basis
            </label>
            <select
              id="summary-ratio-basis"
              value={ratioBasis}
              onChange={(e) => setRatioBasis(e.target.value as RatioBasis)}
              className={ratioBasisSelectClass}
            >
              {RATIO_BASIS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <MovingAvgDaysControl value={maDaysInput} onChange={setMaDaysInput} idPrefix="summary" />
          <ButtonGroup label="Extra Lag" options={EXTRA_LAG_OPTIONS} value={extraLagDays} onChange={setExtraLagDays} />
          <label
            htmlFor="summary-aum-only-avg"
            title="Moving avg applies only to AUM; the ratio uses each day's raw share price instead of an averaged one"
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <input
              id="summary-aum-only-avg"
              type="checkbox"
              checked={aumOnlyAveraging}
              onChange={(e) => setAumOnlyAveraging(e.target.checked)}
              className="h-3.5 w-3.5"
            />
            AUM-only avg
          </label>
          <label
            htmlFor="summary-levels-correlation"
            title="Corr/R² use the two series' raw values directly instead of their day-over-day % change"
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <input
              id="summary-levels-correlation"
              type="checkbox"
              checked={levelsCorrelation}
              onChange={(e) => setLevelsCorrelation(e.target.checked)}
              className="h-3.5 w-3.5"
            />
            Levels (no % chg)
          </label>
          <button
            type="button"
            onClick={handleSaveDefaults}
            disabled={isSaving || !owner}
            title={
              owner
                ? "Save the current period, ratio basis, moving average, and toggle settings as the default every visitor sees"
                : "These defaults also drive AMC Analytics, so only the owner can save them (sign in at the top of AMC Analytics). Your choices still apply on screen."
            }
            className="rounded-md border px-2 py-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50"
          >
            {isSaving ? "Saving…" : "Save as default"}
          </button>
          {Object.keys(aumInputs).length > 0 && (
            <button
              type="button"
              onClick={() => setAumInputs({})}
              title="Put every AUM what-if row back to its own average AUM (click Save as default afterwards to make that the shared view)"
              className="rounded-md border px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
            >
              ↺ Reset AUM inputs
            </button>
          )}
          <button
            type="button"
            onClick={handleDownloadExcel}
            disabled={isDownloading || !data}
            title="Download all 8 AMCs' full AUM/share price history for the current period and settings, one sheet per AMC"
            className="rounded-md border px-2 py-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50"
          >
            {isDownloading ? "Preparing…" : "Download Excel"}
          </button>
        </div>
      </div>
      {truncation && (
        <div className="space-y-0.5 text-xs text-muted-foreground">
          <p>
            Showing values from {formatShortDate(truncation.commonDate)} ({maDays}D avg) for {truncation.commonCount}{" "}
            of {rows.length} AMCs — a full {maDays}-day window doesn&apos;t exist before then.
          </p>
          {truncation.exceptions.map((r) => (
            <p key={r.slug}>
              {r.overviewName}: from {formatShortDate(r.truncatedFromDate!)} — shorter history available (own AUM
              and/or share-price data starts later than the others).
            </p>
          ))}
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border bg-card">
        <Table>
          <TableHeader className="[&_tr]:border-foreground/30">
            <TableRow>
              <TableHead />
              <TableHead colSpan={2} className="text-center text-xs font-bold tracking-wide uppercase text-muted-foreground">
                Latest (as shown)
              </TableHead>
              <TableHead colSpan={2} className={groupHeadClass}>
                {aumOnlyAveraging
                  ? `AUM avg (${maDays > 1 ? `${maDays}D` : "Latest"}) · Price raw`
                  : `Avg (${maDays > 1 ? `${maDays}D avg` : "Latest"})`}
              </TableHead>
              <TableHead colSpan={2} className={groupHeadClass}>
                Correlation
              </TableHead>
              <TableHead colSpan={3} className={groupHeadClass}>
                Ratio model
              </TableHead>
              <TableHead colSpan={2} className={groupHeadClass}>
                Regression model
              </TableHead>
              <TableHead colSpan={3} className={groupHeadClass}>
                AUM what-if · regression
              </TableHead>
            </TableRow>
            <TableRow>
              <TableHead className="align-bottom">AMC</TableHead>
              <TableHead className="text-right align-bottom">Live AUM</TableHead>
              <TableHead className="text-right align-bottom">Share Price</TableHead>
              <TableHead className="border-l-2 border-foreground/30 text-right align-bottom">Avg AUM</TableHead>
              <TableHead className="text-right align-bottom">{aumOnlyAveraging ? "Share Price" : "Avg Share Price"}</TableHead>
              <TableHead className="border-l-2 border-foreground/30 text-right align-bottom">Corr</TableHead>
              <TableHead className="text-right align-bottom">R²</TableHead>
              <TableHead className="border-l-2 border-foreground/30 text-right align-bottom">
                Fair value price{activeBasis.value !== "mean" ? ` (${activeBasis.label})` : ""}
              </TableHead>
              <TableHead className="text-right align-bottom">Upside %</TableHead>
              <TableHead className="text-right align-bottom">Z-score</TableHead>
              <TableHead className="border-l-2 border-foreground/30 text-right align-bottom">Model fair value</TableHead>
              <TableHead className="text-right align-bottom">Model upside %</TableHead>
              <TableHead className="border-l-2 border-foreground/30 text-right align-bottom">
                <div>Input Equity AAUM (₹ cr)</div>
                <select
                  aria-label="What-if starting AUM"
                  title="Which AUM the what-if rows start from -- separate from Moving avg, which the regression line is fitted on"
                  value={whatIfAumDays}
                  onChange={(e) => setWhatIfAumDays(Number(e.target.value))}
                  className="mt-1 rounded-md border bg-card px-1.5 py-0.5 text-xs font-normal text-foreground"
                >
                  {WHAT_IF_AUM_DAYS_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </TableHead>
              <TableHead className="text-right align-bottom">Target price</TableHead>
              <TableHead className="text-right align-bottom">Upside %</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.slug} className="border-foreground/25">
                <TableCell className="font-medium">{row.overviewName}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {row.latestAumCr !== null ? formatCr(row.latestAumCr) : "—"}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {row.latestPriceInr !== null ? formatPriceInr(row.latestPriceInr) : "—"}
                </TableCell>
                <TableCell className="border-l-2 border-foreground/30 text-right tabular-nums">
                  {row.avgAumCr !== null ? formatCr(row.avgAumCr) : "—"}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {row.avgPriceInr !== null ? formatPriceInr(row.avgPriceInr) : "—"}
                </TableCell>
                <TableCell className="border-l-2 border-foreground/30 text-right tabular-nums">
                  {row.corr !== null ? (
                    <span
                      className={row.corr >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}
                    >
                      {formatPct(row.corr, { alwaysSign: true })}
                    </span>
                  ) : (
                    "—"
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums">{row.r2 !== null ? formatPct(row.r2) : "—"}</TableCell>
                <TableCell className="border-l-2 border-foreground/30 text-right tabular-nums">
                  {row.fairValuePriceInr !== null ? (
                    <div className="leading-tight">
                      <div>{formatPriceInr(row.fairValuePriceInr)}</div>
                      <div className="text-[10px] font-normal text-muted-foreground">
                        ±{row.ratioCv !== null ? formatPct(row.ratioCv) : "—"} typical variation
                      </div>
                    </div>
                  ) : (
                    "—"
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {row.upsidePct !== null ? (
                    <span
                      className={
                        row.upsidePct >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"
                      }
                    >
                      {formatPct(row.upsidePct, { alwaysSign: true })}
                    </span>
                  ) : (
                    "—"
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {row.zScore !== null ? (
                    <span className={zScoreClass(row.zScore)}>{formatZScore(row.zScore)}</span>
                  ) : (
                    "—"
                  )}
                </TableCell>
                <TableCell className="border-l-2 border-foreground/30 text-right tabular-nums">
                  {row.modelFairValuePriceInr !== null ? formatPriceInr(row.modelFairValuePriceInr) : "—"}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {row.modelUpsidePct !== null ? (
                    <span className={row.modelUpsidePct >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}>
                      {formatPct(row.modelUpsidePct, { alwaysSign: true })}
                    </span>
                  ) : (
                    "—"
                  )}
                </TableCell>
                <AumWhatIfCells
                  line={row.regressionLine}
                  currentPrice={row.latestPriceInr}
                  inputAumCr={aumInputs[row.slug] ?? null}
                  defaultAumCr={row.whatIfStartByDays[whatIfAumDays] ?? null}
                  defaultLabel={whatIfDefaultLabel}
                  hideRangeNoteOnDefault={whatIfAumDays === 0 || whatIfAumDays === 5}
                  onChange={(v) =>
                    setAumInputs((prev) => {
                      const next = { ...prev };
                      if (v === null) delete next[row.slug];
                      else next[row.slug] = v;
                      return next;
                    })
                  }
                />
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">
        AUM what-if: rows start from the AUM picked in the Input column&apos;s dropdown (live or a 5–20 day average); type any AUM
        (₹ cr) to price it on that AMC&apos;s regression line, which stays fitted on the Moving avg above. Upside is vs the current
        share price. Typed AUMs and the dropdown are saved for everyone only when you click Save as default.
      </p>

      <div className="space-y-2 rounded-lg border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium text-foreground">AUM vs. Share Price</p>
          <div className="flex items-center gap-2">
            <label htmlFor="chart-amc-select" className="text-xs text-muted-foreground">
              AMC
            </label>
            <select
              id="chart-amc-select"
              value={chartAmcSlug}
              onChange={(e) => setChartAmcSlug(e.target.value)}
              className={ratioBasisSelectClass}
            >
              {data?.amcs.map((a) => (
                <option key={a.slug} value={a.slug}>
                  {a.overviewName}
                </option>
              ))}
            </select>
          </div>
        </div>
        {chartEntry && (
          <AumTrendChart
            data={chartEntry.aumHistory}
            stockPriceSeries={chartEntry.stockPriceSeries}
            stockLabel={chartEntry.tradingSymbol}
            range={range}
            onRangeChange={setRange}
            maDaysInput={maDaysInput}
            onMaDaysInputChange={setMaDaysInput}
            aumOnlyAveraging={aumOnlyAveraging}
            levelsCorrelation={levelsCorrelation}
            showReportedAum={false}
            fromLabel={fromRangeLabel(range, fitHistoryWindow(chartEntry))}
            fromMaxDate={fitHistoryWindow(chartEntry)?.to}
            startAtFirstPrice
          />
        )}
      </div>

      {chartEntry && (
        <details open className="space-y-3 rounded-lg border bg-card p-4">
          <summary className="cursor-pointer font-medium text-foreground">
            Regression model: how is {chartEntry.overviewName}&apos;s fair value calculated?
          </summary>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              The controls below are the same Range/Moving avg (days)/Extra Lag as the table, and the AMC selector is
              the same as the chart above — changing either place updates both.
            </p>
            <div className="flex items-center gap-2">
              <label htmlFor="deep-dive-amc-select" className="text-xs text-muted-foreground">
                AMC
              </label>
              <select
                id="deep-dive-amc-select"
                value={chartAmcSlug}
                onChange={(e) => setChartAmcSlug(e.target.value)}
                className={ratioBasisSelectClass}
              >
                {data?.amcs.map((a) => (
                  <option key={a.slug} value={a.slug}>
                    {a.overviewName}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4 rounded-lg border bg-background p-3">
            <RangeGroup value={range} onChange={setRange} fromLabel={tableFromLabel} maxDate={dataWindow?.to} />
            <MovingAvgDaysControl value={maDaysInput} onChange={setMaDaysInput} idPrefix="deep-dive" />
            <ButtonGroup label="Extra Lag" options={EXTRA_LAG_OPTIONS} value={extraLagDays} onChange={setExtraLagDays} />
            {chartR2ByWindow && (
              <span className="ml-auto font-mono text-[11px] text-muted-foreground">
                R² by window (in-sample): {chartR2ByWindow.map((w) => `${w.label} ${w.r2 !== null ? w.r2.toFixed(2) : "—"}`).join(" · ")}
              </span>
            )}
          </div>
          <RegressionDeepDive result={chartRegressionResult} tradingSymbol={chartEntry.tradingSymbol} maWindow={maDays} extraLagDays={extraLagDays} showScatter />
          {/* Valuation bands -- same AMC dropdown as above, but their own range toggle */}
          <ValuationBandCharts
            slug={chartAmcSlug}
            amcOptions={valuationAmcOptions}
            onSlugChange={setChartAmcSlug}
            priceSeries={data?.amcs.find((a) => a.slug === chartAmcSlug)?.stockPriceSeries}
          />
        </details>
      )}

      {explainerEntry && (
        <FairValueExplainer
          entry={explainerEntry}
          maDays={maDays}
          ratioBasis={ratioBasis}
          range={range}
          aumOnlyAveraging={aumOnlyAveraging}
        />
      )}
    </div>
  );
}
