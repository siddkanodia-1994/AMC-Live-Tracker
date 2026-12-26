"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useAmcGoldSilver } from "@/hooks/use-amc-gold-silver";
import { useLiveAumDetail, type AmcDetailResponse } from "@/hooks/use-live-aum-detail";
import { useFlowEstimateDisplay } from "@/components/layout/flow-estimate-context";
import { AumDeltaBadge } from "./aum-delta-badge";
import { AmcSwitcher } from "./amc-switcher";
import { AumTrendChart } from "./aum-trend-chart";
import { CompareAmcsPanel } from "./compare-amcs-panel";
import { HoldingsTable } from "./holdings-table";
import { PeriodComparisonTable } from "./period-comparison-table";
import { SectorBreakdown } from "./sector-breakdown";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RelativeTime } from "@/components/ui/relative-time";
import { formatCr, formatDeltaCr, formatPct, formatShortDate } from "@/lib/utils/format";
import { blendAmc, blendHistory } from "@/lib/aum/gold-silver-blend";
import type { AumHistoryPoint, AmcStockPricePoint, AmcSwitcherEntry } from "@/lib/aum/history";

const dateInputClass =
  "w-full min-w-0 rounded-md border bg-background px-2 py-1 text-sm hover:border-foreground/40 focus:outline-none focus:ring-1 focus:ring-foreground/40";

