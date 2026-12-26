"use client";

import { useMemo, useState } from "react";
import { useRegisterExport } from "@/components/layout/export-context";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useMarketCapSplit } from "@/hooks/use-market-cap-split";
import {
  MARKET_CAP_BUCKETS,
  sumMarketCapRows,
  type MarketCapBucket,
  type MarketCapValues,
} from "@/lib/aum/market-cap-split";
import { formatReportPeriodLabel, formatShortDateWithYear } from "@/lib/utils/format";
import type { TopNOption } from "@/lib/utils/top-n";
import { FieldBox } from "./field-box";

const LIVE_VALUE = "live";

const BUCKETS: Record<MarketCapBucket, { label: string; color: string }> = {
  large: { label: "Large cap", color: "bg-[#1f4e52] dark:bg-[#2f7378]" },
  mid: { label: "Mid cap", color: "bg-[#4f9a9c] dark:bg-[#5fadaf]" },
  small: { label: "Small cap", color: "bg-[#a9d3d1] dark:bg-[#b9dedc]" },
  goldSilver: { label: "Gold & Silver", color: "bg-[#d4a017]" },
  other: { label: "Cash & other", color: "bg-[#c9ced6] dark:bg-[#6b7280]" },
};

type Unit = "pct" | "cr";
type SortKey = MarketCapBucket | "total";

const formatShare = (valueCr: number, totalCr: number) =>
  totalCr !== 0 ? `${((valueCr / totalCr) * 100).toFixed(1)}%` : "—";
const formatRupees = (valueCr: number) => `₹${Math.round(valueCr).toLocaleString("en-IN")}`;

function MixBar({ totalCr, valuesCr }: { totalCr: number; valuesCr: MarketCapValues }) {
  return (
    <div className="flex h-4 w-full min-w-40 gap-px overflow-hidden rounded-sm">
      {MARKET_CAP_BUCKETS.filter((b) => valuesCr[b] > 0).map((b) => (
        <div
          key={b}
          title={`${BUCKETS[b].label}: ${formatShare(valuesCr[b], totalCr)}, ${formatRupees(valuesCr[b])} cr`}
          className={BUCKETS[b].color}
          style={{ width: `${(valuesCr[b] / totalCr) * 100}%` }}
        />
      ))}
    </div>
  );
}

