"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { mutate as globalMutate } from "swr";
import { AumTrendChart } from "@/components/amc/aum-trend-chart";
import { AsideCard, RegressionDeepDive } from "@/components/amc/regression-deep-dive";
import { ValuationBandCharts } from "@/components/amc/valuation-band-charts";
import {
  computeAumWhatIf,
  parseAumInput,
  WHAT_IF_AUM_DAYS_OPTIONS,
  type RegressionLine,
} from "@/lib/amc-stock/aum-what-if";
import { computeRegressionResult, type ExtraLagDays } from "@/lib/amc-stock/regression-engine";
import { computePctChangeRegression } from "@/lib/amc-stock/pct-change-regression";
import { computeModelRatioLadder, modelRatioPrice, type ModelRatioLadder } from "@/lib/amc-stock/model-ratio";
import { LISTED_AMC_TABS } from "@/lib/amc-stock/listed-amc-tabs";
import { ModelRatioChart } from "./model-ratio-chart";
import { PctChangeRegressionView } from "./pct-change-regression-view";
import { FitStatGrid } from "./fit-stat-strip";
import { computeFitCorrelation } from "@/lib/amc-stock/fit-stats";
import type { StockCorrelationDefaults } from "@/lib/amc-stock/correlation-defaults";
import type { AmcStockCorrelationEntry } from "@/lib/amc-stock/correlation-summary";
import { isFromRange, RANGE_OPTIONS, rangeLabel, type RangeOption } from "@/lib/aum/date-range";
import { RangeFromButton } from "@/components/amc/range-from-button";
import { formatPct, formatPriceInr, formatShortDateWithYear } from "@/lib/utils/format";
import { formatLedgerInr, formatLedgerPct } from "@/lib/aum/period-ledger";
import { computeValuationBlock } from "@/lib/valuation/valuation-block";
import { DEFAULT_TARGET_FY, estimateFor, fyLabel, manualForTargetYear, targetYearOptions, type EstimateKind } from "@/lib/valuation/target-year";
import { getFiscalYearAndQuarter } from "@/lib/aum/report-period";
import { getIstDateString } from "@/lib/utils/date";
import type { AmcAnalyticsField, AmcAnalyticsInputs, AmcAnalyticsManual } from "@/lib/aum/amc-analytics-inputs";
import { saveAmcInput, savePeOverride, saveValuationEstimate, saveValuationTargetFy, usePeOverrides, useValuationTargetFy } from "@/hooks/use-amc-analytics-inputs";
import { useAmcValuation } from "@/hooks/use-amc-valuation";
import { computeRatioLadder, RATIO_LADDER_SDS, type RatioLadder } from "@/lib/valuation/ratio-ladder";
import { computeTargetPrices, SCENARIO_KEYS, type TargetPriceTable, type ValuationMethodKey } from "@/lib/valuation/target-price";
import { METHOD_NAMES, methodDetails, methodTag, weightMixText, weightsRescaled } from "@/lib/valuation/target-price-text";
import { InfoLines, InfoTip } from "./info-tip";
import { OWNER_ONLY_TITLE, usePrivateMark, type PrivateMark } from "./private-edits-ui";
import { useOwnerSession } from "@/hooks/use-owner-session";
import { buildTargetPriceInputs, resolveValuationSettings, type ValuationSettings } from "@/lib/valuation/target-price-inputs";
import {
  allRangeLabel,
  fitHistoryWindow,
  fromRangeLabel,
  liveFairValueAum,
  longerThanDataNote,
  periodShortLabel,
  predictorStartAum,
  savedFitView,
  savedPredictorInput,
  savedRegressionConfig,
  whatIfDaysOf,
} from "@/lib/amc-stock/fit-section-inputs";
import {
  CUSTOM_AUM_DAYS,
  isBestFitSdPct,
  isValuationAvgDays,
  MAX_VALUATION_AVG_DAYS,
  MIN_VALUATION_AVG_DAYS,
  RATIO_TODAY_AUM_OPTIONS,
  SD_BASE_OPTIONS,
  SD_SPREAD_OPTIONS,
  sdLevelOffsets,
  sdLevelsText,
  sdLevelText,
  VALUATION_WEIGHT_OPTIONS,
  type ValuationSdLevels,
  type ValuationWeights,
  weightsText,
} from "@/lib/valuation/valuation-settings";

// The AMC Analytics tab's per-AMC sections beyond the AUM Summary ledger.
// Each one reuses the dashboard's existing maths (and, where one exists,
// its component) with the SAME saved Stock Correlation settings, so its
// numbers equal the Stock Correlation / Regression tabs' for the same AMC.

/** The regression the Stock Correlation table fits for this AMC, at the saved settings. */
export function useSavedRegression(entry: AmcStockCorrelationEntry | undefined, defaults: StockCorrelationDefaults | undefined) {
  return useMemo(() => {
    if (!entry || !defaults) return null;
    return computeRegressionResult(entry.aumHistory, entry.stockPriceSeries, savedRegressionConfig(defaults));
  }, [entry, defaults]);
}

function lineOf(result: ReturnType<typeof computeRegressionResult>): RegressionLine | null {
  return result ? { slope: result.slope, intercept: result.intercept, driverMin: result.driverMin, driverMax: result.driverMax } : null;
}

export function Pct({ change }: { change: number | null }) {
  const p = formatLedgerPct(change);
  return <span className={`pl-chg pl-chg--${p?.tone ?? "neu"}`}>{p?.text ?? "—"}</span>;
}