export function AmcDetailView({
  slug,
  initialData,
  history,
  stockPriceSeries,
  stockLabel,
  switcherAmcs,
}: {
  slug: string;
  initialData?: AmcDetailResponse;
  history: AumHistoryPoint[];
  // Only set for the ~7 AMCs whose own asset-management business is a
  // separately-listed stock -- undefined for everyone else, so the chart
  // renders no toggle at all in that case.
  stockPriceSeries?: AmcStockPricePoint[];
  stockLabel?: string;
  switcherAmcs: AmcSwitcherEntry[];
}) {
  // null = live mode; a date = the whole page (cards + Holdings table, and
  // Sector Allocation for free since it derives from the same holdings
  // array) reprices to that historical day's holdings/closes -- same
  // asOfDate pattern the Overview page already uses. Period Comparison is a
  // report-period concept, not a daily one, and fetches its own data
  // independently, so it's naturally unaffected either way.
  const [asOfDate, setAsOfDate] = useState<string | null>(null);
  const { data, error, isLoading } = useLiveAumDetail(slug, initialData, asOfDate ?? undefined);
  const { includeFlowEstimate } = useFlowEstimateDisplay();
  const goldSilver = useAmcGoldSilver(slug, data?.amc.amcId, history[0]?.date);
  // An AMC with no Gold/Silver scheme gets an empty series: nothing to add or label.
  const goldSilverSeries = goldSilver.series?.length ? goldSilver.series : undefined;
  const chartHistory = useMemo(
    () => (goldSilverSeries ? blendHistory(history, goldSilverSeries) : history),
    [history, goldSilverSeries]
  );

  if (error && !data) {
    return (
      <p className="text-center text-muted-foreground">Failed to load this AMC: {error.message}</p>
    );
  }

  if (isLoading && !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
    );
  }

  if (!data) return null;

  const { amc: equityAmc, holdings } = data;
  // Historical views don't carry their previous day's date, so fall back to
  // the last history date before the one being shown.
  const previousDate =
    equityAmc.previousDaySnapshotDate ?? history.findLast((p) => p.date < data.priceAsOfDate)?.date ?? null;
  const blended = goldSilverSeries ? blendAmc(equityAmc, goldSilverSeries, data.priceAsOfDate, previousDate) : null;
  const amc = blended?.amc ?? equityAmc;
  // flowAdjustedLiveAumCr is only ever populated in live mode (null in
  // historical/as-of views, see amc-as-of.ts), so asOfDate alone is enough
  // to gate this -- no need to also re-check it against amc.flowAdjustedLiveAumCr.
  const showFlowAdjusted = includeFlowEstimate && !asOfDate && amc.flowAdjustedLiveAumCr !== null;
  const liveSubtext = [
    blended && `Incl. Gold/Silver ${formatCr(blended.liveGoldSilverCr)}`,
    showFlowAdjusted && "Incl. Est. Flow",
  ]
    .filter(Boolean)
    .join(" · ");
  const reportedBaseLabel = blended ? "of equity reported AUM" : "of reported AUM";
  const displayLiveAumCr = showFlowAdjusted ? amc.flowAdjustedLiveAumCr! : amc.liveAumCr;

  return (
    <div className="amc-detail-darker-text space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold">{amc.overviewName}</h1>
            <AmcSwitcher amcs={switcherAmcs} currentSlug={slug} />
          </div>
          <p className="text-sm text-muted-foreground">
            {data.pricesAreLive ? (
              <>
                Updated <RelativeTime iso={data.computedAt} />
              </>
            ) : (
              `Prices as of ${formatShortDate(data.priceAsOfDate)} close`
            )}{" "}
            · Report period {amc.reportPeriod}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label htmlFor="amc-as-of-date" className="text-xs text-muted-foreground">
              View as of
            </label>
            <input
              id="amc-as-of-date"
              type="date"
              value={asOfDate ?? ""}
              min={data.minSnapshotDate ?? undefined}
              max={data.maxSnapshotDate ?? undefined}
              onChange={(e) => setAsOfDate(e.target.value || null)}
              className={dateInputClass}
            />
            {asOfDate && (
              <button
                type="button"
                onClick={() => setAsOfDate(null)}
                className="text-xs text-muted-foreground underline hover:text-foreground"
              >
                Back to live
              </button>
            )}
          </div>
          <AumDeltaBadge deltaCr={amc.deltaCr} deltaPct={amc.deltaPct} />
        </div>
      </div>
      {asOfDate && (
        <p className="text-xs text-muted-foreground">
          Historical view — Avg AUM and Est. Net Flow apply only to live data
        </p>
      )}

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-7">
        <Stat
          label="Live AUM"
          value={formatCr(displayLiveAumCr)}
          badge={<AumDeltaBadge deltaCr={amc.deltaCr} deltaPct={amc.deltaPct} />}
          subtext={liveSubtext || undefined}
        />
        <Stat
          label="Daily % Change"
          value={amc.previousDayLiveAumCr !== null ? formatDeltaCr(amc.liveAumCr - amc.previousDayLiveAumCr) : "—"}
          badge={
            amc.oneDayChangePct !== null ? (
              <AumDeltaBadge
                deltaCr={amc.liveAumCr - (amc.previousDayLiveAumCr ?? amc.liveAumCr)}
                deltaPct={amc.oneDayChangePct}
              />
            ) : undefined
          }
          subtext={
            amc.previousDayLiveAumCr !== null
              ? `vs yesterday's close (${formatCr(amc.previousDayLiveAumCr)})`
              : "No prior-day data yet"
          }
        />
        <Stat
          label="Reported AUM"
          value={formatCr(amc.reportedAumCr)}
          subtext={blended ? `Incl. Gold/Silver ${formatCr(blended.reportedGoldSilverCr)}` : undefined}
        />
        <Stat
          label="Cash and cash equivalent"
          value={formatCr(amc.cashEquivalentCr)}
          subtext={equityAmc.reportedAumCr !== 0 ? `${formatPct(amc.cashEquivalentCr / equityAmc.reportedAumCr)} ${reportedBaseLabel}` : undefined}
        />
        <Stat
          label="Bank Debt & Repo"
          value={formatCr(amc.bankDebtRepoCr)}
          subtext={equityAmc.reportedAumCr !== 0 ? `${formatPct(amc.bankDebtRepoCr / equityAmc.reportedAumCr)} ${reportedBaseLabel}` : undefined}
        />
        <Stat label="Holdings" value={`${amc.holdingsCount}${amc.stalePricedCount > 0 ? ` (${amc.stalePricedCount} stale)` : ""}`} />
        <Stat
          label="Est. Net Flow"
          value={amc.netFlowCr !== null ? formatDeltaCr(amc.netFlowCr) : "—"}
          badge={
            amc.netFlowCr !== null && amc.netFlowPct !== null ? (
              <>
                <AumDeltaBadge deltaCr={amc.netFlowCr} deltaPct={amc.netFlowPct} />
                {amc.netFlowIsManual && (
                  <span
                    className="rounded-sm border px-1 text-[9px] font-semibold uppercase text-muted-foreground"
                    title="Manually entered -- overrides the calculated estimate. Edit it from the Equity AUM Growth tab."
                  >
                    Manual
                  </span>
                )}
              </>
            ) : undefined
          }
          subtext={
            amc.netFlowCr !== null
              ? `% of ${amc.netFlowPriorPeriod} reported AUM (${formatCr(amc.netFlowPriorPeriodReportedAumCr ?? 0)})`
              : "No prior-period baseline yet"
          }
          title="Reported AUM minus what AUM would be if the prior period's holdings had simply been repriced through this month-end (no trading), divided by the prior period's reported AUM. Conflates investor subscriptions/redemptions with the manager's own buying/selling — an approximation, not a pure flows figure. Same denominator as the AUM Growth tab's Net Flow %."
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>AUM Trend</CardTitle>
        </CardHeader>
        <CardContent>
          {goldSilver.isLoading && <p className="text-xs text-muted-foreground">Adding Gold/Silver AUM…</p>}
          {goldSilver.failed && (
            <p className="text-xs text-red-600 dark:text-red-400">Gold/Silver AUM could not be loaded. Showing equity only.</p>
          )}
          <AumTrendChart
            data={chartHistory}
            stockPriceSeries={stockPriceSeries}
            stockLabel={stockLabel}
            aumNote={goldSilverSeries ? "incl. Gold/Silver" : undefined}
          />
        </CardContent>
      </Card>

      <Tabs defaultValue="holdings">
        <TabsList>
          <TabsTrigger value="holdings">Holdings</TabsTrigger>
          <TabsTrigger value="sectors">Sector Allocation</TabsTrigger>
          <TabsTrigger value="comparison">Period Comparison</TabsTrigger>
          <TabsTrigger value="compare-amcs">Compare AMCs</TabsTrigger>
        </TabsList>
        <TabsContent value="holdings">
          {/* Full-bleed: this table has too many columns to fit inside the
              page's max-w-6xl reading width, so it breaks out to the full
              viewport width regardless of nesting, while the cards/chart
              above stay at the normal reading width. */}
          <div className="relative left-1/2 right-1/2 -mx-[50vw] w-screen">
            <div className="mx-auto max-w-[1800px] px-4 sm:px-6">
              <HoldingsTable holdings={holdings} reportPeriod={amc.reportPeriod} />
            </div>
          </div>
        </TabsContent>
        <TabsContent value="sectors">
          <SectorBreakdown holdings={holdings} />
        </TabsContent>
        <TabsContent value="comparison">
          <div className="relative left-1/2 right-1/2 -mx-[50vw] w-screen">
            <div className="mx-auto max-w-[1800px] px-4 sm:px-6">
              <PeriodComparisonTable slug={slug} />
            </div>
          </div>
        </TabsContent>
        <TabsContent value="compare-amcs">
          <div className="relative left-1/2 right-1/2 -mx-[50vw] w-screen">
            <div className="mx-auto max-w-[1800px] px-4 sm:px-6">
              <CompareAmcsPanel anchorSlug={slug} switcherAmcs={switcherAmcs} />
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Stat({
  label,
  value,
  badge,
  subtext,
  title,
}: {
  label: string;
  value: string;
  badge?: ReactNode;
  subtext?: string;
  title?: string;
}) {
  return (
    <div className="rounded-lg border bg-card p-3" title={title}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <div className="text-lg font-semibold tabular-nums whitespace-nowrap">{value}</div>
        {badge}
      </div>
      {subtext && <div className="text-xs text-muted-foreground">{subtext}</div>}
    </div>
  );
}
