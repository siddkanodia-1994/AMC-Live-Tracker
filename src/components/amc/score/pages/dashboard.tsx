// Ported from tusk-amc-dashboard @ 8eb55f9 (src/app/(app)/dashboard/page.tsx) -- AMC Score.
// Logic and figures unchanged. Changes: imports point at src/lib/score; next/link is
// the in-tab ScoreLink; chart grid/axis colours lightened for the AMC Analytics theme.
/* eslint-disable react-hooks/set-state-in-effect, react-hooks/static-components -- ported verbatim from the old site (linted with eslint-config-next 15, which predates these rules); left unchanged so the pages behave exactly as they do there. */
"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import { createSupabaseBrowser } from "@/lib/score/client";
import type { AMC, AmcScore, DataQuality } from "@/lib/score/types";
import Link from "../score-nav";
import { ArrowUpDown, Calendar, AlertTriangle } from "lucide-react";
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend,
} from "recharts";
import { DEFAULT_AMC_NAMES, isMtdDate, isVisibleSnapshot, windowedDates, fmtDayLabel } from "@/lib/score/constants";
import { tooltipStyle, fmt } from "@/lib/score/shared-ui";
import { safeQuery, safeQuerySingle, safeQueryAll } from "@/lib/score/supabase-query";

const TIME_RANGES = [
  { label: "3M", months: 3 },
  { label: "6M", months: 6 },
  { label: "1Y", months: 12 },
  { label: "3Y", months: 36 },
  { label: "All", months: 999 },
];

const CATEGORIES = [
  { value: "overall", label: "Overall" },
  { value: "equity", label: "Equity" },
  { value: "debt", label: "Debt" },
  { value: "hybrid", label: "Hybrid" },
  { value: "solution", label: "Solution" },
  { value: "other", label: "Other" },
];

type SortKey = "name" | "latest" | "3m" | "6m" | "1y" | "aum";
type ScoreView = "month" | "3m" | "6m";

function formatDate(d: string) {
  // Day-aware so the two cuts within a month (e.g. 15 Jun / 30 Jun) are distinct.
  const dt = new Date(d + "T00:00:00");
  return `${dt.getDate()} ${dt.toLocaleDateString("en-IN", { month: "short", year: "numeric" })}`;
}
const formatShortDate = fmtDayLabel;
interface AmcRow {
  amcId: string;
  name: string;
  displayName: string;
  colorHex: string;
  latest: number | null;
  avg3m: number | null;
  avg6m: number | null;
  avg1y: number | null;
  aum: number;
  rank: number | null;
  sparkline: number[];
}