function rupees(v: number | null): string {
  return v == null || !Number.isFinite(v) ? "—" : `₹${v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function Panel({ title, unit, children }: { title: string; unit?: string; children: React.ReactNode }) {
  return (
    <section className="pl-panel" aria-label={title}>
      <div className="pl-band">
        {title} {unit && <span className="pl-band-unit">{unit}</span>}
      </div>
      {children}
    </section>
  );
}

// ── AUM Predictor: the Stock Correlation "AUM what-if" for one AMC ────────
export function AumPredictorSection({
  entry,
  defaults,
  priceIsLive = false,
}: {
  entry: AmcStockCorrelationEntry | undefined;
  defaults: StockCorrelationDefaults | undefined;
  /** The history's last price is today's live one (the shell lays it on). */
  priceIsLive?: boolean;
}) {
  const result = useSavedRegression(entry, defaults);
  const line = lineOf(result);
  const [days, setDays] = useState<number | null>(null);
  const [typed, setTyped] = useState<Record<string, number | null>>({});
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  if (!entry || !defaults) return null;

  const whatIfDays = days ?? whatIfDaysOf(defaults);
  const startAum = predictorStartAum(entry, whatIfDays);
  const savedInput = savedPredictorInput(entry, defaults);
  const inputAum = entry.slug in typed ? typed[entry.slug] : savedInput;
  const aum = inputAum ?? startAum;
  // Same "current price" the table's what-if uses: the latest stored close.
  const currentPrice = entry.stockPriceSeries.at(-1)?.priceInr ?? null;
  const w = line && aum !== null ? computeAumWhatIf(line, aum, currentPrice) : null;
  const dayLabel = (WHAT_IF_AUM_DAYS_OPTIONS.find((o) => o.value === whatIfDays) ?? WHAT_IF_AUM_DAYS_OPTIONS[1]).description;

  async function save() {
    if (!defaults || !entry) return;
    setSaving(true);
    try {
      const aumInputs = { ...(defaults.aumInputs ?? {}) };
      if (inputAum === null) delete aumInputs[entry.slug];
      else aumInputs[entry.slug] = inputAum;
      const res = await fetch("/api/stock-correlation-defaults", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...defaults, aumInputs, whatIfAumDays: whatIfDays }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? "Save failed");
      }
      await globalMutate((key) => typeof key === "string" && key.startsWith("/api/amc-stock-correlations"));
      toast.success("Saved as the default for everyone (shared with Stock Correlation)");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Panel title="AUM what-if" unit={`₹ per share · ${defaults.maDays}D-avg regression line`}>
      <div className="aa-controls">
        <label className="aa-field">
          Starting AUM
          <select className="aa-select" value={whatIfDays} onChange={(e) => setDays(Number(e.target.value))}>
            {WHAT_IF_AUM_DAYS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="aa-field">
          Input equity AAUM (₹ Cr)
          <input
            className="aa-input"
            inputMode="decimal"
            value={draft ?? (aum === null ? "" : formatLedgerInr(aum))}
            onFocus={(e) => {
              setDraft(aum === null ? "" : String(Math.round(aum)));
              const el = e.target;
              requestAnimationFrame(() => el.select());
            }}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => {
              if (draft === null) return;
              const parsed = parseAumInput(draft);
              setDraft(null);
              if (parsed !== null && (aum === null || Math.abs(parsed - aum) >= 0.005)) setTyped((t) => ({ ...t, [entry.slug]: parsed }));
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              if (e.key === "Escape") {
                setDraft(null);
                (e.target as HTMLInputElement).blur();
              }
            }}
          />
        </label>
        {inputAum !== null && (
          <button type="button" className="aa-btn aa-btn--ghost" onClick={() => setTyped((t) => ({ ...t, [entry.slug]: null }))}>
            Back to {dayLabel}
          </button>
        )}
        <SaveAsDefaultButton saving={saving} onClick={save} />
      </div>
      <table className="aa-kv">
        <tbody>
          <tr>
            <th scope="row">AUM used (₹ Cr)</th>
            <td>{formatLedgerInr(aum)}</td>
          </tr>
          <tr>
            <th scope="row">Target price</th>
            <td>{rupees(w?.targetPrice ?? null)}</td>
          </tr>
          <tr>
            <th scope="row">{priceIsLive ? "Live share price" : "Current price (last close)"}</th>
            <td>{rupees(currentPrice)}</td>
          </tr>
          <tr>
            <th scope="row">Upside</th>
            <td>
              <Pct change={w?.upsidePct ?? null} />
            </td>
          </tr>
        </tbody>
      </table>
      {w?.outOfRange && line && (
        <p className="aa-warn">
          Outside the fitted range (₹{formatLedgerInr(line.driverMin)}–₹{formatLedgerInr(line.driverMax)} Cr): the line is extrapolated here.
        </p>
      )}
    </Panel>
  );
}

// ── PAT estimates: one row of PAT cells, FY26A to the Valuation target year ──
// The same stored figures the Valuation Model, the Fortnightly tab and the
// weekly report read (FY26–FY28 on the Fortnightly row, later years in
// amc_valuation_estimate); saveValuationEstimate puts each year where it lives.
export function PatEstimatesSection({ slug, inputs }: { slug: string; inputs: AmcAnalyticsInputs | undefined }) {
  const { data: targetFyData } = useValuationTargetFy();
  const markOf = usePrivateMark();
  const sheet = inputs && inputs.slug === slug ? inputs : undefined;
  const targetFy = targetFyData?.fiscalYear ?? DEFAULT_TARGET_FY;
  const years = Array.from({ length: Math.max(targetFy, 2028) - 2026 + 1 }, (_, i) => 2026 + i);
  return (
    <Panel title="PAT estimates" unit="₹ Cr · feeds the Valuation Model and the weekly report">
      <table className="aa-kv aa-pat">
        <thead>
          <tr>
            <th scope="col" />
            {years.map((fy) => (
              <th key={fy} scope="col">
                {fyLabel(fy)}
                {fy === 2026 ? "A" : "E"}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">PAT</th>
            {years.map((fy) => (
              <td key={fy}>
                {sheet ? (
                  <SavedNumberInput
                    value={estimateFor(sheet.manual, sheet.estimates, "pat", fy)}
                    onSave={(v) => saveValuationEstimate(sheet.amcId, fy, "pat", v)}
                    ariaLabel={`PAT ${fyLabel(fy)}`}
                    decimals={0}
                    grouped
                    mine={markOf({ kind: "estimate", amcId: sheet.amcId, fy, estimate: "pat" })}
                  />
                ) : (
                  "—"
                )}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </Panel>
  );
}

// ── Live Predictor: today's live AUM through the same line, vs the live price ──
export function LivePredictorSection({
  entry,
  defaults,
  liveAumCr,
  cmpInr,
  cmpIsLive,
}: {
  entry: AmcStockCorrelationEntry | undefined;
  defaults: StockCorrelationDefaults | undefined;
  liveAumCr: number | null;
  cmpInr: number | null;
  cmpIsLive: boolean;
}) {
  const result = useSavedRegression(entry, defaults);
  const line = lineOf(result);
  if (!entry || !defaults) return null;
  // Today's live snapshot when we have it; else the latest stored day.
  const aum = liveFairValueAum(entry, liveAumCr);
  const w = line && aum !== null ? computeAumWhatIf(line, aum, cmpInr) : null;
  return (
    <Panel title="Live fair value" unit={`₹ per share · live AUM on the ${defaults.maDays}D-avg regression line`}>
      <table className="aa-kv">
        <tbody>
          <tr>
            <th scope="row">{liveAumCr != null ? "Live AUM (₹ Cr)" : "Latest stored AUM (₹ Cr)"}</th>
            <td>{formatLedgerInr(aum)}</td>
          </tr>
          <tr>
            <th scope="row">Implied price</th>
            <td>{rupees(w?.targetPrice ?? null)}</td>
          </tr>
          <tr>
            <th scope="row">{cmpIsLive ? "Live share price" : "Share price (last close)"}</th>
            <td>{rupees(cmpInr)}</td>
          </tr>
          <tr>
            <th scope="row">Gap (implied vs price)</th>
            <td>
              <Pct change={w?.upsidePct ?? null} />
            </td>
          </tr>
        </tbody>
      </table>
      {w?.outOfRange && line && (
        <p className="aa-warn">
          Live AUM is outside the fitted range (₹{formatLedgerInr(line.driverMin)}–₹{formatLedgerInr(line.driverMax)} Cr): the line is
          extrapolated here.
        </p>
      )}
    </Panel>
  );
}

// ── Ratio and Regression share one set of controls ─────────────────────
// Range and Moving avg re-fit both sections; AUM-only avg and Levels reach
// the Ratio section only (the regression engine always uses the raw price);
// Levels also swaps the Regression section to the daily % change model.
// Held in the AmcAnalytics shell so a choice survives switching sections
// and AMCs. Never saved; Extra Lag stays on the saved setting.
const RATIO_LADDER_LABELS: Record<(typeof RATIO_LADDER_SDS)[number], string> = {
  2: "+2 SD",
  1: "+1 SD",
  0: "Mean",
  [-1]: "−1 SD",
  [-2]: "−2 SD",
};

function savedMaInput(maDays: number): string {
  return maDays > 0 ? String(maDays) : "";
}

export interface FitControls {
  range: RangeOption;
  setRange: (r: RangeOption) => void;
  maDaysInput: string;
  setMaDaysInput: (v: string) => void;
  /** Debounced, clamped window that drives the computation. */
  maDays: number;
  aumOnlyAveraging: boolean;
  setAumOnlyAveraging: (v: boolean) => void;
  levelsCorrelation: boolean;
  setLevelsCorrelation: (v: boolean) => void;
  onSaved: boolean;
  savedLabel: string;
  /** When the saved view last changed (ISO), if it ever has. */
  savedAt: string | null;
  reset: () => void;
  saving: boolean;
  /** "Save as default": this view becomes every visitor's Ratio / Regression opening view. */
  save: () => Promise<void>;
}

// Ratio and Regression open on their own saved view (fit* settings), which
// starts out as the Stock Correlation default and only moves when someone
// saves here -- so a save never changes Stock Correlation, Fortnightly or
// the Predictors.
export function useFitControls(defaults: StockCorrelationDefaults | undefined): FitControls {
  // null = still on the saved setting.
  const [rangeChoice, setRangeChoice] = useState<RangeOption | null>(null);
  const [maInputChoice, setMaInputChoice] = useState<string | null>(null);
  const [aumOnlyChoice, setAumOnlyChoice] = useState<boolean | null>(null);
  const [levelsChoice, setLevelsChoice] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const { range: savedRange, maDays: savedMa, aumOnlyAveraging: savedAumOnly, levelsCorrelation: savedLevels } = savedFitView(defaults);
  const maDaysInput = maInputChoice ?? (defaults ? savedMaInput(savedMa) : "");
  // Same clamp and ~300ms debounce as the Stock Correlation table -- but
  // only while someone is typing. On the saved value (first load, Back to
  // saved, after a save) it applies at once, so the charts never draw a
  // moment at MA 1 before the saved defaults arrive.
  const maDaysImmediate = Math.max(1, Math.min(250, parseInt(maDaysInput, 10) || 1));
  const [typedMaDays, setTypedMaDays] = useState(maDaysImmediate);
  useEffect(() => {
    const timer = setTimeout(() => setTypedMaDays(maDaysImmediate), 300);
    return () => clearTimeout(timer);
  }, [maDaysImmediate]);
  const maDays = maInputChoice === null ? maDaysImmediate : typedMaDays;
  const range = rangeChoice ?? savedRange;
  const aumOnlyAveraging = aumOnlyChoice ?? savedAumOnly;
  const levelsCorrelation = levelsChoice ?? savedLevels;
  const reset = () => {
    setRangeChoice(null);
    setMaInputChoice(null);
    setAumOnlyChoice(null);
    setLevelsChoice(null);
  };
  // Compared by value, so typing a setting back to the saved one counts as saved.
  const onSaved = range === savedRange && maDaysImmediate === savedMa && aumOnlyAveraging === savedAumOnly && levelsCorrelation === savedLevels;

  async function save() {
    if (!defaults) return;
    setSaving(true);
    try {
      const res = await fetch("/api/stock-correlation-defaults", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...defaults,
          fitRange: range,
          fitMaDays: maDaysImmediate,
          fitAumOnlyAveraging: aumOnlyAveraging,
          fitLevelsCorrelation: levelsCorrelation,
          // A From date is saved as every parameter's default: the Target
          // Price's shared Ratio and Best fit Period too (the PE / Mcap-Sales
          // charts already follow this period).
          ...(isFromRange(range) ? { valuationRatioRange: range, bestFitRange: range } : {}),
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? "Save failed");
      }
      await globalMutate((key) => typeof key === "string" && key.startsWith("/api/amc-stock-correlations"));
      reset();
      toast.success(
        isFromRange(range)
          ? `Saved for everyone: ${rangeLabel(range)} for Ratio, Regression, the PE / Mcap-Sales charts and the Target Price periods`
          : "Saved as the Ratio / Regression default for everyone"
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  return {
    range,
    setRange: setRangeChoice,
    maDaysInput,
    setMaDaysInput: setMaInputChoice,
    maDays,
    aumOnlyAveraging,
    setAumOnlyAveraging: setAumOnlyChoice,
    levelsCorrelation,
    setLevelsCorrelation: setLevelsChoice,
    onSaved,
    savedLabel: `${rangeLabel(savedRange)} · ${savedMa > 1 ? `${savedMa}D` : "Latest"}`,
    savedAt: defaults?.fitSavedAt ?? null,
    reset,
    saving,
    save,
  };
}

function useFitResult(entry: AmcStockCorrelationEntry | undefined, defaults: StockCorrelationDefaults | undefined, c: FitControls) {
  const { maDays, range } = c;
  return useMemo(() => {
    if (!entry || !defaults) return null;
    return computeRegressionResult(entry.aumHistory, entry.stockPriceSeries, {
      maWindow: maDays,
      extraLagDays: defaults.extraLagDays as ExtraLagDays,
      range,
    });
  }, [entry, defaults, maDays, range]);
}

function ToggleBox({ id, label, title, checked, onChange }: { id: string; label: string; title: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label htmlFor={id} title={title} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-3.5 w-3.5" />
      {label}
    </label>
  );
}

function savedAtText(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
}

// Ratio and Regression's shared Range / Moving avg / toggles and their
// "Save as default", pinned under the page top while scrolling so it stays
// beside whichever chart is in view.
function FitToolbar({
  controls,
  showAumOnly,
  levelsTitle,
  allLabel,
  fromLabel,
  maxDate,
  note,
}: {
  controls: FitControls;
  showAumOnly: boolean;
  levelsTitle: string;
  /** The From date button's text once picked: "From 2 Jan 2023 · 3.9Y" (this AMC's start and years). */
  fromLabel: string;
  /** The latest data day: no later start date can be picked. */
  maxDate?: string;
  /** The All button's text: "All · 3.9Y", the years of this AMC's Ratio / Regression history. */
  allLabel: string;
  /** Shown when the period reaches back past the data (4Y today): "Only 3.9Y of data: showing all of it". */
  note: string | null;
}) {
  // Pins just under the dashboard's own sticky page header, whose height
  // changes when it wraps on narrow screens (ResizeObserver reports it once
  // on observe, then on every change).
  const [top, setTop] = useState(0);
  useEffect(() => {
    const header = document.querySelector("header.sticky");
    if (!header) return;
    const ro = new ResizeObserver(() => setTop(header.getBoundingClientRect().height));
    ro.observe(header);
    return () => ro.disconnect();
  }, []);
  return (
    <div className="aa-fitbar" style={{ top }} role="toolbar" aria-label="Ratio and Regression settings">
      <div className="flex items-center gap-1" role="group" aria-label="Date range">
        {RANGE_OPTIONS.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={o.value === controls.range}
            onClick={() => controls.setRange(o.value)}
            className={
              o.value === controls.range
                ? "rounded-md bg-foreground px-2 py-1 text-xs text-background"
                : "rounded-md border px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
            }
          >
            {o.value === "all" ? allLabel : o.label}
          </button>
        ))}
        <RangeFromButton
          value={controls.range}
          onChange={controls.setRange}
          label={fromLabel}
          max={maxDate}
          buttonClassName={(active) =>
            active ? "rounded-md bg-foreground px-2 py-1 text-xs text-background" : "rounded-md border px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
          }
        />
      </div>
      {note && <span className="text-xs text-muted-foreground">{note}</span>}
      <label htmlFor="aa-fit-ma" className="flex items-center gap-1.5 text-xs text-muted-foreground">
        Moving avg (days)
        <input
          id="aa-fit-ma"
          type="number"
          min={1}
          max={250}
          inputMode="numeric"
          value={controls.maDaysInput}
          onChange={(e) => controls.setMaDaysInput(e.target.value)}
          className="h-7 w-16 rounded-md border bg-background px-2 text-xs text-foreground"
        />
      </label>
      {showAumOnly && (
        <ToggleBox
          id="aa-aum-only-avg"
          label="AUM-only avg"
          title="Moving avg applies only to AUM; the ratio uses each day's raw share price instead of an averaged one"
          checked={controls.aumOnlyAveraging}
          onChange={controls.setAumOnlyAveraging}
        />
      )}
      <ToggleBox id="aa-fit-levels" label="Levels (no % chg)" title={levelsTitle} checked={controls.levelsCorrelation} onChange={controls.setLevelsCorrelation} />
      <span className="aa-fitbar-sep" aria-hidden />
      <SaveAsDefaultButton saving={controls.saving} disabled={controls.onSaved} onClick={controls.save} />
      {controls.onSaved ? (
        <span className="text-xs text-muted-foreground">
          On the saved settings ({controls.savedLabel}){controls.savedAt ? ` · saved ${savedAtText(controls.savedAt)}` : ""}
        </span>
      ) : (
        <button type="button" className="rounded-md border px-2 py-1 text-xs text-muted-foreground hover:bg-muted" onClick={controls.reset}>
          Back to saved ({controls.savedLabel})
        </button>
      )}
    </div>
  );
}

// ── Ratio: the fit card (mean-ratio value + equation | fit grid), the
// Stock Correlation "AUM vs. Share Price" chart opening on its Ratio view,
// then the ratio ladder ──────────────────────────────────────────────
export function RatioSection({
  entry,
  defaults,
  controls,
  cmpInr,
  cmpIsLive,
}: {
  entry: AmcStockCorrelationEntry | undefined;
  defaults: StockCorrelationDefaults | undefined;
  controls: FitControls;
  cmpInr: number | null;
  cmpIsLive: boolean;
}) {
  const { maDays, range, aumOnlyAveraging, levelsCorrelation } = controls;
  const ladder = useMemo(
    () => (entry ? computeRatioLadder(entry.aumHistory, entry.stockPriceSeries, { maDays, range, aumOnlyAveraging }) : null),
    [entry, maDays, range, aumOnlyAveraging]
  );
  const extraLagDays = defaults?.extraLagDays ?? 0;
  const fit = useMemo(
    () =>
      entry ? computeFitCorrelation(entry.aumHistory, entry.stockPriceSeries, { maDays, range, aumOnlyAveraging, levelsCorrelation, extraLagDays }) : null,
    [entry, maDays, range, aumOnlyAveraging, levelsCorrelation, extraLagDays]
  );
  if (!entry || !defaults) return null;
  const lastPrice = entry.stockPriceSeries.at(-1)?.priceInr ?? null;
  const price = cmpInr ?? lastPrice;
  const priceIsLive = cmpInr !== null && cmpIsLive;
  return (
    <>
      <FitToolbar
        controls={controls}
        showAumOnly
        levelsTitle="Corr/R² use the two series' raw values directly instead of their day-over-day % change"
        allLabel={allRangeLabel(fitHistoryWindow(entry))}
        fromLabel={fromRangeLabel(range, fitHistoryWindow(entry))}
        maxDate={fitHistoryWindow(entry)?.to}
        note={longerThanDataNote(range, fitHistoryWindow(entry))}
      />
      <div className="aa-reused">
        <AsideCard
          aside={
            <FitStatGrid r={fit?.r ?? null} r2={fit?.r2 ?? null} />
          }
        >
          <RatioFairValue
            ladder={ladder}
            price={price}
            priceIsLive={priceIsLive}
            maDays={maDays}
            aumOnlyAveraging={aumOnlyAveraging}
            rangeLabel={periodShortLabel(range, fitHistoryWindow(entry))}
            tradingSymbol={entry.tradingSymbol}
          />
        </AsideCard>
      </div>
      <div className="aa-reused" style={{ marginTop: 16 }}>
        <div className="space-y-2 rounded-lg border bg-card p-4">
          <p className="text-sm font-medium text-foreground">AUM vs. Share Price</p>
          <p className="text-xs text-muted-foreground">
            Range, Moving avg, AUM-only avg and Levels come from the toolbar above and re-fit the Regression section too. Save as default stores them
            for everyone, for Ratio and Regression only; Stock Correlation and the Valuation Model keep their own settings.
          </p>
          <AumTrendChart
            data={entry.aumHistory}
            stockPriceSeries={entry.stockPriceSeries}
            stockLabel={entry.tradingSymbol}
            range={range}
            onRangeChange={controls.setRange}
            maDaysInput={controls.maDaysInput}
            onMaDaysInputChange={controls.setMaDaysInput}
            aumOnlyAveraging={aumOnlyAveraging}
            levelsCorrelation={levelsCorrelation}
            showReportedAum={false}
            initialView="ratio"
            hideRangeControls
            startAtFirstPrice
          />
        </div>
      </div>
      <RatioLadderPanel ladder={ladder} maDays={maDays} aumOnlyAveraging={aumOnlyAveraging} cmpInr={price} cmpIsLive={priceIsLive} />
    </>
  );
}

// Left half of the Ratio fit card: price vs the mean ratio × today's AUM MA,
// written out as the equation it comes from.
function RatioFairValue({
  ladder,
  price,
  priceIsLive,
  maDays,
  aumOnlyAveraging,
  rangeLabel,
  tradingSymbol,
}: {
  ladder: RatioLadder | null;
  price: number | null;
  priceIsLive: boolean;
  maDays: number;
  aumOnlyAveraging: boolean;
  rangeLabel: string;
  tradingSymbol: string;
}) {
  const aumLabel = maDays > 1 ? `AUM MA${maDays}` : "AUM";
  const priceLabel = aumOnlyAveraging || maDays <= 1 ? "Price" : `Price MA${maDays}`;
  const fair = ladder ? ladder.meanRatio * ladder.aumCr : null;
  const gap = fair && price !== null ? (price - fair) / fair : null;
  return (
    <>
      <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Price vs Ratio Fair Value (mean)</p>
      {!ladder || fair === null ? (
        <p className="text-sm text-muted-foreground">Not enough history in this range to compute a stable ratio distribution.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-baseline gap-3">
            <span className="font-mono text-2xl font-semibold tabular-nums">{price === null ? "—" : formatPriceInr(price)}</span>
            <span className="text-xs text-muted-foreground">vs mean-ratio value</span>
            <span className="font-mono text-2xl font-semibold tabular-nums text-blue-600 dark:text-blue-400">{formatPriceInr(fair)}</span>
          </div>
          <p className="text-sm text-muted-foreground">
            Price is{" "}
            <span className={gap !== null && gap < 0 ? "font-semibold text-emerald-600 dark:text-emerald-400" : "font-semibold text-red-600 dark:text-red-400"}>
              {gap === null ? "—" : `${formatPct(Math.abs(gap))} ${gap < 0 ? "below" : "above"}`}
            </span>{" "}
            the mean-ratio value. Today&apos;s ratio {ladder.currentRatio.toFixed(5)} is{" "}
            {ladder.zScore === null ? "—" : `${ladder.zScore >= 0 ? "+" : "−"}${Math.abs(ladder.zScore).toFixed(2)}`} SD from its {rangeLabel} mean (−1 SD{" "}
            {(ladder.meanRatio - ladder.stdDev).toFixed(5)} · +1 SD {(ladder.meanRatio + ladder.stdDev).toFixed(5)}).
          </p>
          <div className="overflow-x-auto rounded-md border bg-background px-3 py-2 font-mono text-xs whitespace-nowrap">
            {priceLabel} = {ladder.meanRatio.toFixed(6)} × {aumLabel} = {ladder.meanRatio.toFixed(6)} × ₹{formatLedgerInr(ladder.aumCr)} Cr = {formatPriceInr(fair)}
          </div>
          <div className="font-mono text-[11px] leading-relaxed text-muted-foreground">
            n {ladder.n} sessions · mean of {priceLabel} ÷ {aumLabel} from {formatShortDateWithYear(ladder.from)} · {tradingSymbol}.NS{" "}
            {priceIsLive ? "live price" : "last close"}
          </div>
        </>
      )}
    </>
  );
}

// ── Regression: the Regression tab's deep-dive (its ratio panel moved to
// the Ratio section), with the fit grid beside the fair value card ──────
export function RegressionSection({
  entry,
  defaults,
  controls,
  cmpInr,
  cmpIsLive,
}: {
  entry: AmcStockCorrelationEntry | undefined;
  defaults: StockCorrelationDefaults | undefined;
  controls: FitControls;
  cmpInr: number | null;
  cmpIsLive: boolean;
}) {
  const result = useFitResult(entry, defaults, controls);
  // Always the levels line, even when Levels is off and the cards above
  // show the daily % change model: only it has a model price per session.
  const modelRatio = useMemo(() => computeModelRatioLadder(result, cmpInr), [result, cmpInr]);
  const { maDays, range, levelsCorrelation } = controls;
  const pctResult = useMemo(() => {
    if (!entry || !defaults || levelsCorrelation) return null;
    return computePctChangeRegression(entry.aumHistory, entry.stockPriceSeries, {
      maWindow: maDays,
      extraLagDays: defaults.extraLagDays as ExtraLagDays,
      range,
    });
  }, [entry, defaults, maDays, range, levelsCorrelation]);
  if (!entry || !defaults) return null;
  const lag = defaults.extraLagDays;
  return (
    <>
      <FitToolbar
        controls={controls}
        showAumOnly={false}
        allLabel={allRangeLabel(fitHistoryWindow(entry))}
        fromLabel={fromRangeLabel(range, fitHistoryWindow(entry))}
        maxDate={fitHistoryWindow(entry)?.to}
        note={longerThanDataNote(range, fitHistoryWindow(entry))}
        levelsTitle="On: Price regressed on the AUM MA level. Off: the daily % change in the raw share price regressed on the daily % change in the AUM MA, with the target at live AUM vs its 45-day average"
      />
      <div className="aa-reused">
        {levelsCorrelation ? (
          <RegressionDeepDive
            result={result}
            tradingSymbol={entry.tradingSymbol}
            maWindow={maDays}
            extraLagDays={lag}
            showScatter
            showRatioPanel={false}
            afterActualVsModel={<ModelRatioPanel ladder={modelRatio} cmpIsLive={cmpInr !== null && cmpIsLive} maDays={maDays} />}
            aside={
              result ? (
                <FitStatGrid r={result.pearsonR} r2={result.r2} />
              ) : undefined
            }
          />
        ) : (
          <PctChangeRegressionView
            result={pctResult}
            tradingSymbol={entry.tradingSymbol}
            maWindow={maDays}
            extraLagDays={lag}
            afterActualVsModel={<ModelRatioPanel ladder={modelRatio} cmpIsLive={cmpInr !== null && cmpIsLive} maDays={maDays} />}
            aside={
              pctResult ? (
                <FitStatGrid r={pctResult.pearsonR} r2={pctResult.r2} />
              ) : undefined
            }
          />
        )}
      </div>
    </>
  );
}

// Close ÷ the levels best-fit line, per session, with its mean and ±SD over
// the fit window, then the price at each level (today's model value × the
// ratio). Shown on the Regression sub-tab between Actual vs Model and the
// scatter, whichever model the cards above use.
function ModelRatioPanel({ ladder, cmpIsLive, maDays }: { ladder: ModelRatioLadder | null; cmpIsLive: boolean; maDays: number }) {
  if (!ladder) return null;
  const aumLabel = maDays > 1 ? `AUM MA${maDays}` : "AUM";
  const z = ladder.zScore;
  return (
    <>
      <div className="space-y-1 rounded-lg border bg-card p-4">
        <p className="text-xs text-muted-foreground">
          <span className="font-semibold tracking-wide uppercase">Share Price ÷ Model</span> · each session&apos;s close over the levels best-fit line (
          {aumLabel}), with the mean and ±1 / ±2 SD of the fit window
        </p>
        <p className="text-xs text-muted-foreground">
          Above 1.00 the close was above the line, below 1.00 under it. Today {ladder.currentRatio.toFixed(4)}
          {z === null ? "" : ` (${z >= 0 ? "+" : "−"}${Math.abs(z).toFixed(2)} SD)`}. The line is fitted on these same sessions, so the mean sits near
          1.00; the SD lines show how far the price has typically strayed from it, not the odds of reaching a level.
        </p>
        <ModelRatioChart ladder={ladder} />
      </div>
      <section className="pl-panel vm" aria-label="Model ratio analysis">
        <div className="pl-band">
          Model Ratio Analysis{" "}
          <span className="pl-band-unit">
            Close ÷ Model · ₹ per share · today&apos;s model value {rupees(ladder.modelValue)} · vs {cmpIsLive ? "live price" : "last close"}{" "}
            {rupees(ladder.currentPrice)}
          </span>
        </div>
        <div className="vm-grid">
          <table className="vm-t">
            <thead>
              <tr>
                <th scope="col">Level</th>
                <th scope="col">Ratio</th>
                <th scope="col">Price</th>
              </tr>
            </thead>
            <tbody>
              {RATIO_LADDER_SDS.map((k) => {
                const price = modelRatioPrice(ladder, k);
                return (
                  <tr key={k} className={k === 0 ? "vm-avg" : undefined}>
                    <th scope="row">
                      <b>{RATIO_LADDER_LABELS[k]}</b>
                    </th>
                    <td className="vm-c">
                      <span className="vm-p">{(ladder.meanRatio + k * ladder.stdDev).toFixed(4)}</span>
                    </td>
                    <PriceCell price={price} upside={ladder.currentPrice ? price / ladder.currentPrice - 1 : null} />
                  </tr>
                );
              })}
            </tbody>
          </table>
          <table className="aa-kv">
            <tbody>
              <tr>
                <th scope="row">Today&apos;s ratio</th>
                <td>{ladder.currentRatio.toFixed(4)}</td>
              </tr>
              <tr>
                <th scope="row">Z-score</th>
                <td>{z === null ? "—" : `${z >= 0 ? "+" : "−"}${Math.abs(z).toFixed(2)}`}</td>
              </tr>
              <tr>
                <th scope="row">Today&apos;s model value</th>
                <td>{rupees(ladder.modelValue)}</td>
              </tr>
              <tr>
                <th scope="row">Sessions</th>
                <td>
                  {ladder.n} · {ladder.from} → {ladder.to}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

// Price at each Price ÷ AUM level × today's AUM MA. Same numbers as the
// chart's Ratio view bands; on the saved settings the Mean row is the
// Valuation Model's Ratio Base.
function RatioLadderPanel({
  ladder,
  maDays,
  aumOnlyAveraging,
  cmpInr,
  cmpIsLive,
}: {
  ladder: RatioLadder | null;
  maDays: number;
  aumOnlyAveraging: boolean;
  cmpInr: number | null;
  cmpIsLive: boolean;
}) {
  const maLabel = maDays > 1 ? `AUM MA${maDays}` : "AUM";
  const priceLabel = aumOnlyAveraging || maDays <= 1 ? "Price" : `Price MA${maDays}`;
  return (
    <section className="pl-panel vm" aria-label="Ratio analysis" style={{ marginTop: 16 }}>
      <div className="pl-band">
        Ratio Analysis{" "}
        <span className="pl-band-unit">
          {priceLabel} ÷ {maLabel} · ₹ per share · vs {cmpIsLive ? "live price" : "last close"} {rupees(cmpInr)}
        </span>
      </div>
      {!ladder ? (
        <p className="aa-note" style={{ padding: 12 }}>
          Not enough history in this range to compute a stable ratio distribution.
        </p>
      ) : (
        <div className="vm-grid">
          <table className="vm-t">
            <thead>
              <tr>
                <th scope="col">Level</th>
                <th scope="col">Ratio</th>
                <th scope="col">Price</th>
              </tr>
            </thead>
            <tbody>
              {RATIO_LADDER_SDS.map((k) => {
                const ratio = ladder.meanRatio + k * ladder.stdDev;
                const price = ratio * ladder.aumCr;
                return (
                  <tr key={k} className={k === 0 ? "vm-avg" : undefined}>
                    <th scope="row">
                      <b>{RATIO_LADDER_LABELS[k]}</b>
                    </th>
                    <td className="vm-c">
                      <span className="vm-p">{ratio.toFixed(5)}</span>
                    </td>
                    <PriceCell price={price} upside={cmpInr ? price / cmpInr - 1 : null} />
                  </tr>
                );
              })}
            </tbody>
          </table>
          <table className="aa-kv">
            <tbody>
              <tr>
                <th scope="row">Current ratio</th>
                <td>{ladder.currentRatio.toFixed(5)}</td>
              </tr>
              <tr>
                <th scope="row">Z-score</th>
                <td>{ladder.zScore === null ? "—" : `${ladder.zScore >= 0 ? "+" : ""}${ladder.zScore.toFixed(2)}`}</td>
              </tr>
              <tr>
                <th scope="row">Today&apos;s {maLabel}</th>
                <td>₹{formatLedgerInr(ladder.aumCr)} Cr</td>
              </tr>
              <tr>
                <th scope="row">Sessions</th>
                <td>
                  {ladder.n} · {ladder.from} → {ladder.to}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ── Valuation Model: band charts, then the 4-method Target Price table ───
// Each method's name, ⓘ note and key figure come from target-price-text.ts.
const METHOD_KEYS: ValuationMethodKey[] = ["ratio", "bestFit", "pe", "mcapSales"];

function rangeText(range: RangeOption): string {
  return rangeLabel(range);
}

function WeightSelect({ value, label, onChange }: { value: number; label: string; onChange: (v: number) => void }) {
  return (
    <select className="vm-sel vm-w" aria-label={label} value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {VALUATION_WEIGHT_OPTIONS.map((o) => (
        <option key={o} value={o}>
          {o}%
        </option>
      ))}
    </select>
  );
}

// The weights' total: green at 100%, red (and scaled to 100%) otherwise.
function WeightTotal({ weights }: { weights: ValuationWeights }) {
  const total = weights.ratio + weights.bestFit + weights.pe + weights.mcapSales;
  return (
    <span className={`vm-total vm-total--${total === 100 ? "ok" : "off"}`} title={total === 100 ? undefined : "Scaled to 100%"}>
      {total}%
    </span>
  );
}

function PriceCell({ price, upside }: { price: number | null; upside: number | null }) {
  return (
    <td className="vm-c">
      <span className="vm-p">{price === null ? "—" : formatLedgerInr(price)}</span>
      {price !== null && <Pct change={upside} />}
    </td>
  );
}

// One Target Price setting: its label with an ⓘ holding the description, then the control.
// `dim`: a setting the current choices don't use (still editable).
function SetRow({ label, note, dim = false, children }: { label: string; note: string; dim?: boolean; children: React.ReactNode }) {
  return (
    <div className={`tp-row${dim ? " is-dim" : ""}`}>
      <span className="tp-row-label">
        {label}
        <InfoTip label={label}>
          <p>{note}</p>
        </InfoTip>
      </span>
      <div className="tp-row-ctl">{children}</div>
    </div>
  );
}

// A number box that saves on blur/Enter; blank saves null. `scale` maps the
// shown value to the stored one (rates: shown in %, stored as a fraction).
/**
 * "Save as default" stores a view for everyone, so only the owner can use
 * it. A visitor's choices still apply on screen until they leave the page.
 */
function SaveAsDefaultButton({ saving, disabled, onClick }: { saving: boolean; disabled?: boolean; onClick: () => void }) {
  const { owner } = useOwnerSession();
  return (
    <button
      type="button"
      className="aa-btn"
      disabled={!owner || disabled || saving}
      onClick={onClick}
      title={owner ? undefined : `${OWNER_ONLY_TITLE} Your choices still apply on screen.`}
    >
      {saving ? "Saving…" : "Save as default"}
    </button>
  );
}

export function SavedNumberInput({
  value,
  onSave,
  ariaLabel,
  decimals = 2,
  scale = 1,
  placeholder,
  muted,
  grouped,
  mine,
}: {
  value: number | null;
  onSave: (v: number | null) => Promise<void>;
  ariaLabel: string;
  decimals?: number;
  scale?: number;
  placeholder?: string;
  muted?: boolean;
  /** Show Indian digit grouping (14,400) until the cell is clicked. */
  grouped?: boolean;
  /** The visitor's own private value is in this cell: marked, with a reset to the owner's value. */
  mine?: PrivateMark;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = value === null ? "" : String(Number((value * scale).toFixed(decimals)));
  const display = grouped && value !== null ? Number(shown).toLocaleString("en-IN", { maximumFractionDigits: decimals }) : shown;
  const commit = async () => {
    if (draft === null) return;
    const text = draft.replace(/,/g, "").trim();
    setDraft(null);
    const next = text === "" ? null : Number(text);
    if (next !== null && !Number.isFinite(next)) {
      toast.error(`${ariaLabel}: not a number`);
      return;
    }
    const stored = next === null ? null : next / scale;
    if (stored === value || (stored !== null && value !== null && Math.abs(stored - value) < 1e-9)) return;
    try {
      await onSave(stored);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    }
  };
  const input = (
    <input
      className={`vm-in${muted && draft === null ? " is-band" : ""}`}
      inputMode="decimal"
      aria-label={mine ? `${ariaLabel} (your private value)` : ariaLabel}
      title={mine ? "Your private value, saved only in this browser. ↺ goes back to the owner's value." : undefined}
      placeholder={placeholder ?? "—"}
      value={draft ?? display}
      onFocus={() => setDraft(shown)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setDraft(null);
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
  if (!mine) return input;
  return (
    <span className="vm-mine">
      {input}
      <button type="button" className="vm-reset" onClick={mine.onReset} aria-label={`${ariaLabel}: back to the owner's value`} title="Back to the owner's value">
        ↺
      </button>
    </span>
  );
}

