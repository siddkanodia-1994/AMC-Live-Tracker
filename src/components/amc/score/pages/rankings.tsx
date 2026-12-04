// Ported from tusk-amc-dashboard @ 8eb55f9 (src/app/(app)/rankings/page.tsx) -- AMC Score.
// Logic and figures unchanged. Changes: imports point at src/lib/score; next/link is
// the in-tab ScoreLink; chart grid/axis colours lightened for the AMC Analytics theme.
/* eslint-disable react-hooks/set-state-in-effect -- ported verbatim from the old site (linted with eslint-config-next 15, which predates these rules); left unchanged so the pages behave exactly as they do there. */
"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import { createSupabaseBrowser } from "@/lib/score/client";
import type { AMC, AmcScore } from "@/lib/score/types";
import {
  LineChart, Line, AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend,
} from "recharts";
import { Filter, X } from "lucide-react";
import { DEFAULT_AMC_IDS, isVisibleSnapshot, windowedDatesAsOf, fmtDayLabel } from "@/lib/score/constants";
import { tooltipStyle } from "@/lib/score/shared-ui";
import { safeQuery, safeQueryAll } from "@/lib/score/supabase-query";

type Metric = "rank" | "score" | "market_share" | "aum";

const metricConfig: Record<Metric, { label: string; key: string; format: (v: number) => string }> = {
  rank: { label: "Rank", key: "rank_amc_weighted", format: (v) => `#${v}` },
  score: { label: "Score", key: "amc_weighted_score", format: (v) => v.toFixed(2) },
  market_share: { label: "Market Share", key: "market_share_pct", format: (v) => `${v.toFixed(1)}%` },
  aum: { label: "AUM (Cr)", key: "total_aum", format: (v) => v.toLocaleString("en-IN", { maximumFractionDigits: 0 }) },
};

const parentCategories = [
  { value: "all", label: "Overall" }, { value: "equity", label: "Equity" },
  { value: "debt", label: "Debt" }, { value: "hybrid", label: "Hybrid" },
  { value: "solution", label: "Solution" }, { value: "other", label: "Other" },
];

const ROLLING_PERIODS = [
  { label: "Latest", months: 1 },
  { label: "3M Avg", months: 3 },
  { label: "6M Avg", months: 6 },
  { label: "12M Avg", months: 12 },
];

const TIME_RANGES = [
  { label: "3M", months: 3 },
  { label: "6M", months: 6 },
  { label: "1Y", months: 12 },
  { label: "3Y", months: 36 },
  { label: "All", months: 999 },
];

const formatDateLabel = fmtDayLabel; // day-aware: distinguishes the two cuts in a month