function Sparkline({ data, width = 64, height = 24 }: { data: number[]; color?: string; width?: number; height?: number }) {
  if (data.length < 2) return <span className="text-[#636366] text-[10px]">—</span>;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const points = data.map((v, i) => {
    const x = (i / (data.length - 1)) * width;
    const y = height - ((v - min) / range) * (height - 4) - 2;
    return `${x},${y}`;
  }).join(" ");
  const trending = data[data.length - 1] >= data[0];
  const strokeColor = trending ? "#30d158" : "#ff453a";
  return (
    <svg width={width} height={height} className="inline-block">
      <polyline points={points} fill="none" stroke={strokeColor} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function DashboardPage() {
  const [amcs, setAmcs] = useState<AMC[]>([]);
  const [scores, setScores] = useState<AmcScore[]>([]);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState("overall");
  const [timeRange, setTimeRange] = useState(12);
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>("latest");
  const [sortAsc, setSortAsc] = useState(false);
  const [scoreView, setScoreView] = useState<ScoreView>("month");
  const supabase = useMemo(() => createSupabaseBrowser(), []);

  // ── Data Quality Warning ──
  const [dataQualityWarning, setDataQualityWarning] = useState<DataQuality | null>(null);

  useEffect(() => {
    async function loadAmcs() {
      const data = await safeQuery<AMC>(
        supabase.from("amcs").select("*").eq("is_active", true).order("name"),
        [], "amcs"
      );
      setAmcs(data);
    }
    loadAmcs();
  }, [supabase]);

  const loadScores = useCallback(async () => {
    setLoading(true);
    const buildQuery = () => {
      let q = supabase.from("amc_scores").select("*").order("snapshot_date", { ascending: false });
      if (category === "overall") {
        q = q.is("parent_category", null);
      } else {
        q = q.eq("parent_category", category);
      }
      return q;
    };
    const [allScores, frozenRows] = await Promise.all([
      safeQueryAll<AmcScore>((from, to) => buildQuery().range(from, to), "amc_scores"),
      safeQuery<{ snapshot_date: string }>(
        supabase.from("monthly_snapshots").select("snapshot_date").eq("is_frozen", true),
        [], "monthly_snapshots:frozen"
      ),
    ]);
    const frozenSet = new Set(frozenRows.map((r) => r.snapshot_date));
    const visible = allScores.filter((s) => isVisibleSnapshot(s.snapshot_date, frozenSet));
    setScores([...visible].reverse());
    setLoading(false);
  }, [category, supabase]);

  useEffect(() => { loadScores(); }, [loadScores]);

  // Fetch data quality status for latest date
  useEffect(() => {
    if (!scores.length) return;
    const dates = [...new Set(scores.map((s) => s.snapshot_date))].sort();
    const latest = dates[dates.length - 1];
    if (!latest) return;
    safeQuerySingle<DataQuality>(
      supabase.from("data_quality").select("*").eq("snapshot_date", latest).maybeSingle(),
      null, "data_quality"
    ).then((dq) => {
      if (dq?.status !== "ok") {
        setDataQualityWarning(dq);
      } else {
        setDataQualityWarning(null);
      }
    });
  }, [scores, supabase]);

  const allDates = useMemo(() => [...new Set(scores.map((s) => s.snapshot_date))].sort(), [scores]);

  const filteredDates = useMemo(() => {
    if (customFrom && customTo) return allDates.filter((d) => d >= customFrom && d <= customTo);
    if (timeRange >= 999) return allDates;
    const cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - timeRange);
    return allDates.filter((d) => d >= cutoff.toISOString().slice(0, 10));
  }, [allDates, timeRange, customFrom, customTo]);

  const latestDate = filteredDates[filteredDates.length - 1] || "";

  const tableRows = useMemo<AmcRow[]>(() => {
    if (!latestDate) return [];
    const rollingAvg = (amcId: string, months: number): number | null => {
      const recentDates = windowedDates(allDates, months); // calendar-window, cadence-independent
      const vals = recentDates
        .map((d) => scores.find((s) => s.snapshot_date === d && s.amc_id === amcId)?.amc_weighted_score)
        .filter((v): v is number => v != null);
      return vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    };
    const sparkMonths = allDates.slice(-6);
    return amcs.map((amc) => {
      const latestScore = scores.find((s) => s.snapshot_date === latestDate && s.amc_id === amc.id);
      const sparkline = sparkMonths
        .map((d) => scores.find((s) => s.snapshot_date === d && s.amc_id === amc.id)?.amc_weighted_score)
        .filter((v): v is number => v != null);
      return {
        amcId: amc.id,
        name: amc.name,
        displayName: amc.display_name || amc.name,
        colorHex: amc.color_hex || "#666",
        latest: latestScore?.amc_weighted_score ?? null,
        avg3m: rollingAvg(amc.id, 3),
        avg6m: rollingAvg(amc.id, 6),
        avg1y: rollingAvg(amc.id, 12),
        aum: latestScore?.total_aum ?? 0,
        rank: latestScore?.rank_amc_weighted ?? null,
        sparkline,
      };
    }).filter((r) => r.latest != null);
  }, [amcs, scores, allDates, latestDate]);

  const sortedRows = useMemo(() => {
    const sorted = [...tableRows].sort((a, b) => {
      let va: number | string | null, vb: number | string | null;
      switch (sortKey) {
        case "name": va = a.displayName; vb = b.displayName; break;
        case "latest": va = a.latest; vb = b.latest; break;
        case "3m": va = a.avg3m; vb = b.avg3m; break;
        case "6m": va = a.avg6m; vb = b.avg6m; break;
        case "1y": va = a.avg1y; vb = b.avg1y; break;
        case "aum": va = a.aum; vb = b.aum; break;
        default: va = a.latest; vb = b.latest;
      }
      if (va == null) return 1;
      if (vb == null) return -1;
      if (typeof va === "string") return sortAsc ? va.localeCompare(vb as string) : (vb as string).localeCompare(va);
      return sortAsc ? (va as number) - (vb as number) : (vb as number) - (va as number);
    });
    return sorted;
  }, [tableRows, sortKey, sortAsc]);

  const defaultChartRows = useMemo(() => {
    const defaults = tableRows.filter((r) => DEFAULT_AMC_NAMES.includes(r.name));
    return defaults.length > 0 ? defaults : [...tableRows].sort((a, b) => (b.latest ?? 0) - (a.latest ?? 0)).slice(0, 5);
  }, [tableRows]);

  const trendData = useMemo(() => {
    return filteredDates.map((date) => {
      const entry: Record<string, string | number> = { date: formatShortDate(date) };
      defaultChartRows.forEach((row) => {
        const score = scores.find((s) => s.snapshot_date === date && s.amc_id === row.amcId);
        if (score) entry[row.name] = score.amc_weighted_score ?? 0;
      });
      return entry;
    });
  }, [scores, filteredDates, defaultChartRows]);

  const getViewScore = (row: AmcRow): number | null => {
    switch (scoreView) {
      case "3m": return row.avg3m;
      case "6m": return row.avg6m;
      default: return row.latest;
    }
  };
  const viewLabel = scoreView === "3m" ? "3M Avg" : scoreView === "6m" ? "6M Avg" : "Month";
  const avgScore = tableRows.length > 0 ? tableRows.reduce((s, r) => s + (getViewScore(r) ?? 0), 0) / tableRows.length : 0;
  // Industry AUM = tracked AMCs + untracked AMC row (full industry coverage)
  const trackedAUM = tableRows.reduce((s, r) => s + r.aum, 0);
  const untrackedAUM = useMemo(() => {
    if (!latestDate) return 0;
    const untrackedRow = scores.find(
      (s) => s.snapshot_date === latestDate && s.amc_id === "00000000-0000-0000-0000-000000000000"
    );
    return untrackedRow?.total_aum ?? 0;
  }, [scores, latestDate]);
  const totalAUM = trackedAUM + untrackedAUM;
  const topRow = sortedRows[0];

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc(!sortAsc);
    else { setSortKey(key); setSortAsc(false); }
  };

  const SortHeader = ({ label, k, align = "right" }: { label: string; k: SortKey; align?: string }) => (
    <th className={`py-2.5 pr-4 cursor-pointer select-none hover:text-[#f5f5f7] transition-colors whitespace-nowrap ${align === "left" ? "text-left px-5" : "text-right"}`}
      onClick={() => toggleSort(k)}>
      <span className="inline-flex items-center gap-1">
        {label}
        {sortKey === k && <ArrowUpDown className="w-3 h-3 text-[#0a84ff]" />}
      </span>
    </th>
  );

  if (loading && amcs.length === 0) {
    return (<div className="flex items-center justify-center h-[60vh]">
      <div className="w-6 h-6 border-2 border-[#48484a] border-t-[#f5f5f7] rounded-full animate-spin" /></div>);
  }

  return (
    <div className="animate-in">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-[28px] font-bold tracking-[-0.03em] text-[#f5f5f7]">Overview</h1>
          <p className="text-[13px] text-[#98989d] mt-1 flex items-center gap-2">
            Updated through {latestDate ? formatDate(latestDate) : "—"} · {CATEGORIES.find((c) => c.value === category)?.label}
            {latestDate && isMtdDate(latestDate) && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#ff9f0a]/20 text-[#ff9f0a] border border-[#ff9f0a]/30">
                MTD
              </span>
            )}
          </p>
        </div>
      </div>

      {/* Data Quality Warning Banner */}
      {dataQualityWarning && (
        <div className="mb-4 flex items-start gap-3 px-4 py-3 rounded-xl border border-[#ff9f0a]/30 bg-[#ff9f0a]/10">
          <AlertTriangle className="w-5 h-5 text-[#ff9f0a] mt-0.5 flex-shrink-0" />
          <div className="text-[13px]">
            <p className="text-[#ff9f0a] font-semibold">Data Quality Warning</p>
            <p className="text-[#98989d] mt-0.5">
              {dataQualityWarning.fell_back_to
                ? `Benchmark coverage was ${dataQualityWarning.benchmark_coverage_pct}% (below 70% threshold). Scores are based on ${formatDate(dataQualityWarning.fell_back_to)} data. Will auto-retry until full data is available.`
                : dataQualityWarning.message || `Benchmark coverage is ${dataQualityWarning.benchmark_coverage_pct}% — some scores may be less accurate.`
              }
            </p>
          </div>
        </div>
      )}

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-3 mb-6">
        <div className="flex bg-[#1c1c1e] rounded-full p-1 border border-[#38383a] overflow-x-auto">
          {CATEGORIES.map((cat) => (
            <button key={cat.value} onClick={() => setCategory(cat.value)}
              className={`px-3 md:px-4 py-[7px] rounded-full text-[11px] md:text-[12px] font-semibold transition-all whitespace-nowrap ${
                category === cat.value ? "bg-[#f5f5f7] text-[#1c1c1e]" : "text-[#98989d] hover:text-[#f5f5f7]"
              }`}>{cat.label}</button>
          ))}
        </div>
        <div className="flex bg-[#1c1c1e] rounded-full p-1 border border-[#38383a] overflow-x-auto">
          {TIME_RANGES.map((tr) => (
            <button key={tr.label} onClick={() => { setTimeRange(tr.months); setCustomFrom(""); setCustomTo(""); }}
              className={`px-3 md:px-3.5 py-[7px] rounded-full text-[11px] md:text-[12px] font-semibold transition-all whitespace-nowrap ${
                timeRange === tr.months && !customFrom ? "bg-[#f5f5f7] text-[#1c1c1e]" : "text-[#98989d] hover:text-[#f5f5f7]"
              }`}>{tr.label}</button>
          ))}
          <button onClick={() => setShowDatePicker(!showDatePicker)}
            className={`px-3 py-[7px] rounded-full text-[11px] md:text-[12px] font-semibold transition-all flex items-center gap-1 whitespace-nowrap ${
              customFrom ? "bg-[#f5f5f7] text-[#1c1c1e]" : "text-[#98989d] hover:text-[#f5f5f7]"
            }`}><Calendar className="w-3 h-3" /> Custom</button>
        </div>
        <div className="flex bg-[#1c1c1e] rounded-full p-1 border border-[#38383a] overflow-x-auto">
          {([
            { value: "month" as ScoreView, label: "Month Score" },
            { value: "3m" as ScoreView, label: "3M Avg" },
            { value: "6m" as ScoreView, label: "6M Avg" },
          ]).map((sv) => (
            <button key={sv.value} onClick={() => setScoreView(sv.value)}
              className={`px-3 md:px-4 py-[7px] rounded-full text-[11px] md:text-[12px] font-semibold transition-all whitespace-nowrap ${
                scoreView === sv.value ? "bg-[#0a84ff] text-white" : "text-[#98989d] hover:text-[#f5f5f7]"
              }`}>{sv.label}</button>
          ))}
        </div>
      </div>

      {showDatePicker && (
        <div className="card p-4 mb-6 flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <label className="text-[12px] text-[#98989d] font-medium">From</label>
            <input type="month" value={customFrom ? customFrom.slice(0, 7) : ""}
              onChange={(e) => setCustomFrom(e.target.value + "-01")}
              className="border border-[#38383a] rounded-lg px-3 py-1.5 text-[13px] bg-[#2c2c2e] text-[#f5f5f7]" />
          </div>
          <div className="flex items-center gap-2">
            <label className="text-[12px] text-[#98989d] font-medium">To</label>
            <input type="month" value={customTo ? customTo.slice(0, 7) : ""}
              onChange={(e) => setCustomTo(e.target.value + "-01")}
              className="border border-[#38383a] rounded-lg px-3 py-1.5 text-[13px] bg-[#2c2c2e] text-[#f5f5f7]" />
          </div>
          <button onClick={() => { setCustomFrom(""); setCustomTo(""); setShowDatePicker(false); }}
            className="text-[12px] text-[#98989d] hover:text-[#ff453a] font-medium ml-2">Clear</button>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center h-[40vh]">
          <div className="w-5 h-5 border-2 border-[#48484a] border-t-[#f5f5f7] rounded-full animate-spin" />
        </div>
      ) : (
        <>
          {/* Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4 mb-8">
            <div className="card p-4 md:p-5 border-l-4 border-l-[#0a84ff]">
              <p className="text-[11px] font-semibold text-[#98989d] uppercase tracking-wide mb-2">Avg. Score ({viewLabel})</p>
              <p className="text-[24px] md:text-[28px] font-bold tracking-[-0.02em] text-[#f5f5f7]">{avgScore.toFixed(2)}</p>
              <p className="text-[11px] text-[#636366] mt-1">{tableRows.length} AMCs</p>
            </div>
            <div className="card p-4 md:p-5">
              <p className="text-[11px] font-semibold text-[#98989d] uppercase tracking-wide mb-2">Top Performer</p>
              <p className="text-[16px] md:text-[18px] font-bold tracking-[-0.02em] text-[#f5f5f7] truncate">{topRow?.displayName || "—"}</p>
              <p className="text-[12px] text-[#0a84ff] font-semibold mt-1">{fmt(topRow?.latest)}</p>
            </div>
            <div className="card p-4 md:p-5">
              <p className="text-[11px] font-semibold text-[#98989d] uppercase tracking-wide mb-2">Industry AUM</p>
              <p className="text-[20px] md:text-[22px] font-bold tracking-[-0.02em] text-[#f5f5f7]">{totalAUM > 0 ? `${(totalAUM / 100000).toFixed(1)}L Cr` : "—"}</p>
              <p className="text-[11px] text-[#636366] mt-1">Tracked ({tableRows.length} AMCs): {trackedAUM > 0 ? `${(trackedAUM / 100000).toFixed(1)}L Cr` : "—"}</p>
              <p className="text-[10px] text-[#48484a] mt-0.5">Excl. Liquid & Overnight · as of {latestDate ? formatDate(latestDate) : "—"}</p>
            </div>
            <div className="card p-4 md:p-5">
              <p className="text-[11px] font-semibold text-[#98989d] uppercase tracking-wide mb-2">Data Range</p>
              <p className="text-[14px] md:text-[15px] font-bold tracking-[-0.02em] text-[#f5f5f7]">
                {filteredDates.length > 0 ? formatShortDate(filteredDates[0]) : "—"}
              </p>
              <p className="text-[12px] text-[#636366] mt-0.5">
                to {filteredDates.length > 0 ? formatShortDate(filteredDates[filteredDates.length - 1]) : "—"} · {filteredDates.length} months
              </p>
            </div>
          </div>

          {/* Sortable AMC Table */}
          <div className="card p-0 overflow-hidden mb-8">
            <div className="px-4 md:px-6 pt-5 pb-4">
              <h2 className="text-[15px] font-semibold text-[#f5f5f7]">
                {CATEGORIES.find((c) => c.value === category)?.label} · AMC Scorecard
              </h2>
              <p className="text-[12px] text-[#636366] mt-0.5">Rolling averages · Click headers to sort</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[13px] min-w-[640px]">
                <thead>
                  <tr className="text-[11px] text-[#636366] font-medium border-b border-[#38383a]">
                    <th className="text-left py-2.5 px-5 w-10">#</th>
                    <SortHeader label="AMC" k="name" align="left" />
                    <SortHeader label="1Y Avg" k="1y" />
                    <SortHeader label="6M Avg" k="6m" />
                    <SortHeader label="3M Avg" k="3m" />
                    <SortHeader label="Latest" k="latest" />
                    <th className="py-2.5 pr-4 text-right whitespace-nowrap">Trend</th>
                    <SortHeader label="AUM (Cr)" k="aum" />
                  </tr>
                </thead>
                <tbody>
                  {sortedRows.map((row, i) => (
                    <tr key={row.amcId} className="border-b border-[#2c2c2e] last:border-0 hover:bg-[#2c2c2e]/60 transition-colors cursor-pointer group">
                      <td className="py-3 px-5 text-[#636366] text-[12px]">{row.rank ?? i + 1}</td>
                      <td className="py-3 px-5">
                        <Link href={`/amc/${row.name.toLowerCase().replace(/\s+/g, "-")}`} className="flex items-center gap-2.5">
                          <div className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: row.colorHex }} />
                          <span className="font-medium text-[#f5f5f7] group-hover:text-[#0a84ff] transition-colors">
                            {row.displayName}
                          </span>
                        </Link>
                      </td>
                      <td className="py-3 pr-4 text-right font-mono text-[#d1d1d6]">{fmt(row.avg1y)}</td>
                      <td className={`py-3 pr-4 text-right font-mono ${scoreView === "6m" ? "font-bold text-[15px] text-[#f5f5f7]" : "text-[#d1d1d6]"}`}>{fmt(row.avg6m)}</td>
                      <td className={`py-3 pr-4 text-right font-mono ${scoreView === "3m" ? "font-bold text-[15px] text-[#f5f5f7]" : "text-[#d1d1d6]"}`}>{fmt(row.avg3m)}</td>
                      <td className={`py-3 pr-4 text-right font-mono ${scoreView === "month" ? "font-bold text-[15px] text-[#f5f5f7]" : "text-[#d1d1d6]"}`}>{fmt(row.latest)}</td>
                      <td className="py-3 pr-4 text-right"><Sparkline data={row.sparkline} color={row.colorHex} /></td>
                      <td className="py-3 pr-4 text-right font-mono text-[12px] text-[#636366]">
                        {row.aum > 0 ? row.aum.toLocaleString("en-IN", { maximumFractionDigits: 0 }) : "—"}
                      </td>
                    </tr>
                  ))}
                  {sortedRows.length === 0 && (
                    <tr><td colSpan={9} className="py-8 text-center text-[13px] text-[#636366]">No data for this period</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Score Trend Chart */}
          <div className="card p-4 md:p-6">
            <h2 className="text-[15px] font-semibold text-[#f5f5f7] mb-1">Score Trend</h2>
            <p className="text-[12px] text-[#636366] mb-5">{defaultChartRows.length} AMCs · {filteredDates.length} months</p>
            <div className="h-[320px] md:h-[520px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trendData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e2" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 10, fill: "#686b72" }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10, fill: "#686b72" }} axisLine={false} tickLine={false} domain={["auto", "auto"]} />
                  <Tooltip contentStyle={tooltipStyle}
                    // @ts-expect-error -- recharts 3.9 types `value` as ValueType; the old site's (recharts 3.7) number formatter is kept verbatim
                    formatter={(value: number | undefined) => value !== undefined ? value.toFixed(2) : "—"} />
                  <Legend wrapperStyle={{ fontSize: "11px", paddingTop: "12px" }} />
                  {defaultChartRows.map((row) => (
                    <Line key={row.amcId} type="monotone" dataKey={row.name}
                      stroke={row.colorHex} strokeWidth={1.5} dot={false}
                      activeDot={{ r: 3, strokeWidth: 0, fill: row.colorHex }} connectNulls />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