// ── Valuation Model: the Bear / Base / Bull valuation,
// laid out like the user's reference "Valuation · FY28E" table: one for
// PE (target-year PAT) and one for Mcap / Sales (target-year revenue). Same
// maths as the Fortnightly card (computeValuationBlock), same inputs (the
// latest Fortnightly snapshot, plus amc_valuation_estimate past FY28), so
// at FY28E the three places always agree. The target year moves every
// year label; the two discount rates stay per step (target-year.ts).
type ScenarioKey = (typeof SCENARIO_KEYS)[number];
const SCENARIO_LABEL: Record<ScenarioKey, string> = { bear: "Bear", base: "Base", bull: "Bull" };

function inr0(v: number | null | undefined): string {
  return v == null || !Number.isFinite(v) ? "—" : formatLedgerInr(v);
}

function ScenarioRow({ label, values, className, fmt = inr0 }: { label: string; values: Record<ScenarioKey, number | null>; className?: string; fmt?: (v: number | null) => string }) {
  return (
    <tr className={className}>
      <th scope="row">{label}</th>
      {SCENARIO_KEYS.map((k) => (
        <td key={k}>{fmt(values[k])}</td>
      ))}
    </tr>
  );
}

/** The band between the target → target − 1 → Current steps. One table, not three,
 *  so every step shares the header's columns. */