export default function ScoresPage() {
  const [amcs, setAmcs] = useState<AMC[]>([]);
  const [scores, setScores] = useState<AmcScore[]>([]);
  const [loading, setLoading] = useState(true);
  const [metric, setMetric] = useState<Metric>("score");
  const [category, setCategory] = useState("equity");
  const [selectedAmcs, setSelectedAmcs] = useState<string[]>([]);
  const [showFilters, setShowFilters] = useState(false);
  const [rollingMonths, setRollingMonths] = useState(1);
  const [rollingLabel, setRollingLabel] = useState("Latest");
  const [chartTimeRange, setChartTimeRange] = useState(12);
  const supabase = useMemo(() => createSupabaseBrowser(), []);

  useEffect(() => {
    async function loadAmcs() {
      const data = await safeQuery(supabase.from("amcs").select("*").eq("is_active", true).order("name"), [], "amcs");
      setAmcs(data);
    }
    loadAmcs();
  }, [supabase]);

  const loadScores = useCallback(async () => {
    setLoading(true);
    const buildQuery = () => {
      let q = supabase.from("amc_scores").select("*").order("snapshot_date");
      if (category === "all") {
        q = q.is("parent_category", null);
      } else {
        q = q.eq("parent_category", category);
      }
      return q;
    };
    const [sorted, frozenRows] = await Promise.all([
      safeQueryAll<AmcScore>((from, to) => buildQuery().range(from, to), "amc_scores"),
      safeQuery<{ snapshot_date: string }>(
        supabase.from("monthly_snapshots").select("snapshot_date").eq("is_frozen", true),
        [], "monthly_snapshots:frozen"
      ),
    ]);
    const frozenSet = new Set(frozenRows.map((r) => r.snapshot_date));
    // Exclude the untracked-industry sentinel row so market-share denominators are
    // share-of-tracked (matches the workbook), and it never appears as a series.
    setScores(sorted.filter((s) =>
      s.amc_id !== "00000000-0000-0000-0000-000000000000" &&
      isVisibleSnapshot(s.snapshot_date, frozenSet)));

    setSelectedAmcs(DEFAULT_AMC_IDS);
    setLoading(false);
  }, [category, supabase]);

  useEffect(() => { loadScores(); }, [loadScores]);

  // All unique dates sorted
  const allDates = useMemo(() => [...new Set(scores.map((s) => s.snapshot_date))].sort(), [scores]);

  // Filter dates by selected time range
  const filteredDates = useMemo(() => {
    if (chartTimeRange >= 999) return allDates;
    const cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - chartTimeRange);
    return allDates.filter((d) => d >= cutoff.toISOString().slice(0, 10));
  }, [allDates, chartTimeRange]);

  // Compute rolling average chart data (only for filtered dates)
  const chartData = useMemo(() => {
    const metricKey = metricConfig[metric].key;

    return filteredDates.map((date) => {
      const entry: Record<string, string | number> = {
        date: formatDateLabel(date),
      };

      selectedAmcs.forEach((amcId) => {
        const amc = amcs.find((a) => a.id === amcId);
        if (!amc) return;

        if (rollingLabel === "Latest" || rollingMonths <= 1) {
          const score = scores.find((s) => s.snapshot_date === date && s.amc_id === amcId);
          if (score) {
            let val = (score as unknown as Record<string, unknown>)[metricKey] as number;
            if (metric === "market_share") {
              const allForDate = scores.filter((s) => s.snapshot_date === date);
              const totalAum = allForDate.reduce((s, sc) => s + (sc.total_aum || 0), 0);
              val = totalAum > 0 ? ((score.total_aum || 0) / totalAum) * 100 : 0;
            }
            entry[amc.name] = val ?? 0;
          }
        } else {
          // Calendar-window rolling avg as-of this point (cadence-independent).
          const windowDates = windowedDatesAsOf(allDates, date, rollingMonths);
          const vals: number[] = [];

          windowDates.forEach((wd) => {
            const score = scores.find((s) => s.snapshot_date === wd && s.amc_id === amcId);
            if (score) {
              let val = (score as unknown as Record<string, unknown>)[metricKey] as number;
              if (metric === "market_share") {
                const allForDate = scores.filter((s) => s.snapshot_date === wd);
                const totalAum = allForDate.reduce((s, sc) => s + (sc.total_aum || 0), 0);
                val = totalAum > 0 ? ((score.total_aum || 0) / totalAum) * 100 : 0;
              }
              if (val != null) vals.push(val);
            }
          });

          if (vals.length > 0) {
            entry[amc.name] = vals.reduce((a, b) => a + b, 0) / vals.length;
          }
        }
      });
      return entry;
    });
  }, [scores, selectedAmcs, metric, amcs, allDates, filteredDates, rollingMonths, rollingLabel]);

  const toggleAmc = (id: string) => {
    setSelectedAmcs((prev) => prev.includes(id) ? prev.filter((a) => a !== id) : [...prev, id]);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="w-6 h-6 border-2 border-[#48484a] border-t-[#f5f5f7] rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="animate-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-6 md:mb-8 gap-3">
        <div>
          <h1 className="text-[24px] md:text-[28px] font-bold tracking-[-0.03em] text-[#f5f5f7]">Scores</h1>
          <p className="text-[13px] text-[#98989d] mt-1 flex items-center gap-2">
            Historical performance across metrics
          </p>
        </div>
        <button
          onClick={() => setShowFilters(!showFilters)}
          className={`flex items-center gap-2 px-4 py-2 rounded-full text-[13px] font-medium transition-all border self-start ${
            showFilters ? "bg-[#f5f5f7] text-[#1c1c1e] border-[#f5f5f7]" : "border-[#48484a] text-[#f5f5f7] hover:bg-[#2c2c2e]"
          }`}
        >
          {showFilters ? <X className="w-3.5 h-3.5" /> : <Filter className="w-3.5 h-3.5" />}
          {showFilters ? "Close" : "Filter AMCs"}
        </button>
      </div>

      {/* Controls */}
      <div className="flex gap-3 mb-6 flex-wrap">
        <div className="flex bg-[#1c1c1e] rounded-full p-1 border border-[#38383a] overflow-x-auto">
          {(Object.keys(metricConfig) as Metric[]).map((m) => (
            <button key={m} onClick={() => setMetric(m)}
              className={`px-3 md:px-4 py-[7px] rounded-full text-[11px] md:text-[12px] font-semibold transition-all whitespace-nowrap ${
                metric === m ? "bg-[#f5f5f7] text-[#1c1c1e]" : "text-[#98989d] hover:text-[#f5f5f7]"
              }`}
            >{metricConfig[m].label}</button>
          ))}
        </div>
        <div className="flex bg-[#1c1c1e] rounded-full p-1 border border-[#38383a] overflow-x-auto">
          {parentCategories.map((cat) => (
            <button key={cat.value} onClick={() => setCategory(cat.value)}
              className={`px-3 md:px-4 py-[7px] rounded-full text-[11px] md:text-[12px] font-semibold transition-all whitespace-nowrap ${
                category === cat.value ? "bg-[#f5f5f7] text-[#1c1c1e]" : "text-[#98989d] hover:text-[#f5f5f7]"
              }`}
            >{cat.label}</button>
          ))}
        </div>
        {/* Rolling period toggle */}
        <div className="flex bg-[#1c1c1e] rounded-full p-1 border border-[#38383a] overflow-x-auto">
          {ROLLING_PERIODS.map((rp) => (
            <button key={rp.label} onClick={() => { setRollingMonths(rp.months); setRollingLabel(rp.label); }}
              className={`px-3 md:px-4 py-[7px] rounded-full text-[11px] md:text-[12px] font-semibold transition-all whitespace-nowrap ${
                rollingLabel === rp.label ? "bg-[#0a84ff] text-white" : "text-[#98989d] hover:text-[#f5f5f7]"
              }`}
            >{rp.label}</button>
          ))}
        </div>
      </div>

      {/* Filter panel */}
      {showFilters && (
        <div className="card p-4 md:p-5 mb-6">
          <div className="flex items-center justify-between mb-3">
            <p className="text-[12px] font-semibold text-[#98989d] uppercase tracking-wide">Select AMCs</p>
            <div className="flex gap-3">
              <button onClick={() => setSelectedAmcs(amcs.map((a) => a.id))} className="text-[12px] text-[#0a84ff] font-medium hover:underline">All</button>
              <button onClick={() => setSelectedAmcs([])} className="text-[12px] text-[#636366] font-medium hover:underline">Clear</button>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {amcs.map((amc) => (
              <button key={amc.id} onClick={() => toggleAmc(amc.id)}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-[12px] font-medium transition-all border ${
                  selectedAmcs.includes(amc.id) ? "border-[#0a84ff] bg-[#0a84ff20] text-[#0a84ff]" : "border-[#38383a] text-[#98989d] hover:border-[#48484a]"
                }`}
              >
                <div className="w-2 h-2 rounded-full" style={{ backgroundColor: amc.color_hex || "#666" }} />
                {amc.display_name || amc.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Chart */}
      <div className="card p-4 md:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <h2 className="text-[15px] font-semibold text-[#f5f5f7]">
              {metricConfig[metric].label} Over Time {rollingLabel !== "Latest" ? `(${rollingLabel})` : ""}
            </h2>
            <p className="text-[12px] text-[#636366] mt-0.5">
              {category !== "all" ? parentCategories.find((c) => c.value === category)?.label : "Overall"} · {selectedAmcs.length} AMCs · {filteredDates.length} months
            </p>
          </div>
          {/* Time range toggle for chart */}
          <div className="flex bg-[#1c1c1e] rounded-full p-0.5 border border-[#38383a] overflow-x-auto">
            {TIME_RANGES.map((tr) => (
              <button key={tr.label} onClick={() => setChartTimeRange(tr.months)}
                className={`px-2.5 md:px-3 py-[5px] rounded-full text-[10px] md:text-[11px] font-semibold transition-all whitespace-nowrap ${
                  chartTimeRange === tr.months ? "bg-[#f5f5f7] text-[#1c1c1e]" : "text-[#98989d] hover:text-[#f5f5f7]"
                }`}
              >{tr.label}</button>
            ))}
          </div>
        </div>
        <div className="h-[320px] md:h-[480px]">
          <ResponsiveContainer width="100%" height="100%">
            {metric === "market_share" ? (
              <AreaChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e2" vertical={false} />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: "#686b72" }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: "#686b72" }} axisLine={false} tickLine={false} domain={[0, "auto"]} />
                <Tooltip contentStyle={tooltipStyle}
                  // @ts-expect-error -- recharts 3.9 types `value` as ValueType; the old site's (recharts 3.7) number formatter is kept verbatim
                  formatter={(value: number | undefined) => value !== undefined ? metricConfig[metric].format(value) : "—"} />
                <Legend wrapperStyle={{ fontSize: "11px", paddingTop: "16px" }} />
                {selectedAmcs.map((amcId) => {
                  const amc = amcs.find((a) => a.id === amcId);
                  if (!amc) return null;
                  return (
                    <Area key={amc.id} type="monotone" dataKey={amc.name} stackId="1"
                      stroke={amc.color_hex || "#0a84ff"} fill={amc.color_hex || "#0a84ff"} fillOpacity={0.3} strokeWidth={1.5} connectNulls />
                  );
                })}
              </AreaChart>
            ) : (
              <LineChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e2" vertical={false} />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: "#686b72" }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: "#686b72" }} axisLine={false} tickLine={false}
                  reversed={metric === "rank"} domain={metric === "rank" ? [1, "auto"] : ["auto", "auto"]} />
                <Tooltip contentStyle={tooltipStyle}
                  // @ts-expect-error -- recharts 3.9 types `value` as ValueType; the old site's (recharts 3.7) number formatter is kept verbatim
                  formatter={(value: number | undefined) => value !== undefined ? metricConfig[metric].format(value) : "—"} />
                <Legend wrapperStyle={{ fontSize: "11px", paddingTop: "16px" }} />
                {selectedAmcs.map((amcId) => {
                  const amc = amcs.find((a) => a.id === amcId);
                  if (!amc) return null;
                  return (
                    <Line key={amc.id} type="monotone" dataKey={amc.name}
                      stroke={amc.color_hex || "#0a84ff"} strokeWidth={1.8} dot={false}
                      activeDot={{ r: 3.5, strokeWidth: 0, fill: amc.color_hex || "#0a84ff" }} connectNulls />
                  );
                })}
              </LineChart>
            )}
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