export function MarketCapSplitTable({ topN }: { topN: TopNOption }) {
  const [selectedPeriod, setSelectedPeriod] = useState<string | null>(null);
  const { data, error, includesGoldSilver } = useMarketCapSplit(selectedPeriod ?? undefined);
  const [unit, setUnit] = useState<Unit>("pct");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean } | null>(null);

  // The Gold & Silver column follows the header toggle.
  const buckets = MARKET_CAP_BUCKETS.filter((b) => b !== "goldSilver" || includesGoldSilver);

  // Which AMCs are shown (largest by AUM) is independent of the column sort,
  // same as the other tables with the shared Top N toggle.
  const topRows = useMemo(() => {
    const ranked = [...(data?.rows ?? [])].sort((a, b) => b.totalCr - a.totalCr);
    return topN === "all" ? ranked : ranked.slice(0, topN);
  }, [data, topN]);
  const total = useMemo(() => sumMarketCapRows(topRows), [topRows]);
  const totalLabel = topN === "all" ? `Total (all ${topRows.length} AMCs)` : `Total (Top ${topN})`;

  const rows = useMemo(() => {
    if (!sort) return topRows;
    const { key, desc } = sort;
    const value = (r: (typeof topRows)[number]) =>
      key === "total" ? r.totalCr : unit === "cr" ? r.valuesCr[key] : r.totalCr !== 0 ? r.valuesCr[key] / r.totalCr : 0;
    return [...topRows].sort((a, b) => (desc ? value(b) - value(a) : value(a) - value(b)));
  }, [topRows, sort, unit]);

  function toggleSort(key: SortKey) {
    setSort((s) => (s?.key !== key ? { key, desc: true } : s.desc ? { key, desc: false } : null));
  }

  useRegisterExport(() => {
    if (!data) return null;
    const toRecord = (name: string, r: { totalCr: number; valuesCr: MarketCapValues }) => {
      const record: Record<string, string | number | null> = { AMC: name, "Equity AUM (cr)": r.totalCr };
      for (const b of buckets) {
        record[`${BUCKETS[b].label} (%)`] = r.totalCr !== 0 ? (r.valuesCr[b] / r.totalCr) * 100 : null;
        record[`${BUCKETS[b].label} (cr)`] = r.valuesCr[b];
      }
      return record;
    };
    return {
      fileName: `market-cap-split-${data.period ?? `live-${data.priceAsOfDate}`}`,
      sheetName: "Market Cap Split",
      rows: [toRecord(totalLabel, total), ...rows.map((r) => toRecord(r.overviewName, r))],
    };
  });

  if (error && !data) {
    return <p className="text-center text-muted-foreground">Failed to load the market-cap split: {error.message}</p>;
  }
  if (!data) return <Skeleton className="h-96 w-full rounded-xl" />;

  const cell = (valueCr: number, totalCr: number) => {
    if (valueCr === 0) return <span className="text-muted-foreground">—</span>;
    return unit === "pct" ? formatShare(valueCr, totalCr) : formatRupees(valueCr);
  };
  const sortArrow = (key: SortKey) => (sort?.key === key ? (sort.desc ? " ↓" : " ↑") : "");

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="max-w-3xl text-sm text-muted-foreground">
          {data.period === null
            ? `Live equity AUM at ${formatShortDateWithYear(data.priceAsOfDate)} prices, on ${formatReportPeriodLabel(data.holdingsPeriod)} holdings, without estimated flows. `
            : `Reported equity AUM at the end of ${formatReportPeriodLabel(data.period)}. `}
          {includesGoldSilver && "Gold & Silver follows the Incl. Gold/Silver AUM button at the top. "}
          {"Cash & other is cash, debt, foreign shares, REITs and new listings without a market-cap label."}
        </p>
        <div className="flex flex-wrap items-end gap-2.5">
          <FieldBox label="AUM as of">
            <select
              aria-label="AUM as of"
              value={selectedPeriod ?? LIVE_VALUE}
              onChange={(e) => setSelectedPeriod(e.target.value === LIVE_VALUE ? null : e.target.value)}
              className="w-full min-w-0 rounded-md border bg-background px-2 py-1 text-sm hover:border-foreground/40 focus:outline-none focus:ring-1 focus:ring-foreground/40"
            >
              <option value={LIVE_VALUE}>Live</option>
              {[...data.availableReportPeriods].sort().reverse().map((p) => (
                <option key={p} value={p}>
                  {formatReportPeriodLabel(p)}
                </option>
              ))}
            </select>
          </FieldBox>
          <div className="flex items-center gap-1 text-sm">
            <span className="text-muted-foreground">Show in:</span>
            {(["pct", "cr"] as const).map((u) => (
              <button
                key={u}
                type="button"
                aria-pressed={unit === u}
                onClick={() => setUnit(u)}
                className={`rounded-md px-2 py-1 ${
                  unit === u ? "bg-[var(--toolbar-accent)] text-white" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {u === "pct" ? "%" : "₹ cr"}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="overflow-x-auto rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="sticky left-0 z-10 bg-card">AMC</TableHead>
              <TableHead className="text-right">
                <button type="button" onClick={() => toggleSort("total")} className="whitespace-nowrap hover:text-foreground">
                  Equity AUM (cr){sortArrow("total")}
                </button>
              </TableHead>
              {buckets.map((b) => (
                <TableHead key={b} className="text-right">
                  <button type="button" onClick={() => toggleSort(b)} className="whitespace-nowrap hover:text-foreground">
                    <span className={`mr-1.5 inline-block size-2.5 rounded-xs ${BUCKETS[b].color}`} />
                    {BUCKETS[b].label}
                    {sortArrow(b)}
                  </button>
                </TableHead>
              ))}
              <TableHead className="w-1/3">Mix, % of equity AUM</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow className="bg-muted font-semibold hover:bg-muted">
              <TableCell className="sticky left-0 z-10 bg-muted">{totalLabel}</TableCell>
              <TableCell className="text-right tabular-nums">{formatRupees(total.totalCr)}</TableCell>
              {buckets.map((b) => (
                <TableCell key={b} className="text-right tabular-nums">
                  {cell(total.valuesCr[b], total.totalCr)}
                </TableCell>
              ))}
              <TableCell>
                <MixBar {...total} />
              </TableCell>
            </TableRow>
            {rows.map((r) => (
              <TableRow key={r.amcId}>
                <TableCell className="sticky left-0 z-10 bg-card font-serif font-medium">{r.overviewName}</TableCell>
                <TableCell className="text-right tabular-nums">{formatRupees(r.totalCr)}</TableCell>
                {buckets.map((b) => (
                  <TableCell key={b} className={`text-right tabular-nums ${b === "other" ? "text-muted-foreground" : ""}`}>
                    {cell(r.valuesCr[b], r.totalCr)}
                  </TableCell>
                ))}
                <TableCell>
                  <MixBar totalCr={r.totalCr} valuesCr={r.valuesCr} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