function GapRow() {
  return (
    <tr className="vs-gap" aria-hidden="true">
      <td colSpan={4} />
    </tr>
  );
}

function UpsideRow({ values }: { values: Record<ScenarioKey, number | null> }) {
  return (
    <tr className="vs-up">
      <th scope="row">Upside</th>
      {SCENARIO_KEYS.map((k) => (
        <td key={k}>
          <Pct change={values[k]} />
        </td>
      ))}
    </tr>
  );
}

/** One value shown across all three columns, editable in Base (the reference layout). */
function SharedInputRow({
  label,
  value,
  editable,
  onSave,
  decimals,
  scale = 1,
  fmt,
  className,
  mine,
}: {
  label: string;
  value: number | null;
  editable: boolean;
  mine?: PrivateMark;
  onSave: (v: number | null) => Promise<void>;
  decimals: number;
  scale?: number;
  fmt: (v: number | null) => string;
  className?: string;
}) {
  return (
    <tr className={className}>
      <th scope="row">{label}</th>
      <td>{fmt(value)}</td>
      <td className={editable ? "vs-in" : undefined}>
        {editable ? <SavedNumberInput value={value} onSave={onSave} ariaLabel={label} decimals={decimals} scale={scale} mine={mine} /> : fmt(value)}
      </td>
      <td>{fmt(value)}</td>
    </tr>
  );
}

