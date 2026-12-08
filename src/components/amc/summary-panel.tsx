"use client";

import { Fragment, useMemo, useState } from "react";
import type { Worksheet, Workbook } from "exceljs";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useFlowEstimateDisplay } from "@/components/layout/flow-estimate-context";
import { FlowTag } from "./header-stat";
import { useLiveAum } from "@/hooks/use-live-aum";
import type { AmcStockCorrelationEntry } from "@/lib/amc-stock/correlation-summary";
import { subtractMonths } from "@/lib/aum/date-range";
import type { MonthlyFlowPoint } from "@/lib/aum/industry-flows";
import { computeFlowsViewData, type FlowPeriodRow } from "@/lib/aum/flows-view";
import { computeSummaryViewData, type AumMode, type FlowAdjustment, type SummaryViewData } from "@/lib/aum/summary-view";
import { formatPct, formatShortDateWithYear } from "@/lib/utils/format";
import { getIstDateString } from "@/lib/utils/date";

const amcSelectClass =
  "w-56 rounded-md border bg-background px-2 py-1 text-xs hover:border-foreground/40 focus:outline-none focus:ring-1 focus:ring-foreground/40";

const segmentActive = "rounded-md bg-foreground px-2 py-1 text-xs text-background";
const segmentInactive = "rounded-md border px-2 py-1 text-xs text-muted-foreground hover:text-foreground";

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatRangeDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTH_SHORT[m - 1]} ${y}`;
}

function RangeSub({ range }: { range?: [string | null, string | null] }) {
  if (!range || !range[0] || !range[1]) return null;
  const text =
    range[0] === range[1] ? formatRangeDate(range[0]) : `${formatRangeDate(range[0])} – ${formatRangeDate(range[1])}`;
  return <div className="text-[10.5px] font-normal text-muted-foreground/70">{text}</div>;
}

// Whole crores, no decimals -- scoped to just this tab (per user request),
// NOT the shared formatCr() used everywhere else in the app (Holdings,
// Overview cards, Compare AMCs, etc. all keep their own 2-decimal display).
function formatCrRounded(valueCr: number): string {
  return `₹${Math.round(valueCr).toLocaleString("en-IN")} cr`;
}

function ValCell({ value, italic = false }: { value: number | null; italic?: boolean }) {
  return (
    <TableCell className={`text-right tabular-nums ${italic ? "italic text-muted-foreground" : ""}`}>
      {value === null ? "—" : formatCrRounded(value)}
    </TableCell>
  );
}

// Cell-fill coloring matching the uploaded Excel template exactly in light
// mode (#C6EFCE/#006100 positive, #FFC7CE/#9C0006 negative); dark mode uses
// an adapted darker/desaturated palette instead of those same pastels
// (which would look blown-out against a dark background) -- confirmed via
// an Artifact preview (light = exact Excel colors, dark = adapted) before
// building. Applies uniformly everywhere PctCell is used (every block,
// including the weekday-seasonality table), since it's the one shared cell
// renderer for every percentage column in this tab.
function PctCell({ value }: { value?: number | null }) {
  if (value === undefined) return <TableCell className="text-right tabular-nums" />;
  if (value === null) {
    return <TableCell className="text-right tabular-nums text-muted-foreground">{"—"}</TableCell>;
  }
  const positive = value >= 0;
  return (
    <TableCell
      className={`text-right tabular-nums font-semibold ${
        positive
          ? "bg-[#C6EFCE] text-[#006100] dark:bg-[#0d3b2b] dark:text-[#6ee7b7]"
          : "bg-[#FFC7CE] text-[#9C0006] dark:bg-[#4c1113] dark:text-[#fca5a5]"
      }`}
    >
      {formatPct(value, { alwaysSign: true })}
    </TableCell>
  );
}

// A banner "section header" row living INSIDE a <TableBody> (not a separate
// <TableHeader>) -- a <table> may only have one real <thead>, and the whole
// point here is for Financial Year/Quarter/Month/Trading-window to share ONE
// <table> (one column-width model) so their Val columns land in the same
// horizontal position, which a separate <table> per block can't guarantee.
function BannerRow({ cols }: { cols: [string, string, string, string] }) {
  return (
    <TableRow className="bg-foreground hover:bg-foreground">
      {cols.map((c, i) => (
        <TableCell key={i} className={`font-semibold text-background ${i === 0 ? "" : "text-right"}`}>
          {c}
        </TableCell>
      ))}
    </TableRow>
  );
}

// Same two-row shape as the Flows panel's own FlowGroupBanner (title row,
// then a column-label row) instead of BannerRow's single combined row --
// so the left panel's own banners are the same height as the right panel's,
// keeping Financial Year/Quarter/Month banners on the same horizontal line
// across both panels (confirmed via direct pixel measurement; BannerRow
// itself is kept for the unrelated Weekday table, which was never meant to
// align row-for-row with this panel).
function TwoRowBanner({ title, col1, col2, col3 }: { title: string; col1: string; col2: string; col3: string }) {
  return (
    <>
      <TableRow className="bg-foreground hover:bg-foreground">
        <TableCell colSpan={4} className="font-semibold text-background">
          {title}
        </TableCell>
      </TableRow>
      <TableRow className="hover:bg-transparent">
        <TableCell />
        <TableCell className="text-right text-[10.5px] font-semibold uppercase text-muted-foreground">{col1}</TableCell>
        <TableCell className="text-right text-[10.5px] font-semibold uppercase text-muted-foreground">{col2}</TableCell>
        <TableCell className="text-right text-[10.5px] font-semibold uppercase text-muted-foreground">{col3}</TableCell>
      </TableRow>
    </>
  );
}

// A blank row matching a real data row's height exactly (same two-line
// label + range-subtext markup, just invisible) rather than a hardcoded
// pixel value -- used to pad the Financial Year and Month blocks on the
// left up to the right panel's own row count (3 and 5 rows respectively),
// so every later banner stays aligned too. Confirmed: a pure visual
// spacer, not new data.
function SpacerRow() {
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell className="font-medium">
        <span className="invisible">spacer</span>
        <div className="invisible text-[10.5px] font-normal">spacer</div>
      </TableCell>
      <TableCell />
      <TableCell />
      <TableCell />
    </TableRow>
  );
}

const CR_FORMAT = '"₹"#,##0" cr"'; // whole crores, no decimals -- matches the web UI's own rounding
const PCT_FORMAT = "0.00%";

// Exact colors from the user's own uploaded reference template.
const POS_FILL = "FFC6EFCE";
const POS_FONT = "FF006100";
const NEG_FILL = "FFFFC7CE";
const NEG_FONT = "FF9C0006";
const BANNER_FILL = "FF000000";
const BANNER_FONT = "FFFFFFFF";

function formatRangeForExport(range?: [string | null, string | null]): string | null {
  if (!range || !range[0] || !range[1]) return null;
  return range[0] === range[1] ? formatRangeDate(range[0]) : `${formatRangeDate(range[0])} - ${formatRangeDate(range[1])}`;
}

function setLabelCell(ws: Worksheet, addr: string, value: string | null | undefined): void {
  if (value === null || value === undefined) return;
  ws.getCell(addr).value = value;
}

function setValCell(ws: Worksheet, addr: string, value: number | null): void {
  if (value === null) return;
  const cell = ws.getCell(addr);
  cell.value = value;
  cell.numFmt = CR_FORMAT;
}

// Fill + font color baked in from the value's already-known sign -- a
// static snapshot (matching the "static values, not live formulas"
// decision), not a live Excel conditional-formatting rule.
function setPctCell(ws: Worksheet, addr: string, value: number | null | undefined): void {
  if (value === null || value === undefined) return;
  const cell = ws.getCell(addr);
  cell.value = value;
  cell.numFmt = PCT_FORMAT;
  const positive = value >= 0;
  cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: positive ? POS_FILL : NEG_FILL } };
  cell.font = { color: { argb: positive ? POS_FONT : NEG_FONT } };
}

function setBannerCell(ws: Worksheet, addr: string, value: string): void {
  const cell = ws.getCell(addr);
  cell.value = value;
  cell.font = { bold: true, color: { argb: BANNER_FONT } };
  cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BANNER_FILL } };
}

// One AMC's full Summary view (currently-selected AUM mode only), written
// directly into a new worksheet on the given ExcelJS workbook. Static
// values, no live formulas -- fiscal-quarter/weekday-occurrence math
// doesn't translate cleanly to spreadsheet formulas, and the original
// reference template itself has none either. Uses ExcelJS (not this app's
// usual `xlsx`/SheetJS, see Stock Correlation's own export) specifically
// because SheetJS's free build silently drops cell fill/font styling --
// confirmed by inspecting its own raw OOXML output -- while ExcelJS writes
// real colors for free. Layout mirrors the on-screen blocks exactly: left
// stack (Financial Year / Quarter / Month / Trading-window, A-E) and the
// weekday-seasonality block to the right (G-J) -- one extra "Period" column
// vs. the live UI's own date-range subtext, since Excel has no sub-cell text.
function buildSummaryWorksheet(workbook: Workbook, entry: AmcStockCorrelationEntry, mode: AumMode): void {
  const ws = workbook.addWorksheet(entry.overviewName.slice(0, 31));
  ws.columns = [
    { width: 26 }, { width: 22 }, { width: 16 }, { width: 11 }, { width: 11 },
    { width: 2 }, { width: 26 }, { width: 16 }, { width: 11 }, { width: 11 },
  ];
  const data = computeSummaryViewData(entry.aumHistory, mode, getIstDateString());

  let row = 1;
  const writeLeftBlock = (
    headerCols: [string, string, string, string],
    rows: {
      label: string;
      range?: [string | null, string | null];
      valCr: number | null;
      change1?: number | null;
      change2?: number | null;
    }[]
  ) => {
    setBannerCell(ws, `A${row}`, headerCols[0]);
    setBannerCell(ws, `B${row}`, "Period");
    setBannerCell(ws, `C${row}`, headerCols[1]);
    setBannerCell(ws, `D${row}`, headerCols[2]);
    setBannerCell(ws, `E${row}`, headerCols[3]);
    row++;
    for (const r of rows) {
      setLabelCell(ws, `A${row}`, r.label);
      setLabelCell(ws, `B${row}`, formatRangeForExport(r.range));
      setValCell(ws, `C${row}`, r.valCr);
      setPctCell(ws, `D${row}`, r.change1 ?? null);
      setPctCell(ws, `E${row}`, r.change2 ?? null);
      row++;
    }
    row++; // blank spacer row between blocks
  };

  writeLeftBlock(
    ["Financial Year", "Total", "", "YoY"],
    data.financialYear.map((r) => ({ label: r.label, range: r.range, valCr: r.valCr, change2: r.yoyPct }))
  );
  writeLeftBlock(
    ["Quarter>>", "Val (In Cr)", "QoQ", "YoY"],
    data.quarter.map((r) => ({ label: r.label, range: r.range, valCr: r.valCr, change1: r.qoqPct, change2: r.yoyPct }))
  );
  writeLeftBlock(
    ["Month>>", "Val (In Cr)", "MoM", "Mo 6M"],
    data.month.map((r) => ({ label: r.label, range: r.range, valCr: r.valCr, change1: r.momPct, change2: r.mo6mPct }))
  );
  writeLeftBlock(
    ["Week>>", "Val (In Cr)", "WoW", "Wo 10W"],
    data.tradingWindow.map((r) => ({ label: r.label, range: r.range, valCr: r.valCr, change1: r.wowPct, change2: r.wo10wPct }))
  );

  let wRow = 1;
  setBannerCell(ws, `G${wRow}`, "Week>>");
  setBannerCell(ws, `H${wRow}`, "Val (In Cr)");
  setBannerCell(ws, `I${wRow}`, "Do 3D");
  setBannerCell(ws, `J${wRow}`, "Do 10D");
  wRow++;
  for (const section of data.weekdays) {
    setLabelCell(ws, `G${wRow}`, section.weekday);
    setValCell(ws, `H${wRow}`, section.top.valCr);
    setPctCell(ws, `I${wRow}`, section.top.do3dPct);
    setPctCell(ws, `J${wRow}`, section.top.do10dPct);
    wRow++;
    setLabelCell(ws, `G${wRow}`, `Average of Last 3 ${section.weekday}s`);
    setValCell(ws, `H${wRow}`, section.avg3Cr);
    wRow++;
    setLabelCell(ws, `G${wRow}`, `Average of Last 10 ${section.weekday}s`);
    setValCell(ws, `H${wRow}`, section.avg10Cr);
    wRow++;
  }
}

// ExcelJS has no browser writeFile helper (unlike SheetJS's writeFileXLSX)
// -- write to an in-memory buffer, wrap it in a Blob, and trigger the save
// via a throwaway <a download> link, same technique used anywhere else a
// client-side blob needs to become a user-facing file download.
function saveWorkbookBuffer(buffer: ArrayBuffer | Uint8Array, filename: string): void {
  const blob = new Blob([buffer as BlobPart], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// All 8 AMCs' Financial Year + Quarter blocks, transposed into columns so
// AMCs can be compared side by side -- Month/Trading-window/Weekday blocks
// are deliberately out of scope here (per the request). Pure rendering: the
// exact same computeSummaryViewData already powering the per-AMC view above,
// just called once per AMC instead of once for the dropdown's selection.
type MatrixSortKey =
  | "name"
  | "fy0Total"
  | "fy0Yoy"
  | "fy1Total"
  | "q0Val"
  | "q0Qoq"
  | "q0Yoy"
  | "q1Val"
  | "q1Qoq"
  | "q1Yoy"
  | "q2Val"
  | "q3Val"
  | "q4Val";

const MATRIX_DEFAULT_SORT_KEY: MatrixSortKey = "q0Val";

interface MatrixRow {
  slug: string;
  overviewName: string;
  data: SummaryViewData;
}

function getMatrixSortValue(row: MatrixRow, key: MatrixSortKey): number | string | null {
  const [fy0, fy1] = row.data.financialYear;
  const [q0, q1, q2, q3, q4] = row.data.quarter;
  switch (key) {
    case "name":
      return row.overviewName;
    case "fy0Total":
      return fy0?.valCr ?? null;
    case "fy0Yoy":
      return fy0?.yoyPct ?? null;
    case "fy1Total":
      return fy1?.valCr ?? null;
    case "q0Val":
      return q0?.valCr ?? null;
    case "q0Qoq":
      return q0?.qoqPct ?? null;
    case "q0Yoy":
      return q0?.yoyPct ?? null;
    case "q1Val":
      return q1?.valCr ?? null;
    case "q1Qoq":
      return q1?.qoqPct ?? null;
    case "q1Yoy":
      return q1?.yoyPct ?? null;
    case "q2Val":
      return q2?.valCr ?? null;
    case "q3Val":
      return q3?.valCr ?? null;
    case "q4Val":
      return q4?.valCr ?? null;
  }
}

// Rows with a structurally-absent/missing value for the active column always
// sort last, in either direction -- matches "there's nothing meaningful to
// rank here" rather than arbitrarily treating a missing value as the lowest
// or highest number.
function compareMatrixRows(a: MatrixRow, b: MatrixRow, key: MatrixSortKey, desc: boolean): number {
  const av = getMatrixSortValue(a, key);
  const bv = getMatrixSortValue(b, key);
  const aMissing = av === null || av === undefined;
  const bMissing = bv === null || bv === undefined;
  if (aMissing && bMissing) return 0;
  if (aMissing) return 1;
  if (bMissing) return -1;
  if (typeof av === "string" && typeof bv === "string") {
    return desc ? bv.localeCompare(av) : av.localeCompare(bv);
  }
  return desc ? (bv as number) - (av as number) : (av as number) - (bv as number);
}

// Mirrors holdings-table.tsx's own SortableHead/toggleSort exactly (3-click
// cycle: new column -> desc, same column again -> asc, same column a third
// time -> reset to the default sort) -- a local copy since that component is
// private to holdings-table.tsx, not a shared export.
function SortableHead({
  label,
  sk,
  sortKey,
  sortDesc,
  onToggle,
  className,
}: {
  label: string;
  sk: MatrixSortKey;
  sortKey: MatrixSortKey | null;
  sortDesc: boolean;
  onToggle: (key: MatrixSortKey) => void;
  className?: string;
}) {
  const active = sk === sortKey;
  return (
    <TableHead className={className}>
      <button type="button" onClick={() => onToggle(sk)} className="hover:text-foreground">
        {label}
        {active ? (sortDesc ? " ↓" : " ↑") : ""}
      </button>
    </TableHead>
  );
}

function AllAmcsMatrix({
  amcs,
  mode,
  flowAdjustmentBySlug,
}: {
  amcs: AmcStockCorrelationEntry[];
  mode: AumMode;
  flowAdjustmentBySlug: Map<string, FlowAdjustment> | undefined;
}) {
  const [sortKey, setSortKey] = useState<MatrixSortKey | null>(null);
  const [sortDesc, setSortDesc] = useState(true);

  const matrixRows: MatrixRow[] = useMemo(() => {
    const today = getIstDateString();
    return amcs.map((a) => ({
      slug: a.slug,
      overviewName: a.overviewName,
      data: computeSummaryViewData(a.aumHistory, mode, today, flowAdjustmentBySlug?.get(a.slug)),
    }));
  }, [amcs, mode, flowAdjustmentBySlug]);

  function toggleSort(key: MatrixSortKey) {
    if (sortKey !== key) {
      setSortKey(key);
      setSortDesc(true);
    } else if (sortDesc) {
      setSortDesc(false);
    } else {
      setSortKey(null);
      setSortDesc(true);
    }
  }

  const sortedRows = useMemo(() => {
    const key = sortKey ?? MATRIX_DEFAULT_SORT_KEY;
    const desc = sortKey === null ? true : sortDesc;
    return [...matrixRows].sort((a, b) => compareMatrixRows(a, b, key, desc));
  }, [matrixRows, sortKey, sortDesc]);

  if (matrixRows.length === 0) {
    return <p className="text-sm text-muted-foreground">No AUM history available.</p>;
  }

  const headerRow = matrixRows[0].data;
  const [fyLabel0, fyLabel1] = headerRow.financialYear.map((r) => r.label);
  const [qLabel0, qLabel1, qLabel2, qLabel3, qLabel4] = headerRow.quarter.map((r) => r.label);
  const headProps = { sortKey, sortDesc, onToggle: toggleSort };
  const banner = "border-l border-background/20 text-center text-background";

  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <Table>
        <TableHeader>
          <TableRow className="bg-foreground hover:bg-foreground">
            <TableHead className="sticky left-0 z-10 bg-foreground" />
            <TableHead colSpan={2} className={banner}>{fyLabel0}</TableHead>
            <TableHead className={banner}>{fyLabel1}</TableHead>
            <TableHead colSpan={3} className={banner}>{qLabel0}</TableHead>
            <TableHead colSpan={3} className={banner}>{qLabel1}</TableHead>
            <TableHead className={banner}>{qLabel2}</TableHead>
            <TableHead className={banner}>{qLabel3}</TableHead>
            <TableHead className={banner}>{qLabel4}</TableHead>
          </TableRow>
          <TableRow>
            <SortableHead label="AMC" sk="name" {...headProps} className="sticky left-0 z-10 bg-card" />
            <SortableHead label="Total" sk="fy0Total" {...headProps} className="border-l text-right" />
            <SortableHead label="YoY" sk="fy0Yoy" {...headProps} className="text-right" />
            <SortableHead label="Total" sk="fy1Total" {...headProps} className="border-l text-right" />
            <SortableHead label="Val" sk="q0Val" {...headProps} className="border-l text-right" />
            <SortableHead label="QoQ" sk="q0Qoq" {...headProps} className="text-right" />
            <SortableHead label="YoY" sk="q0Yoy" {...headProps} className="text-right" />
            <SortableHead label="Val" sk="q1Val" {...headProps} className="border-l text-right" />
            <SortableHead label="QoQ" sk="q1Qoq" {...headProps} className="text-right" />
            <SortableHead label="YoY" sk="q1Yoy" {...headProps} className="text-right" />
            <SortableHead label="Val" sk="q2Val" {...headProps} className="border-l text-right" />
            <SortableHead label="Val" sk="q3Val" {...headProps} className="border-l text-right" />
            <SortableHead label="Val" sk="q4Val" {...headProps} className="border-l text-right" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {sortedRows.map((row) => {
            const [fy0, fy1] = row.data.financialYear;
            const [q0, q1, q2, q3, q4] = row.data.quarter;
            return (
              <TableRow key={row.slug} className="group">
                <TableCell className="sticky left-0 z-10 bg-card font-medium group-hover:bg-muted/50">
                  {row.overviewName}
                </TableCell>
                <ValCell value={fy0.valCr} />
                <PctCell value={fy0.yoyPct} />
                <ValCell value={fy1.valCr} />
                <ValCell value={q0.valCr} />
                <PctCell value={q0.qoqPct} />
                <PctCell value={q0.yoyPct} />
                <ValCell value={q1.valCr} />
                <PctCell value={q1.qoqPct} />
                <PctCell value={q1.yoyPct} />
                <ValCell value={q2.valCr} />
                <ValCell value={q3.valCr} />
                <ValCell value={q4.valCr} />
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

// One combined table -- Financial Year / Quarter / Month blocks stacked,
// SIP Contributions / Net Flows / Bulk Flows as grouped column-triples
// (Val/Chg1/Chg2, where Chg1/Chg2 mean QoQ/YoY for Quarter, YoY/vs-6M-avg
// for Month, and only Chg2=YoY for Financial Year -- Chg1 stays blank there,
// same "pad to a shared column count" convention the left panel already
// uses for its own Financial Year block). Sticky label column + horizontal
// scroll, matching the already-shipped "All AMCs" matrix, since the 10 data
// columns don't fit in half the tab's width.
function FlowGroupBanner({ periodLabel, chg1Label, chg2Label }: { periodLabel: string; chg1Label: string; chg2Label: string }) {
  return (
    <>
      <TableRow className="bg-foreground hover:bg-foreground">
        <TableCell className="sticky left-0 z-10 bg-foreground font-semibold text-background">{periodLabel}</TableCell>
        <TableCell colSpan={3} className="border-l border-background/20 text-center font-semibold text-background">
          SIP Contributions
        </TableCell>
        <TableCell colSpan={3} className="border-l border-background/20 text-center font-semibold text-background">
          Net Flows
        </TableCell>
        <TableCell colSpan={3} className="border-l border-background/20 text-center font-semibold text-background">
          Bulk Flows
        </TableCell>
      </TableRow>
      <TableRow className="hover:bg-transparent">
        <TableCell className="sticky left-0 z-10 bg-card" />
        {[0, 1, 2].map((i) => (
          <Fragment key={i}>
            <TableCell className="border-l text-right text-[10.5px] font-semibold uppercase text-muted-foreground">Val</TableCell>
            <TableCell className="text-right text-[10.5px] font-semibold uppercase text-muted-foreground">{chg1Label}</TableCell>
            <TableCell className="text-right text-[10.5px] font-semibold uppercase text-muted-foreground">{chg2Label}</TableCell>
          </Fragment>
        ))}
      </TableRow>
    </>
  );
}

function FlowDataRow({ row }: { row: FlowPeriodRow }) {
  return (
    <TableRow className="group">
      <TableCell className="sticky left-0 z-10 bg-card font-medium group-hover:bg-muted/50">
        {row.label}
        {row.estimated && <span className="ml-1.5 text-[10px] font-normal italic text-muted-foreground">(Est.)</span>}
        <RangeSub range={row.range} />
      </TableCell>
      <ValCell value={row.sip} />
      <PctCell value={row.sipChg1} />
      <PctCell value={row.sipChg2} />
      <ValCell value={row.netFlow} />
      <PctCell value={row.netFlowChg1} />
      <PctCell value={row.netFlowChg2} />
      <ValCell value={row.bulk} />
      <PctCell value={row.bulkChg1} />
      <PctCell value={row.bulkChg2} />
    </TableRow>
  );
}

function FlowsPanel({ points }: { points: MonthlyFlowPoint[] }) {
  const data = useMemo(() => computeFlowsViewData(points), [points]);

  if (points.length === 0) {
    return <p className="p-4 text-sm text-muted-foreground">No industry flow data available yet.</p>;
  }

  return (
    <div className="overflow-hidden">
      <Table>
        <TableBody>
          <FlowGroupBanner periodLabel="Financial Year" chg1Label="" chg2Label="YoY" />
          {data.financialYear.map((r) => (
            <FlowDataRow key={r.label} row={r} />
          ))}
        </TableBody>
        <TableBody>
          <FlowGroupBanner periodLabel="Quarter" chg1Label="QoQ" chg2Label="YoY" />
          {data.quarter.map((r) => (
            <FlowDataRow key={r.label} row={r} />
          ))}
        </TableBody>
        <TableBody>
          <FlowGroupBanner periodLabel="Month" chg1Label="YoY" chg2Label="vs Avg 6M" />
          {data.month.map((r, i) => (
            <FlowDataRow key={`${r.label}-${i}`} row={r} />
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

const FLOW_CHART_LOOKBACK_MONTHS = 12; // one row per calendar month, so a plain index offset is YoY

type FlowChartMetric = "sip" | "netFlow";

const FLOW_CHART_METRIC_LABEL: Record<FlowChartMetric, string> = {
  sip: "SIP Contributions",
  netFlow: "Equity Net Flows",
};

function flowChartMetricValue(p: MonthlyFlowPoint, metric: FlowChartMetric): number {
  return metric === "sip" ? p.sipContributionsCr : p.equityNetFlowsCr;
}

function computeFlowChartSeries(points: MonthlyFlowPoint[], metric: FlowChartMetric) {
  const sorted = [...points].sort((a, b) => (a.monthEndDate < b.monthEndDate ? -1 : 1));
  return sorted.map((p, i) => {
    const base = i >= FLOW_CHART_LOOKBACK_MONTHS ? flowChartMetricValue(sorted[i - FLOW_CHART_LOOKBACK_MONTHS], metric) : null;
    const value = flowChartMetricValue(p, metric);
    const yoyPct = base && base !== 0 ? value / base - 1 : null;
    return { date: p.monthEndDate, value, yoyPct };
  });
}

// Local to this chart (not the shared RangeOption/RANGE_OPTIONS used by
// aum-trend-chart.tsx) so adding "4Y" here doesn't also add it to that
// already-shipped chart. YoY is always computed from the FULL series first
// (computeFlowChartSeries above never sees a trimmed input), then trimmed
// to the selected range only for display/stats -- a 1Y view still needs the
// 12 months before it to compute its own first point's YoY correctly.
type FlowChartRange = "6m" | "1y" | "2y" | "3y" | "4y" | "all";

const FLOW_CHART_RANGE_OPTIONS: { value: FlowChartRange; label: string; months: number | null }[] = [
  { value: "6m", label: "6M", months: 6 },
  { value: "1y", label: "1Y", months: 12 },
  { value: "2y", label: "2Y", months: 24 },
  { value: "3y", label: "3Y", months: 36 },
  { value: "4y", label: "4Y", months: 48 },
  { value: "all", label: "All", months: null },
];

function trimFlowSeriesToRange<T extends { date: string }>(series: T[], range: FlowChartRange): T[] {
  if (series.length === 0) return series;
  const months = FLOW_CHART_RANGE_OPTIONS.find((o) => o.value === range)?.months;
  if (!months) return series; // "all"
  const cutoff = subtractMonths(series[series.length - 1].date, months);
  return series.filter((p) => p.date >= cutoff);
}

// Population stddev (divide by n, not n-1) -- same math as
// priceToAumRatioStats (src/lib/aum/series-math.ts), minus the AUM/price
// pairing specifics, since this is already a single derived series (YoY%).
function computeMeanSd(values: number[]): { mean: number; stdDev: number; n: number } | null {
  if (values.length < 2) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
  return { mean, stdDev: Math.sqrt(variance), n: values.length };
}

const DOMAIN_PADDING_RATIO = 0.1;
const FLAT_DOMAIN_PADDING_RATIO = 0.05;

// Mirrors aum-trend-chart.tsx's own computeRatioYAxisDomain exactly, so the
// control-line bands never get clipped off the visible plot area.
function computeYAxisDomain(values: number[], refLineValues: number[]): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const v of [...values, ...refLineValues]) {
    if (Number.isFinite(v)) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  const range = max - min;
  const padding = range > 0 ? range * DOMAIN_PADDING_RATIO : Math.max(Math.abs(max) * FLAT_DOMAIN_PADDING_RATIO, 0.0001);
  return [min - padding, max + padding];
}

interface YoyBands {
  mean: number;
  plus1: number;
  plus2: number;
  minus1: number;
  minus2: number;
}

// Hovering anywhere on the YoY chart shows the hovered point's own value
// together with all 5 band levels, so there's always a direct read of where
// that point sits relative to the bands (confirmed as the simpler
// alternative to pixel-proximity line highlighting, which the existing
// Ratio chart doesn't actually implement either).
function YoyBandTooltip({
  active,
  payload,
  label,
  bands,
  metricLabel,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ value?: unknown }>;
  label?: string | number;
  bands: YoyBands | null;
  metricLabel: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const value = payload[0]?.value;
  return (
    <div
      className="rounded-md border px-2.5 py-2 text-xs shadow-sm"
      style={{ backgroundColor: "var(--color-popover)", borderColor: "var(--color-border)", color: "var(--color-popover-foreground)" }}
    >
      <div className="mb-1 font-medium">{typeof label === "string" ? formatShortDateWithYear(label) : String(label ?? "")}</div>
      <div>{metricLabel} YoY: {typeof value === "number" ? formatPct(value, { alwaysSign: true }) : "—"}</div>
      {bands && (
        <div className="mt-1.5 space-y-0.5 border-t pt-1.5" style={{ borderColor: "var(--color-border)" }}>
          <div style={{ color: "var(--color-red-600)" }}>+2 SD: {formatPct(bands.plus2, { alwaysSign: true })}</div>
          <div style={{ color: "var(--color-red-400)" }}>+1 SD: {formatPct(bands.plus1, { alwaysSign: true })}</div>
          <div style={{ color: "var(--color-muted-foreground)" }}>Mean: {formatPct(bands.mean, { alwaysSign: true })}</div>
          <div style={{ color: "var(--color-emerald-400)" }}>-1 SD: {formatPct(bands.minus1, { alwaysSign: true })}</div>
          <div style={{ color: "var(--color-emerald-600)" }}>-2 SD: {formatPct(bands.minus2, { alwaysSign: true })}</div>
        </div>
      )}
    </div>
  );
}

function FlowTrendChart({ points }: { points: MonthlyFlowPoint[] }) {
  const [metric, setMetric] = useState<FlowChartMetric>("sip");
  const [mode, setMode] = useState<"abs" | "yoy">("abs");
  const [range, setRange] = useState<FlowChartRange>("all");
  const metricLabel = FLOW_CHART_METRIC_LABEL[metric];
  // YoY always derives from the FULL series (a 1Y view still needs the 12
  // months before it to compute its own first point's YoY correctly) --
  // trimmed to the selected range only for what's actually displayed/the
  // Mean-SD stats below, same convention as aum-trend-chart.tsx's own
  // Ratio-view bands (computed over the currently-visible series).
  const fullSeries = useMemo(() => computeFlowChartSeries(points, metric), [points, metric]);
  const series = useMemo(() => trimFlowSeriesToRange(fullSeries, range), [fullSeries, range]);

  const yoyValues = useMemo(
    () => series.map((p) => p.yoyPct).filter((v): v is number => v !== null),
    [series]
  );
  const yoyStats = useMemo(() => computeMeanSd(yoyValues), [yoyValues]);
  const yoyBands: YoyBands | null = useMemo(
    () =>
      yoyStats
        ? {
            mean: yoyStats.mean,
            plus1: yoyStats.mean + yoyStats.stdDev,
            plus2: yoyStats.mean + 2 * yoyStats.stdDev,
            minus1: yoyStats.mean - yoyStats.stdDev,
            minus2: yoyStats.mean - 2 * yoyStats.stdDev,
          }
        : null,
    [yoyStats]
  );
  const yoyDomain = useMemo(
    () => computeYAxisDomain(yoyValues, yoyBands ? Object.values(yoyBands) : []),
    [yoyValues, yoyBands]
  );
  // Absolute view's own Y-axis auto-fits to the currently-visible range too
  // (was previously always anchored at ₹0, so a 6M/1Y zoom squished the
  // real month-to-month variation into a thin band near the top).
  const absValues = useMemo(() => series.map((p) => p.value), [series]);
  const absDomain = useMemo(() => computeYAxisDomain(absValues, []), [absValues]);
  const currentYoy = yoyValues.length > 0 ? yoyValues[yoyValues.length - 1] : null;
  const yoyZScore =
    yoyStats && currentYoy !== null && yoyStats.stdDev !== 0 ? (currentYoy - yoyStats.mean) / yoyStats.stdDev : null;

  if (fullSeries.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>{metricLabel} Trend</CardTitle>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1" role="group" aria-label="Date range">
              {FLOW_CHART_RANGE_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => setRange(o.value)}
                  className={o.value === range ? segmentActive : segmentInactive}
                >
                  {o.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1" role="group" aria-label="Chart metric">
              {(["sip", "netFlow"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMetric(m)}
                  className={m === metric ? segmentActive : segmentInactive}
                >
                  {FLOW_CHART_METRIC_LABEL[m]}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1" role="group" aria-label="Chart mode">
              {(["abs", "yoy"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={m === mode ? segmentActive : segmentInactive}
                >
                  {m === "abs" ? "Absolute" : "YoY Change %"}
                </button>
              ))}
            </div>
          </div>
        </div>
        {mode === "yoy" && yoyStats && currentYoy !== null && yoyZScore !== null && (
          <p className="text-xs text-muted-foreground">
            Mean YoY {formatPct(yoyStats.mean, { alwaysSign: true })} · Current {formatPct(currentYoy, { alwaysSign: true })} ·{" "}
            <span className={yoyZScore >= 0 ? "text-red-600 dark:text-red-400" : "text-emerald-600 dark:text-emerald-400"}>
              Z-score {yoyZScore >= 0 ? "+" : ""}
              {yoyZScore.toFixed(2)}σ
            </span>{" "}
            · {yoyStats.n} months
          </p>
        )}
      </CardHeader>
      <CardContent>
        <div className="h-80 w-full">
          <ResponsiveContainer width="100%" height="100%">
            {mode === "abs" ? (
              <LineChart data={series} margin={{ top: 8, right: 16, left: 8, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                <XAxis dataKey="date" tickFormatter={formatShortDateWithYear} tick={{ fontSize: 12 }} />
                <YAxis
                  domain={absDomain}
                  tick={{ fontSize: 12 }}
                  tickFormatter={(v: number) => formatCrRounded(v)}
                  width={80}
                />
                <Tooltip
                  labelFormatter={(label) => (typeof label === "string" ? formatShortDateWithYear(label) : String(label ?? ""))}
                  formatter={(value) => (typeof value === "number" ? formatCrRounded(value) : String(value))}
                  contentStyle={{
                    backgroundColor: "var(--color-popover)",
                    borderColor: "var(--color-border)",
                    color: "var(--color-popover-foreground)",
                    fontSize: 12,
                  }}
                />
                <Line type="monotone" dataKey="value" name={metricLabel} stroke="var(--color-primary)" strokeWidth={2} dot={false} />
              </LineChart>
            ) : (
              <LineChart data={series} margin={{ top: 8, right: 16, left: 8, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                <XAxis dataKey="date" tickFormatter={formatShortDateWithYear} tick={{ fontSize: 12 }} />
                <YAxis
                  domain={yoyDomain}
                  tick={{ fontSize: 12 }}
                  tickFormatter={(v: number) => formatPct(v, { alwaysSign: true })}
                  width={60}
                />
                <Tooltip content={(props) => <YoyBandTooltip {...props} bands={yoyBands} metricLabel={metricLabel} />} />
                {yoyBands && (
                  <>
                    <ReferenceLine
                      y={yoyBands.mean}
                      stroke="var(--color-muted-foreground)"
                      label={{ value: "Mean", position: "right", fontSize: 10, fill: "var(--color-muted-foreground)" }}
                    />
                    <ReferenceLine
                      y={yoyBands.plus1}
                      stroke="var(--color-red-400)"
                      strokeDasharray="4 4"
                      label={{ value: "+1 SD", position: "right", fontSize: 10, fill: "var(--color-red-400)" }}
                    />
                    <ReferenceLine
                      y={yoyBands.plus2}
                      stroke="var(--color-red-600)"
                      strokeDasharray="4 4"
                      label={{ value: "+2 SD", position: "right", fontSize: 10, fill: "var(--color-red-600)" }}
                    />
                    <ReferenceLine
                      y={yoyBands.minus1}
                      stroke="var(--color-emerald-400)"
                      strokeDasharray="4 4"
                      label={{ value: "-1 SD", position: "right", fontSize: 10, fill: "var(--color-emerald-400)" }}
                    />
                    <ReferenceLine
                      y={yoyBands.minus2}
                      stroke="var(--color-emerald-600)"
                      strokeDasharray="4 4"
                      label={{ value: "-2 SD", position: "right", fontSize: 10, fill: "var(--color-emerald-600)" }}
                    />
                  </>
                )}
                <Line type="monotone" dataKey="yoyPct" name={`${metricLabel} YoY Change %`} stroke="var(--color-primary)" strokeWidth={2} dot={false} connectNulls />
              </LineChart>
            )}
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}

// The global "Incl. Est. Flow" toggle's input for computeSummaryViewData,
// keyed by slug (AmcStockCorrelationEntry has no amcId of its own, only
// AmcLiveAum does) -- undefined (not an empty map) whenever the toggle is
// off or the live-AUM snapshot hasn't loaded yet, so every caller's own
// fallback-to-plain-MTM path is the same `flowAdjustmentBySlug?.get(slug)`
// regardless of why it's unavailable.
function useFlowAdjustmentBySlug(): Map<string, FlowAdjustment> | undefined {
  const { includeFlowEstimate } = useFlowEstimateDisplay();
  const { data: liveAumData } = useLiveAum();
  return useMemo(() => {
    if (!includeFlowEstimate || !liveAumData) return undefined;
    const map = new Map<string, FlowAdjustment>();
    for (const amc of liveAumData.amcs) {
      const flow = amc.gapFlowCr ?? amc.netFlowCr;
      if (flow !== null) {
        map.set(amc.slug, { netFlowCr: flow, reportPeriod: liveAumData.reportPeriod });
      }
    }
    return map;
  }, [includeFlowEstimate, liveAumData]);
}

export function SummaryPanel({
  amcs,
  flowsPoints,
}: {
  amcs: AmcStockCorrelationEntry[];
  flowsPoints: MonthlyFlowPoint[] | null;
}) {
  const [view, setView] = useState<"single" | "all">("single");
  const [amcSlug, setAmcSlug] = useState("hdfc-mutual-fund");
  const [mode, setMode] = useState<AumMode>("average");
  const [isDownloading, setIsDownloading] = useState(false);
  const [rightView, setRightView] = useState<"flows" | "weekday">("flows");
  const flowAdjustmentBySlug = useFlowAdjustmentBySlug();

  const entry = useMemo(() => amcs.find((a) => a.slug === amcSlug) ?? null, [amcs, amcSlug]);

  const data: SummaryViewData | null = useMemo(() => {
    if (!entry) return null;
    return computeSummaryViewData(entry.aumHistory, mode, getIstDateString(), flowAdjustmentBySlug?.get(entry.slug));
  }, [entry, mode, flowAdjustmentBySlug]);

  // One sheet per AMC (all 8, not just the one currently selected), in the
  // currently-selected AUM basis only -- matches the Stock Correlation
  // tab's own "Download Excel" one-sheet-per-AMC convention. Client-side
  // only, exceljs loaded lazily -- every AMC's aumHistory is already in
  // `amcs`, no new fetch.
  async function handleDownloadExcel() {
    if (amcs.length === 0) return;
    setIsDownloading(true);
    try {
      const { Workbook } = await import("exceljs");
      const workbook = new Workbook();

      const modeLabel = mode === "average" ? "Average AUM" : "Exit AUM";
      const settingsSheet = workbook.addWorksheet("Settings");
      settingsSheet.columns = [{ header: "Setting", width: 24 }, { header: "Value", width: 32 }];
      settingsSheet.getRow(1).font = { bold: true };
      settingsSheet.addRow(["AUM basis", modeLabel]);
      settingsSheet.addRow(["Generated at", new Date().toISOString()]);

      for (const a of amcs) {
        buildSummaryWorksheet(workbook, a, mode);
      }

      const buffer = await workbook.xlsx.writeBuffer();
      const dateStamp = new Date().toISOString().slice(0, 10);
      saveWorkbookBuffer(buffer, `Summary_${mode === "average" ? "AverageAUM" : "ExitAUM"}_${dateStamp}.xlsx`);
    } finally {
      setIsDownloading(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4 rounded-lg border bg-card p-3">
        <div className="flex items-center gap-1" role="group" aria-label="Summary view">
          {(["single", "all"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              className={v === view ? segmentActive : segmentInactive}
            >
              {v === "single" ? "Single AMC" : "All AMCs"}
            </button>
          ))}
        </div>
        {view === "single" && (
          <div className="flex items-center gap-2">
            <label htmlFor="amc-summary-amc-select" className="text-xs text-muted-foreground">
              AMC
            </label>
            <select
              id="amc-summary-amc-select"
              value={amcSlug}
              onChange={(e) => setAmcSlug(e.target.value)}
              className={amcSelectClass}
            >
              {amcs.map((a) => (
                <option key={a.slug} value={a.slug}>
                  {a.overviewName}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="flex items-center gap-1" role="group" aria-label="AUM basis">
          {(["average", "exit"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={m === mode ? segmentActive : segmentInactive}
            >
              {m === "average" ? "Average AUM" : "Exit AUM"}
            </button>
          ))}
        </div>
        <span className="text-xs text-muted-foreground">
          {mode === "average"
            ? "Mean of daily Live AUM across each period."
            : "Live AUM as of the last day in each period (closing value)."}
        </span>
        <button
          type="button"
          onClick={handleDownloadExcel}
          disabled={isDownloading || amcs.length === 0}
          title={`Download all 8 AMCs' Summary view (${mode === "average" ? "Average AUM" : "Exit AUM"}), one sheet per AMC`}
          className="ml-auto rounded-md border px-2 py-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50"
        >
          {isDownloading ? "Preparing…" : "Download Excel"}
        </button>
      </div>

      {view === "all" ? (
        <AllAmcsMatrix amcs={amcs} mode={mode} flowAdjustmentBySlug={flowAdjustmentBySlug} />
      ) : !entry || !data ? (
        <p className="text-sm text-muted-foreground">No AUM history available for this AMC.</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[5fr_7fr]">
          <div className="overflow-hidden rounded-lg border bg-card">
            <div className="flex items-center border-b p-3">
              <span className="rounded-md border px-2 py-1 text-xs text-muted-foreground">AMC AUM Summary</span>
              {flowAdjustmentBySlug?.has(amcSlug) && (
                <span className="ml-2">
                  <FlowTag />
                </span>
              )}
            </div>
            <Table className="table-fixed">
              <colgroup>
                <col className="w-[32%]" />
                <col className="w-[26%]" />
                <col className="w-[21%]" />
                <col className="w-[21%]" />
              </colgroup>
              <TableBody>
                <TwoRowBanner title="Financial Year" col1="Total" col2="" col3="YoY" />
                {data.financialYear.map((r) => (
                  <TableRow key={r.label}>
                    <TableCell className="font-medium">
                      {r.label}
                      <RangeSub range={r.range} />
                    </TableCell>
                    <ValCell value={r.valCr} />
                    <TableCell />
                    <PctCell value={r.yoyPct} />
                  </TableRow>
                ))}
                <SpacerRow />
              </TableBody>

              <TableBody>
                <TwoRowBanner title="Quarter>>" col1="Val (In Cr)" col2="QoQ" col3="YoY" />
                {data.quarter.map((r) => (
                  <TableRow key={r.label}>
                    <TableCell className="font-medium">
                      {r.label}
                      <RangeSub range={r.range} />
                    </TableCell>
                    <ValCell value={r.valCr} />
                    <PctCell value={r.qoqPct} />
                    <PctCell value={r.yoyPct} />
                  </TableRow>
                ))}
              </TableBody>

              <TableBody>
                <TwoRowBanner title="Month>>" col1="Val (In Cr)" col2="MoM" col3="Mo 6M" />
                {data.month.map((r, i) => {
                  const isSummary = i === data.month.length - 1;
                  return (
                    <TableRow key={r.label} className={isSummary ? "bg-muted/40" : undefined}>
                      <TableCell className={`font-medium ${isSummary ? "pl-6 font-normal italic text-muted-foreground" : ""}`}>
                        {r.label}
                        <RangeSub range={r.range} />
                      </TableCell>
                      <ValCell value={r.valCr} italic={isSummary} />
                      <PctCell value={r.momPct} />
                      <PctCell value={r.mo6mPct} />
                    </TableRow>
                  );
                })}
                <SpacerRow />
              </TableBody>

              <TableBody>
                <TwoRowBanner title="Week>>" col1="Val (In Cr)" col2="WoW" col3="Wo 10W" />
                {data.tradingWindow.map((r) => (
                  <TableRow key={r.label}>
                    <TableCell className="font-medium">
                      {r.label}
                      <RangeSub range={r.range} />
                    </TableCell>
                    <ValCell value={r.valCr} />
                    <PctCell value={r.wowPct} />
                    <PctCell value={r.wo10wPct} />
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="overflow-hidden rounded-lg border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
              <span className="text-sm font-medium">Industry Flows</span>
              <div className="flex items-center gap-1" role="group" aria-label="Right panel view">
                {(["flows", "weekday"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setRightView(v)}
                    className={v === rightView ? segmentActive : segmentInactive}
                  >
                    {v === "flows" ? "Flows" : "Weekday Seasonality"}
                  </button>
                ))}
              </div>
            </div>
            {rightView === "flows" ? (
              <FlowsPanel points={flowsPoints ?? []} />
            ) : (
              <Table>
                <TableBody>
                  <BannerRow cols={["Week>>", "Val (In Cr)", "Do 3D", "Do 10D"]} />
                  {data.weekdays.map((section) => (
                    <Fragment key={section.weekday}>
                      <TableRow className="bg-muted/40 font-semibold">
                        <TableCell className="font-semibold">{section.weekday}</TableCell>
                        <ValCell value={section.top.valCr} />
                        <PctCell value={section.top.do3dPct} />
                        <PctCell value={section.top.do10dPct} />
                      </TableRow>
                      <TableRow>
                        <TableCell className="pl-6 text-muted-foreground">Average of Last 3 {section.weekday}s</TableCell>
                        <ValCell value={section.avg3Cr} />
                        <TableCell />
                        <TableCell />
                      </TableRow>
                      <TableRow>
                        <TableCell className="pl-6 text-muted-foreground">Average of Last 10 {section.weekday}s</TableCell>
                        <ValCell value={section.avg10Cr} />
                        <TableCell />
                        <TableCell />
                      </TableRow>
                    </Fragment>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </div>
      )}

      {flowsPoints && flowsPoints.length > 0 && <FlowTrendChart points={flowsPoints} />}
    </div>
  );
}