// The PE and Mcap / Sales tables side by side: the caption and each row
// are held to the taller of the pair, so a label that wraps on one side
// never pushes the other side's rows out of line. Skipped once the two
// stack (narrow screens).
function AlignedScenarioGrid({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const grid = ref.current;
    if (!grid) return;
    const align = () => {
      const blocks = [...grid.querySelectorAll<HTMLElement>(".vs-block")];
      const rows = blocks.map((b) => [...b.querySelectorAll<HTMLElement>(".vs-cap, tr")]);
      rows.flat().forEach((r) => (r.style.height = ""));
      if (blocks.length !== 2 || rows[0].length !== rows[1].length) return;
      if (Math.abs(blocks[0].offsetTop - blocks[1].offsetTop) > 1) return;
      rows[0].forEach((left, i) => {
        const right = rows[1][i];
        const h = Math.max(left.getBoundingClientRect().height, right.getBoundingClientRect().height);
        left.style.height = right.style.height = `${h}px`;
      });
    };
    align();
    let lastWidth = grid.clientWidth;
    const observer = new ResizeObserver(() => {
      if (grid.clientWidth === lastWidth) return;
      lastWidth = grid.clientWidth;
      align();
    });
    observer.observe(grid);
    return () => observer.disconnect();
  });
  return (
    <div className="vs-grid" ref={ref}>
      {children}
    </div>
  );
}

function ScenarioValuationTable({
  kind,
  amcId,
  slug,
  manual: m,
  cmpInr,
  editable,
  saveField,
  multiples,
  fromBand,
  overrides,
  saveOverride,
  targetFy,
  saveEstimate,
}: {
  kind: "pe" | "mcapSales";
  amcId: number;
  slug: string;
  /** The inputs with the target year's PAT / revenue in the FY28E slots (manualForTargetYear). */
  manual: AmcAnalyticsManual;
  cmpInr: number | null;
  editable: boolean;
  saveField: (field: AmcAnalyticsField, value: number | null) => Promise<void>;
  targetFy: number;
  saveEstimate: (kind: EstimateKind, value: number | null) => Promise<void>;
  /** The multiple each scenario uses (typed, else the chart band at the SD levels), as the Target Price table does. */
  multiples?: Record<ScenarioKey, number | null>;
  /** Which of those came from the band (shown grey, as the placeholder). */
  fromBand?: Record<ScenarioKey, boolean>;
  /**
   * PE only: AMC Analytics' own overrides, shown in the cells and saved to
   * them (shared by everyone) instead of the Fortnightly tab's typed PEs.
   */
  overrides?: Record<ScenarioKey, number | null>;
  saveOverride?: (key: ScenarioKey, value: number | null) => Promise<void>;
}) {
  const isPe = kind === "pe";
  const markOf = usePrivateMark();
  const [t0, t1, t2] = [fyLabel(targetFy), fyLabel(targetFy - 1), fyLabel(targetFy - 2)];
  const earnings = isPe ? m.patFy28eCr : m.revenueFy28eCr;
  const used = {
    targetPeBear: multiples?.bear ?? null,
    targetPeBase: multiples?.base ?? null,
    targetPeBull: multiples?.bull ?? null,
  };
  const v = computeValuationBlock(isPe ? { ...m, ...used } : { ...m, patFy28eCr: m.revenueFy28eCr, ...used }, cmpInr);
  const perShare = earnings !== null && m.noOfSharesCr ? earnings / m.noOfSharesCr : null;
  const multipleFields = isPe
    ? (["targetPeBear", "targetPeBase", "targetPeBull"] as const)
    : (["targetMcapSalesBear", "targetMcapSalesBase", "targetMcapSalesBull"] as const);
  const pctFmt = (x: number | null) => (x === null ? "—" : `${(x * 100).toFixed(1)}%`);
  const sharesFmt = (x: number | null) => (x === null ? "—" : x.toLocaleString("en-IN", { maximumFractionDigits: 2 }));
  const perShareFmt = (x: number | null) => (x === null ? "—" : x.toLocaleString("en-IN", { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
  return (
    <div className="vs-block">
      <p className="vs-cap">
        <b>{isPe ? "PE method" : "Mcap / Sales method"}</b> {isPe ? `${t0}E PAT × target PE` : `${t0}E revenue × Mcap / Sales multiple`} ÷ shares, discounted to today
      </p>
      <table className="vs-t">
        <thead>
          <tr>
            <th scope="col">CMP {cmpInr === null ? "—" : `₹${inr0(cmpInr)}`}</th>
            {SCENARIO_KEYS.map((k) => (
              <th key={k} scope="col" className={`vs-${k}`}>
                {SCENARIO_LABEL[k]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <SharedInputRow
            label={isPe ? `PAT ${t0}E (₹ Cr)` : `Revenue ${t0}E (₹ Cr)`}
            value={earnings}
            editable={editable}
            onSave={(x) => saveEstimate(isPe ? "pat" : "revenue", x)}
            decimals={0}
            fmt={inr0}
            mine={markOf({ kind: "estimate", amcId, fy: targetFy, estimate: isPe ? "pat" : "revenue" })}
          />
          <SharedInputRow
            label="Shares (Cr)"
            value={m.noOfSharesCr}
            editable={editable}
            onSave={(x) => saveField("noOfSharesCr", x)}
            decimals={2}
            fmt={sharesFmt}
            mine={markOf({ kind: "input", amcId, field: "noOfSharesCr" })}
          />
          <ScenarioRow label={isPe ? `EPS ${t0}E (₹)` : `Revenue / share ${t0}E (₹)`} values={{ bear: perShare, base: perShare, bull: perShare }} fmt={perShareFmt} />
          <tr className="vs-mult">
            <th scope="row">{isPe ? "PE (x)" : "Mcap / Sales (x)"}</th>
            {multipleFields.map((f, i) => {
              const key = SCENARIO_KEYS[i];
              const bandValue = fromBand?.[key] ? (multiples?.[key] ?? null) : null;
              const value = isPe ? (overrides?.[key] ?? null) : m[f];
              return (
                <td key={f} className={editable ? "vs-in" : undefined}>
                  {editable ? (
                    <SavedNumberInput
                      value={value}
                      onSave={(x) => (isPe && saveOverride ? saveOverride(key, x) : saveField(f, x))}
                      ariaLabel={`${isPe ? "PE" : "Mcap / Sales"} ${SCENARIO_KEYS[i]}`}
                      decimals={isPe ? 2 : 1}
                      placeholder={bandValue === null ? "—" : bandValue.toFixed(1)}
                      muted={value === null}
                      mine={markOf(isPe ? { kind: "pe", slug, scenario: key } : { kind: "input", amcId, field: f })}
                    />
                  ) : (
                    (value ?? bandValue)?.toFixed(isPe ? 0 : 1) ?? "—"
                  )}
                </td>
              );
            })}
          </tr>
          <ScenarioRow label={`Price Target ${t0}`} values={v.fy28TargetPriceInr} className="vs-strong" />
          <UpsideRow values={v.fy28UpsidePct} />
          <GapRow />
          <SharedInputRow
            label={`Discount % (${t1})`}
            value={m.discountRateFy27Pct}
            editable={editable}
            onSave={(x) => saveField("discountRateFy27Pct", x)}
            decimals={2}
            scale={100}
            fmt={pctFmt}
            mine={markOf({ kind: "input", amcId, field: "discountRateFy27Pct" })}
          />
          <ScenarioRow label={`Target Price ${t1}`} values={v.fy27DiscountedPriceInr} className="vs-strong" />
          <GapRow />
          <SharedInputRow
            label={`Discount % (${t2})`}
            value={m.discountRateFy26Pct}
            editable={editable}
            onSave={(x) => saveField("discountRateFy26Pct", x)}
            decimals={2}
            scale={100}
            fmt={pctFmt}
            mine={markOf({ kind: "input", amcId, field: "discountRateFy26Pct" })}
          />
          <ScenarioRow label={`Target Price Current (${t2})`} values={v.fy26DiscountedPriceInr} className="vs-strong" />
          <UpsideRow values={v.fy26UpsidePct} />
        </tbody>
      </table>
    </div>
  );
}

export function ValuationModelSection({
  slug,
  entry,
  defaults,
  inputs,
  amcOptions,
  onSlugChange,
  cmpInr,
  cmpIsLive,
  fitRange,
}: {
  slug: string;
  entry: AmcStockCorrelationEntry | undefined;
  defaults: StockCorrelationDefaults | undefined;
  /** The AMC's stored inputs (the same figures the Fortnightly tab shows). */
  inputs: AmcAnalyticsInputs | undefined;
  amcOptions: { slug: string; label: string }[];
  onSlugChange: (slug: string) => void;
  /** Today's live price when there is one, else the snapshot's close (see the shell). */
  cmpInr: number | null;
  cmpIsLive: boolean;
  /** Ratio / Regression's period: the PE and Mcap / Sales charts, and the Target Price's Period, follow it (All = the same history). */
  fitRange: RangeOption;
}) {
  const { data: valuation } = useAmcValuation(slug);
  const fitWindow = useMemo(() => fitHistoryWindow(entry), [entry]);
  const [local, setLocal] = useState<Partial<ValuationSettings>>({});
  const [saving, setSaving] = useState(false);
  // The Target Price's Period (one for Ratio and Best fit since 2026-12-01)
  // follows the period above (Ratio / Regression). While that is on its saved
  // setting it shows its own saved period, so the tab opens on exactly what
  // Saturday's report uses; a pick here holds until the period above changes.
  const [periodPick, setPeriodPick] = useState<RangeOption | undefined>(undefined);
  const [pickFor, setPickFor] = useState(fitRange);
  if (pickFor !== fitRange) {
    setPickFor(fitRange);
    setPeriodPick(undefined);
  }
  const savedPeriods = resolveValuationSettings(defaults);
  const onSavedFitRange = fitRange === savedFitView(defaults).range;
  const ratioRange = periodPick ?? (onSavedFitRange ? savedPeriods.ratioRange : fitRange);
  // Best fit's Period, AUM average, today's AUM and Custom AUM follow these (resolveValuationSettings).
  const settings = useMemo(() => resolveValuationSettings(defaults, { ...local, ratioRange }), [defaults, local, ratioRange]);
  const ratioCustomCr = settings.ratioCustomAum[slug] ?? null;
  // SD levels: this AMC's own (if set) or the shared default; the switch picks which one an edit changes.
  const [sdScope, setSdScope] = useState<"amc" | "all">("amc");
  const amcShort = LISTED_AMC_TABS.find((t) => t.slug === slug)?.tab ?? "This AMC";
  const ownSdLevels = settings.sdLevelsByAmc[slug] ?? null;
  const shownSdLevels = sdScope === "amc" ? (ownSdLevels ?? settings.sdLevels) : settings.sdLevels;
  const sdOwnList = LISTED_AMC_TABS.flatMap((t) => (settings.sdLevelsByAmc[t.slug] ? [[t.tab, settings.sdLevelsByAmc[t.slug]] as const] : []));
  const setSdLevels = (patch: Partial<ValuationSdLevels>) =>
    setLocal((s) =>
      sdScope === "amc"
        ? { ...s, sdLevelsByAmc: { ...settings.sdLevelsByAmc, [slug]: { ...shownSdLevels, ...patch } } }
        : { ...s, sdLevels: { ...settings.sdLevels, ...patch } }
    );
  const clearOwnSdLevels = () =>
    setLocal((s) => {
      const rest = { ...settings.sdLevelsByAmc };
      delete rest[slug];
      return { ...s, sdLevelsByAmc: rest };
    });
  // Weights: likewise this AMC's own (if set) or the shared default, with their own switch (2026-12-05).
  const [wScope, setWScope] = useState<"amc" | "all">("amc");
  const ownWeights = settings.weightsByAmc[slug] ?? null;
  const shownWeights = wScope === "amc" ? (ownWeights ?? settings.weights) : settings.weights;
  const wOwnList = LISTED_AMC_TABS.flatMap((t) => (settings.weightsByAmc[t.slug] ? [[t.tab, settings.weightsByAmc[t.slug]] as const] : []));
  const setWeight = (key: keyof ValuationWeights, v: number) =>
    setLocal((s) =>
      wScope === "amc"
        ? { ...s, weightsByAmc: { ...settings.weightsByAmc, [slug]: { ...shownWeights, [key]: v } } }
        : { ...s, weights: { ...settings.weights, [key]: v } }
    );
  const clearOwnWeights = () =>
    setLocal((s) => {
      const rest = { ...settings.weightsByAmc };
      delete rest[slug];
      return { ...s, weightsByAmc: rest };
    });
  const sheetForSlug = inputs && inputs.slug === slug ? inputs : undefined;
  const { data: targetFyData, mutate: mutateTargetFy } = useValuationTargetFy();
  const targetFy = targetFyData?.fiscalYear ?? null;
  // The stored inputs with the target year's PAT and revenue where the
  // valuation maths reads them; at FY28E, the stored inputs as they are.
  const yearManual = useMemo(
    () => (sheetForSlug && targetFy !== null ? manualForTargetYear(sheetForSlug.manual, sheetForSlug.estimates, targetFy) : undefined),
    [sheetForSlug, targetFy]
  );

  // The PE / Mcap-Sales charts' period: follows Ratio / Regression's; a pick
  // on their Valuation range holds until that period changes. The Target
  // Price's PE and Mcap / Sales bands are measured over this same window.
  const [chartPick, setChartPick] = useState<{ range: RangeOption; under: RangeOption } | null>(null);
  const chartRange = chartPick && chartPick.under === fitRange ? chartPick.range : fitRange;
  const bandWindowText = (t: TargetPriceTable) =>
    isFromRange(t.bandWindow.range) ? fromRangeLabel(t.bandWindow.range, fitWindow) : t.bandWindow.capped ? allRangeLabel(fitWindow) : rangeText(t.bandWindow.range);
  // AMC Analytics' own PE multiples (overrides of the PE band), shared by everyone.
  const { data: peData } = usePeOverrides();
  const peOverride = peData?.overrides[slug] ?? null;
  async function savePe(key: ScenarioKey, value: number | null) {
    try {
      await savePeOverride(slug, key, value);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    }
  }

  const table = useMemo(() => {
    if (!entry || !defaults || !yearManual) return null;
    return computeTargetPrices(
      buildTargetPriceInputs({
        entry,
        defaults,
        settings,
        manual: yearManual,
        valuationPoints: valuation?.points ?? [],
        cmpInr,
        bandRange: chartRange,
        peOverride,
      })
    );
  }, [entry, defaults, yearManual, valuation, settings, cmpInr, chartRange, peOverride]);

  // Today's AUM (Ratio and Best fit). Picking Custom starts this AMC's box at the AUM the previous choice gave.
  const pickTodayDays = (v: number) =>
    setLocal((s) => ({
      ...s,
      ratioTodayDays: v,
      ...(v === CUSTOM_AUM_DAYS && ratioCustomCr === null && table?.ratioAumCr != null
        ? { ratioCustomAum: { ...s.ratioCustomAum, [slug]: Math.round(table.ratioAumCr) } }
        : {}),
    }));
  // The figures saved with "Save as default": every AMC's typed one, plus
  // the one on screen for this AMC when it's on Custom (even if untouched).
  const customToSave = (map: Record<string, number>, days: number, shown: number | null | undefined) =>
    days === CUSTOM_AUM_DAYS && map[slug] === undefined && shown != null ? { ...map, [slug]: Math.round(shown) } : map;

  async function saveField(field: AmcAnalyticsField, value: number | null) {
    if (!sheetForSlug) return;
    await saveAmcInput(sheetForSlug.amcId, field, value);
  }

  async function saveEstimate(kind: EstimateKind, value: number | null) {
    if (!sheetForSlug || targetFy === null) return;
    await saveValuationEstimate(sheetForSlug.amcId, targetFy, kind, value);
  }

  // Saved on click like the blue cells: for everyone by the owner, in this browser for anyone else.
  async function pickTargetFy(fy: number) {
    if (fy === targetFy) return;
    try {
      const shared = await saveValuationTargetFy(fy);
      if (shared) await mutateTargetFy({ fiscalYear: fy }, { revalidate: false });
      toast.success(shared ? `Valuation now built on ${fyLabel(fy)}E for everyone` : `Valuation built on ${fyLabel(fy)}E for you (this browser only)`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    }
  }
  const markOf = usePrivateMark();
  const targetFyMark = markOf({ kind: "targetFy" });

  async function saveSettings() {
    if (!defaults) return;
    setSaving(true);
    try {
      const res = await fetch("/api/stock-correlation-defaults", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...defaults,
          valuationRatioDays: settings.ratioTodayDays,
          bestFitAumDays: settings.bestFitAumDays,
          valuationRatioRange: settings.ratioRange,
          valuationRatioHistoryDays: settings.ratioHistoryDays,
          bestFitRange: settings.bestFitRange,
          bestFitMaDays: settings.bestFitMaDays,
          valuationRatioCustomAum: customToSave(settings.ratioCustomAum, settings.ratioTodayDays, table?.ratioAumCr),
          bestFitCustomAum: customToSave(settings.bestFitCustomAum, settings.bestFitAumDays, table?.bestFitAumCr),
          valuationWeights: settings.weights,
          valuationWeightsByAmc: settings.weightsByAmc,
          valuationSdLevels: settings.sdLevels,
          valuationSdLevelsByAmc: settings.sdLevelsByAmc,
          valuationBestFitBasis: settings.bestFitBasis,
          valuationBestFitSdPctByAmc: settings.bestFitSdPctByAmc,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? "Save failed");
      }
      await globalMutate((key) => typeof key === "string" && key.startsWith("/api/amc-stock-correlations"));
      setLocal({});
      toast.success("Saved as the default for everyone");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  const m = yearManual;
  const editable = !!sheetForSlug;
  const currentFy = getFiscalYearAndQuarter(getIstDateString()).fy;
  // Flagged only for an AMC that is otherwise set up (shares entered), so
  // the ones with no valuation inputs at all look as they always have.
  const gaps = m && m.noOfSharesCr !== null ? [m.patFy28eCr === null && ["PAT", "PE"], m.revenueFy28eCr === null && ["revenue", "Mcap / Sales"]].filter((g) => !!g) : [];
  const missing = gaps.length
    ? `${gaps.map((g) => g[0]).join(" and ")} not entered yet for this AMC, so ${gaps.map((g) => g[1]).join(" and ")} ${gaps.length > 1 ? "show" : "shows"} — and ${gaps.length > 1 ? "drop" : "drops"} out of the Target Price average.`
    : "";

  return (
    <>
      <section className="pl-panel vm" aria-label={targetFy === null ? "Valuation" : `Valuation ${fyLabel(targetFy)}E`} style={{ marginBottom: 16 }}>
        <div className="pl-band">
          Valuation ·
          {targetFy !== null && (
            <span className="vs-ty" role="group" aria-label="Target year">
              {targetYearOptions(currentFy, targetFy).map((fy) => (
                <button key={fy} type="button" aria-pressed={fy === targetFy} onClick={() => void pickTargetFy(fy)}>
                  {fyLabel(fy)}E
                </button>
              ))}
              {targetFyMark && (
                <button type="button" className="vs-ty-mine" onClick={targetFyMark.onReset} title="Your own target year (this browser only). Click to go back to the owner's.">
                  yours ↺
                </button>
              )}
            </span>
          )}{" "}
          <span className="pl-band-unit">
            Bear / Base / Bull · income ₹ Cr · targets ₹ per share
          </span>
        </div>
        {!m || targetFy === null ? (
          <p className="aa-note" style={{ padding: 12 }}>
            Loading the valuation inputs…
          </p>
        ) : (
          <>
            {missing && (
              <p className="aa-warn" style={{ paddingTop: 12, paddingBottom: 0 }}>
                {fyLabel(targetFy)}E {missing}
              </p>
            )}
            <AlignedScenarioGrid>
              <ScenarioValuationTable
                kind="pe"
                amcId={sheetForSlug?.amcId ?? -1}
                slug={slug}
                manual={m}
                cmpInr={cmpInr}
                editable={editable}
                saveField={saveField}
                targetFy={targetFy}
                saveEstimate={saveEstimate}
                multiples={table?.peMultiples}
                fromBand={table?.peFromBand}
                overrides={peOverride ?? { bear: null, base: null, bull: null }}
                saveOverride={savePe}
              />
              <ScenarioValuationTable
                kind="mcapSales"
                amcId={sheetForSlug?.amcId ?? -1}
                slug={slug}
                manual={m}
                cmpInr={cmpInr}
                editable={editable}
                saveField={saveField}
                targetFy={targetFy}
                saveEstimate={saveEstimate}
                multiples={table?.mcapSalesMultiples}
                fromBand={table?.mcapSalesFromBand}
              />
            </AlignedScenarioGrid>
          </>
        )}
        <p className="aa-note" style={{ padding: "0 12px 12px" }}>
          Blue cells save straight away (for everyone when the owner is signed in, otherwise only in your browser); the PE multiples are saved as AMC Analytics&apos; own overrides. Grey multiples come from the PE / Mcap /
          Sales chart band ({table ? bandWindowText(table) : "the charts' window"}) at the Target Price SD levels (
          {table ? sdLevelsText(table.sdLevels) : "−1 SD / Mean / +1 SD"}); type to override, clear to go back to the band. Target Price Current is
          the PE / Mcap / Sales row of the Target Price table below. Upsides use today&apos;s price (the last close outside market hours).
        </p>
      </section>

      <div className="aa-reused">
        <ValuationBandCharts
          slug={slug}
          amcOptions={amcOptions}
          onSlugChange={onSlugChange}
          showUpload={false}
          priceSeries={entry?.stockPriceSeries}
          followRange={fitRange}
          allWindow={fitWindow}
          range={chartRange}
          onRangeChange={(v) => setChartPick({ range: v, under: fitRange })}
        />
      </div>

      <section className="pl-panel vm" aria-label="Target price" style={{ marginTop: 16 }}>
        <div className="pl-band">
          Target Price{" "}
          <span className="pl-band-unit">
            ₹ per share · vs {cmpIsLive ? "live price" : "last close"}{" "}
            {cmpInr != null ? `₹${cmpInr.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—"}
          </span>
        </div>
        {!table || !m ? (
          <p className="aa-note" style={{ padding: 12 }}>
            Loading the valuation inputs…
          </p>
        ) : (
          <div className="tp-grid">
            <table className="tp-t">
              <colgroup>
                <col className="tp-col-method" />
                <col className="tp-col-weight" />
                <col />
                <col />
                <col />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">Method</th>
                  <th scope="col" className="tp-wcol">
                    Weight
                  </th>
                  {SCENARIO_KEYS.map((k) => (
                    <th key={k} scope="col">
                      {SCENARIO_LABEL[k]}
                      <small>{sdLevelText(sdLevelOffsets(table.sdLevels)[k])}</small>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {METHOD_KEYS.map((key) => (
                  <tr key={key}>
                    <th scope="row">
                      <span className="tp-m">
                        <b>{METHOD_NAMES[key]}</b>
                        <InfoTip label={METHOD_NAMES[key]}>
                          <InfoLines lines={methodDetails(key, table, settings, targetFy ?? DEFAULT_TARGET_FY, bandWindowText(table))} />
                        </InfoTip>
                        <span className="tp-tag" title={methodTag(key, table, settings)}>
                          {methodTag(key, table, settings)}
                        </span>
                      </span>
                    </th>
                    <td className="tp-wcol">
                      <WeightSelect
                        value={shownWeights[key]}
                        label={`${METHOD_NAMES[key]} weight${wScope === "amc" ? ` (${amcShort})` : " (all AMCs default)"}`}
                        onChange={(v) => setWeight(key, v)}
                      />
                    </td>
                    {SCENARIO_KEYS.map((k) => (
                      <PriceCell key={k} price={table.methods[key][k]} upside={table.upside[key][k]} />
                    ))}
                  </tr>
                ))}
                <tr className="tp-avg">
                  <th scope="row">
                    <span className="tp-m">
                      <b>Weighted average</b>
                      <InfoTip label="Weighted average">
                        <InfoLines
                          lines={[
                            ["Weights used", weightMixText(table)],
                            ["Rule", "A method with no value is left out; the others are scaled up to 100%"],
                          ]}
                        />
                      </InfoTip>
                      {weightsRescaled(table, ownWeights ?? settings.weights) && <span className="tp-tag">rescaled to 100%</span>}
                    </span>
                  </th>
                  <td className="tp-wcol">
                    <WeightTotal weights={shownWeights} />
                  </td>
                  {SCENARIO_KEYS.map((k) => (
                    <PriceCell key={k} price={table.average[k]} upside={table.upside.average[k]} />
                  ))}
                </tr>
              </tbody>
            </table>

            <div className="tp-set" role="group" aria-label="Target Price settings">
              <div className="tp-set-head">Settings</div>
              <p className="tp-grp">SD levels · all methods</p>
              <SetRow label="Apply to" note="Whether a change here sets this AMC's own SD levels, or the default that every AMC without its own levels follows.">
                <div className="vm-seg" role="group" aria-label="SD levels apply to">
                  {(
                    [
                      ["amc", amcShort],
                      ["all", "All AMCs (default)"],
                    ] as const
                  ).map(([v, l]) => (
                    <button key={v} type="button" aria-pressed={sdScope === v} onClick={() => setSdScope(v)}>
                      {l}
                    </button>
                  ))}
                </div>
              </SetRow>
              <SetRow label="Base" note="How many SD from the mean the Base case sits.">
                <SdSelect value={shownSdLevels.base} options={SD_BASE_OPTIONS} text={sdLevelText} onChange={(v) => setSdLevels({ base: v })} label="Base SD level" />
              </SetRow>
              <SetRow label="Bear / Bull" note={`How far Bear and Bull sit either side of Base, in SD. Now: ${sdLevelsText(shownSdLevels)}.`}>
                <SdSelect
                  value={shownSdLevels.spread}
                  options={SD_SPREAD_OPTIONS}
                  text={(v) => `± ${v} SD`}
                  onChange={(v) => setSdLevels({ spread: v })}
                  label="Bear / Bull spread (SD)"
                />
              </SetRow>
              <div className="tp-note">
                <span>
                  {sdScope === "amc"
                    ? ownSdLevels
                      ? `${amcShort}: own levels · default ${sdLevelsText(settings.sdLevels)}`
                      : `${amcShort} follows the default, ${sdLevelsText(settings.sdLevels)}`
                    : `The default for every AMC without its own levels`}
                </span>
                <InfoTip label="SD levels">
                  <p>
                    {sdScope === "amc"
                      ? ownSdLevels
                        ? `${amcShort} has its own levels (${sdLevelsText(ownSdLevels)}); the default is ${sdLevelsText(settings.sdLevels)}. `
                        : `${amcShort} follows the default (${sdLevelsText(settings.sdLevels)}); changing the levels here gives it its own. `
                      : `The default for every AMC without its own levels${
                          sdOwnList.length ? `; own levels: ${sdOwnList.map(([n, l]) => `${n} ${sdLevelsText(l)}`).join(", ")}` : ""
                        }. `}
                    Saved for everyone with Save as default.
                  </p>
                </InfoTip>
                {sdScope === "amc" && ownSdLevels && (
                  <button type="button" className="rounded-md border px-2 py-0.5 text-xs" onClick={clearOwnSdLevels}>
                    Back to default
                  </button>
                )}
              </div>

              <p className="tp-grp">Weights</p>
              <SetRow
                label="Apply to"
                note="Whether a change to the Weight column sets this AMC's own weights, or the default that every AMC without its own weights follows."
              >
                <div className="vm-seg" role="group" aria-label="Weights apply to">
                  {(
                    [
                      ["amc", amcShort],
                      ["all", "All AMCs (default)"],
                    ] as const
                  ).map(([v, l]) => (
                    <button key={v} type="button" aria-pressed={wScope === v} onClick={() => setWScope(v)}>
                      {l}
                    </button>
                  ))}
                </div>
              </SetRow>
              <div className="tp-note">
                <span>
                  {wScope === "amc"
                    ? ownWeights
                      ? `${amcShort}: own weights · default ${weightsText(settings.weights)}`
                      : `${amcShort} follows the default, ${weightsText(settings.weights)}`
                    : ownWeights
                      ? `Editing the default; ${amcShort}'s prices use its own weights, ${weightsText(ownWeights)}`
                      : `The default for every AMC without its own weights`}
                </span>
                <InfoTip label="Weights">
                  <p>
                    Ratio / Best fit / PE / Mcap-Sales, in %.{" "}
                    {wScope === "amc"
                      ? ownWeights
                        ? `${amcShort} has its own weights (${weightsText(ownWeights)}); the default is ${weightsText(settings.weights)}. `
                        : `${amcShort} follows the default (${weightsText(settings.weights)}); changing a weight here gives it its own. `
                      : `The default for every AMC without its own weights${
                          wOwnList.length ? `; own weights: ${wOwnList.map(([n, w]) => `${n} ${weightsText(w)}`).join(", ")}` : ""
                        }. `}
                    Saved for everyone with Save as default.
                  </p>
                </InfoTip>
                {wScope === "amc" && ownWeights && (
                  <button type="button" className="rounded-md border px-2 py-0.5 text-xs" onClick={clearOwnWeights}>
                    Back to default
                  </button>
                )}
              </div>

              <p className="tp-grp">Ratio and Best fit</p>
              <SetRow
                label="Period"
                note="One period for both methods: the window the Ratio's mean and SD are taken over, and the window the Best fit line is fitted on. It starts on the period chosen above (Ratio / Regression); a pick here changes the Target Price only."
              >
                <RangeButtons
                  value={settings.ratioRange}
                  onChange={setPeriodPick}
                  label="Ratio and Best fit period"
                  allLabel={allRangeLabel(fitWindow)}
                  fromLabel={fromRangeLabel(settings.ratioRange, fitWindow)}
                  maxDate={fitWindow?.to}
                />
              </SetRow>
              <SetRow
                label="History AUM avg"
                note="In days. One setting for both methods: the Ratio's mean and SD are built on this AUM average, and the Best fit line is fitted on it."
              >
                <AvgDaysInput
                  value={settings.ratioHistoryDays}
                  onChange={(v) => setLocal((s) => ({ ...s, ratioHistoryDays: v }))}
                  label="History AUM average (days)"
                />
              </SetRow>
              <SetRow
                label="Today's AUM"
                note="The Ratio multiplies its mean ratio by this AUM; Best fit model reads its line at it, the regression target (Model SD uses the line's own latest value). Custom asks for one AUM per AMC, used by both."
              >
                <div className="vm-inline">
                  <DaysSelect value={settings.ratioTodayDays} options={RATIO_TODAY_AUM_OPTIONS} onChange={pickTodayDays} label="Today's AUM" />
                  {settings.ratioTodayDays === CUSTOM_AUM_DAYS && (
                    <CustomAumInput
                      key={slug}
                      value={table.ratioAumCr}
                      onChange={(v) => setLocal((s) => ({ ...s, ratioCustomAum: { ...s.ratioCustomAum, [slug]: v } }))}
                      label="Custom AUM (₹ Cr)"
                    />
                  )}
                </div>
              </SetRow>

              <p className="tp-grp">Best fit</p>
              <SetRow
                label="Bear / Base / Bull from"
                note={`Both use the line fitted on the Period and History AUM avg above, at ${sdLevelsText(table.sdLevels)}. Best fit model: Base is the line read at Today's AUM (the regression target) × (1 + Base level × the SD % below), and Bear / Bull are Base × (1 ∓ spread × that SD %). Model SD: Share price ÷ Model at those levels × today's model value, centred on the ratio's own mean.`}
              >
                <div className="vm-seg" role="group" aria-label="Best fit Bear / Base / Bull from">
                  {(
                    [
                      ["bestFitModel", "Best fit model"],
                      ["modelSd", "Model SD"],
                    ] as const
                  ).map(([v, l]) => (
                    <button key={v} type="button" aria-pressed={settings.bestFitBasis === v} onClick={() => setLocal((s) => ({ ...s, bestFitBasis: v }))}>
                      {l}
                    </button>
                  ))}
                </div>
              </SetRow>
              <SetRow
                label="SD % (1 SD)"
                note={`Best fit model's 1 SD move: the SD of Share price ÷ Best fit over the Period and History AUM avg above${
                  table.bestFitSd?.autoSd != null ? ` (${(table.bestFitSd.autoSd * 100).toFixed(2)}% for ${amcShort})` : ""
                }. Type a % to use your own for ${amcShort}; clear it to go back to the auto value. Save as default keeps it for everyone. Not used on Model SD.`}
                dim={settings.bestFitBasis === "modelSd"}
              >
                <SdPctInput
                  key={slug}
                  typed={settings.bestFitSdPctByAmc[slug] ?? null}
                  autoSd={table.bestFitSd?.autoSd ?? null}
                  onChange={(v) =>
                    setLocal((s) => {
                      const next = { ...settings.bestFitSdPctByAmc };
                      if (v === null) delete next[slug];
                      else next[slug] = v;
                      return { ...s, bestFitSdPctByAmc: next };
                    })
                  }
                  label={`Best fit SD % for ${amcShort}`}
                />
              </SetRow>
              <div className="tp-save">
                <SaveAsDefaultButton saving={saving} onClick={saveSettings} />
                <small>Every setting here is shared, for all AMCs and everyone</small>
              </div>
            </div>
          </div>
        )}
        {table?.bestFitLine && table.bestFitLine.slope < 0 && (
          <p className="aa-warn" style={{ paddingTop: 10 }}>
            The {rangeText(settings.bestFitRange)} best fit line slopes down for this AMC (R² {table.bestFitLine.r2.toFixed(2)}): a weak fit for
            this period, so read its Best fit targets with care.
          </p>
        )}
        <p className="aa-note" style={{ padding: "0 12px 12px" }}>
          PE, Mcap / Sales, PAT, revenue, shares and discount rates are edited in the Valuation tables at the top.
        </p>
      </section>
    </>
  );
}

function DaysSelect({
  value,
  options,
  onChange,
  label,
}: {
  value: number;
  options: readonly { value: number; label: string }[];
  onChange: (v: number) => void;
  label: string;
}) {
  // A saved value outside this list (e.g. an older 15D) still shows.
  const all = options.some((o) => o.value === value) ? options : [...options, { value, label: `${value}D avg` }];
  return (
    <select className="vm-sel" aria-label={label} value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {all.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

// Best fit model's SD %: shows this AMC's typed % when there is one, else the
// auto SD (Share price ÷ Best fit), marked as such. Typing commits on blur /
// Enter, Escape drops the edit; an empty box (or the Auto button) goes back
// to the auto value. Clicking in and out changes nothing (no rounding).
function SdPctInput({
  typed,
  autoSd,
  onChange,
  label,
}: {
  typed: number | null;
  autoSd: number | null;
  onChange: (v: number | null) => void;
  label: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  // Escape's blur runs onBlur from the same render, while `draft` still holds the text -- this skips that commit.
  const cancelled = useRef(false);
  const shown = typed !== null ? typed.toFixed(2) : autoSd !== null ? (autoSd * 100).toFixed(2) : "";
  const commit = () => {
    if (cancelled.current) {
      cancelled.current = false;
      setDraft(null);
      return;
    }
    if (draft === null) return;
    const text = draft.trim().replace(/%$/, "");
    setDraft(null);
    if (text === "") {
      if (typed !== null) onChange(null);
      return;
    }
    const n = Number(text);
    if (!isBestFitSdPct(n)) {
      toast.error(`${label}: type a % above 0 and under 100, e.g. 7.5`);
      return;
    }
    // Re-typing the auto value as shown doesn't turn it into a typed one.
    if (typed === null && autoSd !== null && n.toFixed(2) === (autoSd * 100).toFixed(2)) return;
    if (n !== typed) onChange(n);
  };
  return (
    <span className="vm-inline">
      <input
        className="vm-in"
        inputMode="decimal"
        aria-label={label}
        value={draft ?? shown}
        onFocus={(e) => {
          // A typed value edits at full precision, so leaving the box unchanged never rounds it.
          setDraft(typed !== null ? String(typed) : shown);
          e.currentTarget.select();
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") {
            cancelled.current = true;
            setDraft(null);
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      {typed !== null ? (
        <button type="button" className="rounded-md border px-2 py-0.5 text-xs" onClick={() => onChange(null)}>
          Auto
        </button>
      ) : (
        <small className="aa-note">auto</small>
      )}
    </span>
  );
}

// The Custom choice's ₹ Cr box: Indian grouping until clicked; a figure
// that isn't a positive AUM is refused and the last good one comes back.
function CustomAumInput({ value, onChange, label }: { value: number | null; onChange: (v: number) => void; label: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = value === null ? "" : formatLedgerInr(value);
  const commit = () => {
    if (draft === null) return;
    const next = parseAumInput(draft);
    setDraft(null);
    if (next === null) {
      if (draft.trim() !== "") toast.error(`${label}: type an AUM in ₹ Cr, e.g. 4,80,000`);
      return;
    }
    if (next !== value) onChange(next);
  };
  return (
    <span className="vm-aum">
      <input
        className="vm-in"
        inputMode="decimal"
        aria-label={label}
        value={draft ?? shown}
        onFocus={(e) => {
          setDraft(value === null ? "" : String(Math.round(value)));
          e.currentTarget.select();
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") {
            setDraft(null);
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
    </span>
  );
}

function RangeButtons({
  value,
  onChange,
  label,
  allLabel,
  fromLabel,
  maxDate,
}: {
  value: RangeOption;
  onChange: (v: RangeOption) => void;
  label: string;
  allLabel?: string;
  fromLabel: string;
  maxDate?: string;
}) {
  return (
    <div className="vm-seg" role="group" aria-label={label}>
      {RANGE_OPTIONS.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.value === "all" && allLabel ? allLabel : o.label}
        </button>
      ))}
      <RangeFromButton value={value} onChange={onChange} label={fromLabel} max={maxDate} />
    </div>
  );
}

// A whole number of days, 1–250; checked when you leave the box or press Enter.
function AvgDaysInput({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const n = Number(draft.trim());
    setDraft(null);
    if (!isValuationAvgDays(n)) {
      toast.error(`${label}: a whole number of days from ${MIN_VALUATION_AVG_DAYS} to ${MAX_VALUATION_AVG_DAYS}`);
      return;
    }
    if (n !== value) onChange(n);
  };
  return (
    <input
      className="vm-in"
      inputMode="numeric"
      aria-label={label}
      value={draft ?? String(value)}
      onFocus={() => setDraft(String(value))}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setDraft(null);
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

// One of the Target Price SD settings (Base level or the Bear / Bull spread).
function SdSelect({
  value,
  options,
  text,
  onChange,
  label,
}: {
  value: number;
  options: readonly number[];
  text: (v: number) => string;
  onChange: (v: number) => void;
  label: string;
}) {
  return (
    <select className="vm-sel" aria-label={label} value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {options.map((o) => (
        <option key={o} value={o}>
          {text(o)}
        </option>
      ))}
    </select>
  );
}
