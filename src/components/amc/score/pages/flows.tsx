// Ported from tusk-amc-dashboard @ 8eb55f9 (src/app/(app)/flows/page.tsx) -- AMC Score.
// Logic and figures unchanged. Changes: imports point at src/lib/score; next/link is
// the in-tab ScoreLink; chart grid/axis colours lightened for the AMC Analytics theme.
/* eslint-disable react-hooks/set-state-in-effect, react-hooks/static-components -- ported verbatim from the old site (linted with eslint-config-next 15, which predates these rules); left unchanged so the pages behave exactly as they do there. */
"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import { createSupabaseBrowser } from "@/lib/score/client";
import type { AMC, SnapshotDate } from "@/lib/score/types";
import {
  XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend,
  ReferenceLine, LineChart, Line,
} from "recharts";
import { ArrowUpDown, ArrowUp, ArrowDown } from "lucide-react";
import { tooltipStyle, CAT_COLORS, fmtCr, fmtNum, fmtPctSigned, formatSnapshotLabel } from "@/lib/score/shared-ui";
import { safeQuery, safeQueryAll } from "@/lib/score/supabase-query";

type SortKey = "aum_from" | "aum_to" | "aum_change" | "aum_change_pct" | "net_flow" | "flow_pct" | "m2m_gain" | "m2m_pct";
type SortDir = "asc" | "desc";

interface FlowRow {
  amc_id: string;
  parent_category: string;
  aum_from: number;
  aum_to: number;
  aum_change: number;
  net_flow: number | null;
  m2m_gain: number | null;
  schemes_with_nav: number;
  schemes_total: number;
}

interface FundDetail {
  scheme_name: string;
  parent_category: string;
  fund_category_name: string;
  aum_from: number;
  aum_to: number;
  aum_change: number;
  net_flow: number | null;
  m2m_gain: number | null;
  has_nav: boolean;
}

interface MomentumRow {
  amc_name: string;
  period_to: string;
  flow_pct: number | null;
  m2m_pct: number | null;
  total_pct: number | null;
}

interface AmcSummary {
  amc_id: string;
  name: string;
  display_name: string;
  color: string;
  aum_from: number;
  aum_to: number;
  aum_change: number;
  net_flow: number | null;
  m2m_gain: number | null;
  nav_coverage: number;
  schemes_total: number;
  categories: FlowRow[];
}

const DEFAULT_CHART_AMCS = ["HDFC", "ICICI", "Motilal", "Nippon", "Aditya", "Canara"];
const MOMENTUM_PERIODS = [
  { label: "3M", months: 3 },
  { label: "6M", months: 6 },
  { label: "12M", months: 12 },
  { label: "All", months: 999 },
];

export default function FlowsPage() {
  const [amcs, setAmcs] = useState<AMC[]>([]);
  const [snapshots, setSnapshots] = useState<SnapshotDate[]>([]);
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");
  const [flows, setFlows] = useState<FlowRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingFlows, setLoadingFlows] = useState(false);
  const [chartAmcNames, setChartAmcNames] = useState<Set<string>>(new Set(DEFAULT_CHART_AMCS));
  const [showAmcFilter, setShowAmcFilter] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string | null>("equity"); // default to equity
  const [sortKey, setSortKey] = useState<SortKey>("net_flow");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [expandedAmc, setExpandedAmc] = useState<string | null>(null);
  const [expandedCat, setExpandedCat] = useState<string | null>(null); // "amcId:category"
  const [fundDetails, setFundDetails] = useState<Record<string, FundDetail[]>>({}); // key: "amcId:category"
  const [loadingDetail, setLoadingDetail] = useState<string | null>(null);
  const [momentumData, setMomentumData] = useState<MomentumRow[]>([]);
  const [loadingMomentum, setLoadingMomentum] = useState(false);
  const [momentumMonths, setMomentumMonths] = useState(6);
  const [momentumMetric, setMomentumMetric] = useState<"flow_pct" | "m2m_pct" | "total_pct">("flow_pct");
  const supabase = useMemo(() => createSupabaseBrowser(), []);

  // Load AMCs + available snapshot dates
  const loadInitial = useCallback(async () => {
    const [amcData, snapDates] = await Promise.all([
      safeQuery<AMC>(supabase.from("amcs").select("*").eq("is_active", true).order("name"), [], "amcs"),
      safeQuery<SnapshotDate>(supabase.rpc("get_snapshot_dates" as string), [], "snapshot_dates"),
    ]);

    setAmcs(amcData);
    setSnapshots(snapDates);

    if (snapDates.length >= 2) {
      setDateTo(snapDates[0].snapshot_date);   // latest (MTD or most recent)
      setDateFrom(snapDates[1].snapshot_date); // second-to-last snapshot
    }
    setLoading(false);
  }, [supabase]);

  useEffect(() => { loadInitial(); }, [loadInitial]);

  // Fetch flow momentum data
  const fetchMomentum = useCallback(async (category: string | null) => {
    setLoadingMomentum(true);
    // Paginated: 21 AMCs × ~50 consecutive-month pairs exceeds PostgREST's 1000-row cap,
    // which would silently truncate the newest periods.
    const result = await safeQueryAll<MomentumRow>(
      (from, to) => supabase.rpc("compute_flow_momentum" as string, { p_category: category }).range(from, to),
      "compute_flow_momentum"
    );
    setMomentumData(result);
    setLoadingMomentum(false);
  }, [supabase]);

  // Refetch momentum when category changes
  useEffect(() => { fetchMomentum(selectedCategory); }, [selectedCategory, fetchMomentum]);

  // Index snapshot metadata by date for fast lookup. Hoisted above momentumChartData
  // and formatDateLabel since both consume it.
  const snapshotByDate = useMemo(() => {
    const map = new Map<string, SnapshotDate>();
    snapshots.forEach((s) => map.set(s.snapshot_date, s));
    return map;
  }, [snapshots]);

  // Transform momentum data into chart-friendly format: one row per period, one key per AMC
  const momentumChartData = useMemo(() => {
    const withPct = momentumData.filter((r) => r[momentumMetric] != null && chartAmcNames.has(r.amc_name));
    const allPeriods = [...new Set(withPct.map((r) => r.period_to))].sort();
    const cutoffPeriods = momentumMonths >= 999 ? allPeriods : allPeriods.slice(-momentumMonths);
    const filtered = withPct.filter((r) => cutoffPeriods.includes(r.period_to));
    const periods = cutoffPeriods;
    return periods.map((p) => {
      const meta = snapshotByDate.get(p);
      const row: Record<string, number | string> = {
        period: formatSnapshotLabel(p, { source: meta?.source, isFrozen: meta?.is_frozen }),
      };
      filtered.filter((r) => r.period_to === p).forEach((r) => {
        const amc = amcs.find((a) => a.name === r.amc_name);
        row[amc?.display_name || r.amc_name] = r[momentumMetric] as number;
      });
      return row;
    });
  }, [momentumData, chartAmcNames, amcs, momentumMonths, momentumMetric, snapshotByDate]);

  // AMC names present in the momentum chart data (for line colors)
  const momentumAmcNames = useMemo(() => {
    const names = new Set<string>();
    momentumChartData.forEach((row) => {
      Object.keys(row).filter((k) => k !== "period").forEach((k) => names.add(k));
    });
    return [...names].sort();
  }, [momentumChartData]);

  // Consistent colors for AMC lines
  const LINE_COLORS = ["#0a84ff", "#30d158", "#ff9f0a", "#ff453a", "#bf5af2", "#ff375f", "#64d2ff", "#ffd60a", "#ac8e68", "#98989d"];

  // Fetch flows when dates change
  const fetchFlows = useCallback(async () => {
    if (!dateFrom || !dateTo || dateFrom === dateTo) return;
    setLoadingFlows(true);
    setExpandedAmc(null);
    setExpandedCat(null);
    setFundDetails({});
    const flowResult = await safeQuery<FlowRow>(
      supabase.rpc("compute_flows" as string, { p_date_from: dateFrom, p_date_to: dateTo }),
      [], "compute_flows"
    );
    setFlows(flowResult);
    setLoadingFlows(false);
  }, [dateFrom, dateTo, supabase]);

  useEffect(() => { fetchFlows(); }, [fetchFlows]);

  // Fetch fund-level detail on category expand
  const fetchFundDetail = useCallback(async (amcId: string, parentCategory: string) => {
    const key = `${amcId}:${parentCategory}`;
    if (fundDetails[key]) return; // already loaded
    setLoadingDetail(key);
    const detailResult = await safeQuery<FundDetail>(
      supabase.rpc("compute_flows_detail" as string, {
        p_date_from: dateFrom,
        p_date_to: dateTo,
        p_amc_id: amcId,
        p_parent_category: parentCategory,
      }),
      [], "compute_flows_detail"
    );
    setFundDetails((prev) => ({ ...prev, [key]: detailResult }));
    setLoadingDetail(null);
  }, [dateFrom, dateTo, fundDetails, supabase]);

  // All unique categories present in data (unfiltered)
  const allCategories = useMemo(() => {
    const cats = new Set<string>();
    flows.forEach((f) => cats.add(f.parent_category));
    return ["equity", "debt", "hybrid", "solution", "other"].filter((c) => cats.has(c));
  }, [flows]);

  // Filtered flows based on selected category
  const filteredFlows = useMemo(() => {
    if (!selectedCategory) return flows;
    return flows.filter((f) => f.parent_category === selectedCategory);
  }, [flows, selectedCategory]);

  // Aggregate by AMC
  const amcSummaries = useMemo((): AmcSummary[] => {
    const map = new Map<string, FlowRow[]>();
    filteredFlows.forEach((f) => {
      if (!map.has(f.amc_id)) map.set(f.amc_id, []);
      map.get(f.amc_id)!.push(f);
    });

    const summaries: AmcSummary[] = [];
    map.forEach((rows, amcId) => {
      const amc = amcs.find((a) => a.id === amcId);
      if (!amc) return;

      const aumFrom = rows.reduce((s, r) => s + (r.aum_from || 0), 0);
      const aumTo = rows.reduce((s, r) => s + (r.aum_to || 0), 0);
      const aumChange = rows.reduce((s, r) => s + (r.aum_change || 0), 0);
      const totalWithNav = rows.reduce((s, r) => s + r.schemes_with_nav, 0);
      const totalSchemes = rows.reduce((s, r) => s + r.schemes_total, 0);

      const hasFlow = rows.some((r) => r.net_flow != null);
      const netFlow = hasFlow ? rows.reduce((s, r) => s + (r.net_flow || 0), 0) : null;
      const m2mGain = hasFlow ? rows.reduce((s, r) => s + (r.m2m_gain || 0), 0) : null;

      summaries.push({
        amc_id: amcId,
        name: amc.name,
        display_name: amc.display_name,
        color: amc.color_hex || "#6366f1",
        aum_from: aumFrom,
        aum_to: aumTo,
        aum_change: aumChange,
        net_flow: netFlow,
        m2m_gain: m2mGain,
        nav_coverage: totalSchemes > 0 ? totalWithNav / totalSchemes : 0,
        schemes_total: totalSchemes,
        categories: rows.sort((a, b) => (b.aum_to || 0) - (a.aum_to || 0)),
      });
    });

    // Sort by selected column
    return summaries.sort((a, b) => {
      const getValue = (s: AmcSummary): number => {
        switch (sortKey) {
          case "aum_from": return s.aum_from;
          case "aum_to": return s.aum_to;
          case "aum_change": return s.aum_change;
          case "aum_change_pct": return s.aum_from > 0 ? s.aum_change / s.aum_from : -Infinity;
          case "net_flow": return s.net_flow ?? -Infinity;
          case "flow_pct": return s.net_flow != null && s.aum_from > 0 ? s.net_flow / s.aum_from : -Infinity;
          case "m2m_gain": return s.m2m_gain ?? -Infinity;
          case "m2m_pct": return s.m2m_gain != null && s.aum_from > 0 ? s.m2m_gain / s.aum_from : -Infinity;
          default: return s.aum_change;
        }
      };
      const aVal = getValue(a);
      const bVal = getValue(b);
      return sortDir === "desc" ? bVal - aVal : aVal - bVal;
    });
  }, [filteredFlows, amcs, sortKey, sortDir]);

  // Chart data — filtered by selected AMCs, always shows Flow vs M2M
  const hasAnyFlowData = amcSummaries.some((s) => s.net_flow != null);

  const formatDateLabel = useCallback((d: string) => {
    const meta = snapshotByDate.get(d);
    return formatSnapshotLabel(d, { source: meta?.source, isFrozen: meta?.is_frozen });
  }, [snapshotByDate]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir(sortDir === "desc" ? "asc" : "desc");
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  const SortIcon = ({ col }: { col: SortKey }) => {
    if (sortKey !== col) return <ArrowUpDown className="w-3 h-3 text-[#48484a] inline ml-0.5" />;
    return sortDir === "desc"
      ? <ArrowDown className="w-3 h-3 text-[#0a84ff] inline ml-0.5" />
      : <ArrowUp className="w-3 h-3 text-[#0a84ff] inline ml-0.5" />;
  };

  const toggleCategory = (amcId: string, category: string) => {
    const key = `${amcId}:${category}`;
    if (expandedCat === key) {
      setExpandedCat(null);
    } else {
      setExpandedCat(key);
      fetchFundDetail(amcId, category);
    }
  };

  if (loading) return (
    <div className="flex items-center justify-center h-[60vh]">
      <div className="w-6 h-6 border-2 border-[#48484a] border-t-[#f5f5f7] rounded-full animate-spin" />
    </div>
  );

  return (
    <div className="animate-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-6 gap-3">
        <div>
          <h1 className="text-[24px] md:text-[28px] font-bold tracking-[-0.03em] text-[#f5f5f7]">Flows</h1>
          <p className="text-[13px] text-[#98989d] mt-1">AUM decomposition — net flows vs market gains by AMC</p>
        </div>

        {/* Period selector */}
        <div className="flex items-center gap-2 self-start flex-wrap">
          <select
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="bg-[#1c1c1e] border border-[#38383a] rounded-xl px-3 py-2 text-[12px] text-[#f5f5f7] focus:outline-none focus:border-[#0a84ff]"
          >
            {snapshots.map((s) => (
              <option key={s.snapshot_date} value={s.snapshot_date}>{formatDateLabel(s.snapshot_date)}</option>
            ))}
          </select>
          <span className="text-[12px] text-[#636366]">→</span>
          <select
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="bg-[#1c1c1e] border border-[#38383a] rounded-xl px-3 py-2 text-[12px] text-[#f5f5f7] focus:outline-none focus:border-[#0a84ff]"
          >
            {snapshots.map((s) => (
              <option key={s.snapshot_date} value={s.snapshot_date}>{formatDateLabel(s.snapshot_date)}</option>
            ))}
          </select>
        </div>
      </div>

      {/* NAV coverage warning */}
      {!hasAnyFlowData && flows.length > 0 && (
        <div className="card p-4 mb-6 border-l-4 border-l-[#ff9f0a]">
          <p className="text-[13px] text-[#ff9f0a] font-medium">Flow / M2M split unavailable — NAV data missing</p>
          <p className="text-[12px] text-[#98989d] mt-1">
            Showing ΔAUM only. Both snapshots need per-scheme NAV loaded to decompose flows vs market gains.
          </p>
        </div>
      )}

      {loadingFlows ? (
        <div className="flex items-center justify-center h-[40vh]">
          <div className="w-6 h-6 border-2 border-[#48484a] border-t-[#f5f5f7] rounded-full animate-spin" />
        </div>
      ) : flows.length === 0 ? (
        <div className="card p-8 text-center">
          <p className="text-[#636366] text-[14px]">No data available for the selected period</p>
          <p className="text-[#48484a] text-[12px] mt-2">Select two different snapshot dates to compare</p>
        </div>
      ) : (
        <>
          {/* Category filter chips */}
          <div className="flex items-center gap-1.5 mb-4 flex-wrap">
            <button
              onClick={() => setSelectedCategory(null)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-medium transition-all ${
                !selectedCategory ? "bg-[#f5f5f7] text-[#1c1c1e]" : "bg-[#2c2c2e] text-[#98989d] hover:text-[#f5f5f7]"
              }`}
            >All Categories</button>
            {allCategories.map((cat) => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(selectedCategory === cat ? null : cat)}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-medium transition-all capitalize flex items-center gap-1.5 ${
                  selectedCategory === cat
                    ? "text-[#1c1c1e] shadow-sm"
                    : "bg-[#2c2c2e] text-[#98989d] hover:text-[#f5f5f7]"
                }`}
                style={selectedCategory === cat ? { background: CAT_COLORS[cat] } : {}}
              >
                <div className="w-1.5 h-1.5 rounded-full" style={{ background: selectedCategory === cat ? "#1c1c1e" : CAT_COLORS[cat] }} />
                {cat}
              </button>
            ))}
          </div>

          {/* Flow Momentum Line Chart */}
          <div className="card p-4 md:p-6 mb-6">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 mb-4">
              <div>
                <h2 className="text-[15px] font-semibold text-[#f5f5f7] mb-1">Flow Momentum</h2>
                <p className="text-[12px] text-[#636366]">
                  Monthly % of starting AUM · {selectedCategory ? selectedCategory.charAt(0).toUpperCase() + selectedCategory.slice(1) : "All categories"}
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {/* AMC filter */}
                <div className="relative">
                  <button
                    onClick={() => setShowAmcFilter(!showAmcFilter)}
                    className="px-3 py-1.5 rounded-lg text-[11px] font-medium bg-[#2c2c2e] text-[#98989d] hover:text-[#f5f5f7] transition-all"
                  >
                    {chartAmcNames.size === amcs.length ? "All AMCs" : `${chartAmcNames.size} AMCs`} ▾
                  </button>
                  {showAmcFilter && (
                    <div className="absolute right-0 top-9 bg-[#2c2c2e] border border-[#48484a] rounded-xl shadow-2xl z-20 p-2 w-52 max-h-72 overflow-y-auto">
                      <div className="flex items-center gap-2 px-2 pb-2 border-b border-[#38383a] mb-1">
                        <button
                          onClick={() => setChartAmcNames(new Set(amcs.map(a => a.name)))}
                          className="text-[10px] text-[#0a84ff] hover:underline"
                        >All</button>
                        <button
                          onClick={() => setChartAmcNames(new Set(DEFAULT_CHART_AMCS))}
                          className="text-[10px] text-[#0a84ff] hover:underline"
                        >Defaults</button>
                        <button
                          onClick={() => setChartAmcNames(new Set())}
                          className="text-[10px] text-[#636366] hover:underline"
                        >None</button>
                      </div>
                      {amcs.map((a) => (
                        <label key={a.id} className="flex items-center gap-2 px-2 py-1 rounded-md hover:bg-[#38383a] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={chartAmcNames.has(a.name)}
                            onChange={(e) => {
                              const next = new Set(chartAmcNames);
                              if (e.target.checked) next.add(a.name); else next.delete(a.name);
                              setChartAmcNames(next);
                            }}
                            className="accent-[#0a84ff] w-3 h-3"
                          />
                          <span className="text-[11px] text-[#d1d1d6]">{a.display_name}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
                {/* Period toggle */}
                <div className="flex items-center gap-1 bg-[#2c2c2e] rounded-lg p-0.5">
                  {MOMENTUM_PERIODS.map((p) => (
                    <button
                      key={p.label}
                      onClick={() => setMomentumMonths(p.months)}
                      className={`px-3 py-1.5 rounded-md text-[11px] font-medium transition-all ${
                        momentumMonths === p.months
                          ? "bg-[#3a3a3c] text-[#f5f5f7] shadow-sm"
                          : "text-[#98989d] hover:text-[#f5f5f7]"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            {/* Metric toggle: Total / Net Flow / M2M */}
            <div className="flex items-center gap-1 mb-4 bg-[#2c2c2e] rounded-lg p-0.5 self-start w-fit">
              {([
                { key: "total_pct" as const, label: "Total %" },
                { key: "flow_pct" as const, label: "Net Flow %" },
                { key: "m2m_pct" as const, label: "M2M %" },
              ]).map((m) => (
                <button
                  key={m.key}
                  onClick={() => setMomentumMetric(m.key)}
                  className={`px-3 py-1.5 rounded-md text-[11px] font-medium transition-all ${
                    momentumMetric === m.key
                      ? "bg-[#3a3a3c] text-[#f5f5f7] shadow-sm"
                      : "text-[#98989d] hover:text-[#f5f5f7]"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            {loadingMomentum ? (
              <div className="flex items-center justify-center h-[280px]">
                <div className="w-5 h-5 border-2 border-[#48484a] border-t-[#f5f5f7] rounded-full animate-spin" />
              </div>
            ) : momentumChartData.length === 0 ? (
              <div className="flex items-center justify-center h-[280px]">
                <p className="text-[12px] text-[#636366]">No momentum data available (needs NAV in consecutive months)</p>
              </div>
            ) : (
              <div className="h-[320px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={momentumChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e2" vertical={false} />
                    <XAxis dataKey="period" tick={{ fontSize: 10, fill: "#686b72" }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 10, fill: "#686b72" }} axisLine={false} tickLine={false} unit="%" />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      // @ts-expect-error -- recharts 3.9 types `value` as ValueType; the old site's (recharts 3.7) number formatter is kept verbatim
                      formatter={(v: number | undefined, name?: string) => [v != null ? `${v}%` : "—", name || ""]}
                    />
                    <Legend wrapperStyle={{ fontSize: "10px", paddingTop: "8px" }} />
                    <ReferenceLine y={0} stroke="#9a9ca3" strokeDasharray="3 3" />
                    {momentumAmcNames.map((name, i) => (
                      <Line
                        key={name}
                        type="monotone"
                        dataKey={name}
                        stroke={LINE_COLORS[i % LINE_COLORS.length]}
                        strokeWidth={2}
                        dot={{ r: 3 }}
                        connectNulls={false}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Table with two-level drill-down */}
          <div className="card p-0 overflow-hidden">
            <div className="px-4 md:px-6 pt-5 pb-3">
              <h2 className="text-[15px] font-semibold text-[#f5f5f7]">AMC Flow Summary</h2>
              <p className="text-[12px] text-[#636366] mt-0.5">
                {formatDateLabel(dateFrom)} → {formatDateLabel(dateTo)} · {selectedCategory ? selectedCategory.charAt(0).toUpperCase() + selectedCategory.slice(1) : "All Categories"} · AMC → Category → Funds
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[12px]">
                <thead>
                  <tr className="text-[10px] text-[#636366] font-medium border-b border-[#38383a]">
                    <th className="text-left py-2 px-4 md:px-6 sticky left-0 bg-[#1c1c1e] z-10">Name</th>
                    <th className="text-right py-2 px-3 cursor-pointer hover:text-[#f5f5f7] select-none" onClick={() => handleSort("aum_from")}>AUM Start <SortIcon col="aum_from" /></th>
                    <th className="text-right py-2 px-3 cursor-pointer hover:text-[#f5f5f7] select-none" onClick={() => handleSort("aum_to")}>AUM End <SortIcon col="aum_to" /></th>
                    <th className="text-right py-2 px-3 cursor-pointer hover:text-[#f5f5f7] select-none" onClick={() => handleSort("aum_change")}>ΔAUM <SortIcon col="aum_change" /></th>
                    <th className="text-right py-2 px-3 cursor-pointer hover:text-[#f5f5f7] select-none" onClick={() => handleSort("aum_change_pct")}>ΔAUM % <SortIcon col="aum_change_pct" /></th>
                    {hasAnyFlowData && (
                      <>
                        <th className="text-right py-2 px-3 cursor-pointer hover:text-[#f5f5f7] select-none" onClick={() => handleSort("net_flow")}>Net Flow <SortIcon col="net_flow" /></th>
                        <th className="text-right py-2 px-3 cursor-pointer hover:text-[#f5f5f7] select-none" onClick={() => handleSort("flow_pct")}>Flow % <SortIcon col="flow_pct" /></th>
                        <th className="text-right py-2 px-3 cursor-pointer hover:text-[#f5f5f7] select-none" onClick={() => handleSort("m2m_gain")}>M2M <SortIcon col="m2m_gain" /></th>
                        <th className="text-right py-2 px-3 cursor-pointer hover:text-[#f5f5f7] select-none" onClick={() => handleSort("m2m_pct")}>M2M % <SortIcon col="m2m_pct" /></th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {amcSummaries.map((s) => {
                    const isExpanded = expandedAmc === s.amc_id;
                    return (
                      <>{/* AMC row */}
                        <tr
                          key={s.amc_id}
                          onClick={() => { setExpandedAmc(isExpanded ? null : s.amc_id); setExpandedCat(null); }}
                          className="border-b border-[#2c2c2e] cursor-pointer hover:bg-[#2c2c2e]/40 transition-colors"
                        >
                          <td className="py-2.5 px-4 md:px-6 font-medium text-[#f5f5f7] sticky left-0 bg-[#1c1c1e] z-10">
                            <div className="flex items-center gap-2">
                              <div className="w-2 h-2 rounded-full shrink-0" style={{ background: s.color }} />
                              <span>{s.display_name}</span>
                              <span className="text-[10px] text-[#48484a] ml-auto">{isExpanded ? "▼" : "▶"}</span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-[#d1d1d6]">{fmtNum(Math.round(s.aum_from))}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-[#d1d1d6]">{fmtNum(Math.round(s.aum_to))}</td>
                          <td className={`py-2.5 px-3 text-right font-mono font-semibold ${s.aum_change >= 0 ? "text-[#30d158]" : "text-[#ff453a]"}`}>
                            {fmtCr(Math.round(s.aum_change))}
                          </td>
                          <td className={`py-2.5 px-3 text-right font-mono text-[11px] ${s.aum_change >= 0 ? "text-[#30d158]" : "text-[#ff453a]"}`}>
                            {s.aum_from > 0 ? fmtPctSigned(s.aum_change / s.aum_from) : "—"}
                          </td>
                          {hasAnyFlowData && (
                            <>
                              <td className={`py-2.5 px-3 text-right font-mono font-semibold ${(s.net_flow ?? 0) >= 0 ? "text-[#0a84ff]" : "text-[#ff453a]"}`}>
                                {s.net_flow != null ? fmtCr(Math.round(s.net_flow)) : "—"}
                              </td>
                              <td className={`py-2.5 px-3 text-right font-mono text-[11px] ${(s.net_flow ?? 0) >= 0 ? "text-[#0a84ff]" : "text-[#ff453a]"}`}>
                                {s.net_flow != null && s.aum_from > 0 ? fmtPctSigned(s.net_flow / s.aum_from) : "—"}
                              </td>
                              <td className={`py-2.5 px-3 text-right font-mono ${(s.m2m_gain ?? 0) >= 0 ? "text-[#30d158]" : "text-[#ff453a]"}`}>
                                {s.m2m_gain != null ? fmtCr(Math.round(s.m2m_gain)) : "—"}
                              </td>
                              <td className={`py-2.5 px-3 text-right font-mono text-[11px] ${(s.m2m_gain ?? 0) >= 0 ? "text-[#30d158]" : "text-[#ff453a]"}`}>
                                {s.m2m_gain != null && s.aum_from > 0 ? fmtPctSigned(s.m2m_gain / s.aum_from) : "—"}
                              </td>
                            </>
                          )}
                        </tr>

                        {/* Category rows */}
                        {isExpanded && s.categories.map((cat) => {
                          const catKey = `${s.amc_id}:${cat.parent_category}`;
                          const isCatExpanded = expandedCat === catKey;
                          const details = fundDetails[catKey];
                          return (
                            <>{/* Category row */}
                              <tr
                                key={catKey}
                                onClick={(e) => { e.stopPropagation(); toggleCategory(s.amc_id, cat.parent_category); }}
                                className="border-b border-[#2c2c2e] bg-[#1c1c1e]/60 cursor-pointer hover:bg-[#2c2c2e]/30 transition-colors"
                              >
                                <td className="py-2 px-4 md:px-6 pl-10 sticky left-0 bg-[#1c1c1e]/60 z-10">
                                  <div className="flex items-center gap-2">
                                    <div className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: CAT_COLORS[cat.parent_category] || "#636366" }} />
                                    <span className="text-[11px] text-[#98989d] capitalize">{cat.parent_category}</span>
                                    <span className="text-[9px] text-[#48484a] ml-auto">{isCatExpanded ? "▼" : "▶"}</span>
                                  </div>
                                </td>
                                <td className="py-2 px-3 text-right font-mono text-[11px] text-[#636366]">{fmtNum(Math.round(cat.aum_from))}</td>
                                <td className="py-2 px-3 text-right font-mono text-[11px] text-[#636366]">{fmtNum(Math.round(cat.aum_to))}</td>
                                <td className={`py-2 px-3 text-right font-mono text-[11px] font-medium ${cat.aum_change >= 0 ? "text-[#30d158]" : "text-[#ff453a]"}`}>
                                  {fmtCr(Math.round(cat.aum_change))}
                                </td>
                                <td className={`py-2 px-3 text-right font-mono text-[10px] ${cat.aum_change >= 0 ? "text-[#30d158]" : "text-[#ff453a]"}`}>
                                  {cat.aum_from > 0 ? fmtPctSigned(cat.aum_change / cat.aum_from) : "—"}
                                </td>
                                {hasAnyFlowData && (
                                  <>
                                    <td className={`py-2 px-3 text-right font-mono text-[11px] ${(cat.net_flow ?? 0) >= 0 ? "text-[#0a84ff]" : "text-[#ff453a]"}`}>
                                      {cat.net_flow != null ? fmtCr(Math.round(cat.net_flow)) : "—"}
                                    </td>
                                    <td className={`py-2 px-3 text-right font-mono text-[10px] ${(cat.net_flow ?? 0) >= 0 ? "text-[#0a84ff]" : "text-[#ff453a]"}`}>
                                      {cat.net_flow != null && cat.aum_from > 0 ? fmtPctSigned(cat.net_flow / cat.aum_from) : "—"}
                                    </td>
                                    <td className={`py-2 px-3 text-right font-mono text-[11px] ${(cat.m2m_gain ?? 0) >= 0 ? "text-[#30d158]" : "text-[#ff453a]"}`}>
                                      {cat.m2m_gain != null ? fmtCr(Math.round(cat.m2m_gain)) : "—"}
                                    </td>
                                    <td className={`py-2 px-3 text-right font-mono text-[10px] ${(cat.m2m_gain ?? 0) >= 0 ? "text-[#30d158]" : "text-[#ff453a]"}`}>
                                      {cat.m2m_gain != null && cat.aum_from > 0 ? fmtPctSigned(cat.m2m_gain / cat.aum_from) : "—"}
                                    </td>
                                  </>
                                )}
                              </tr>

                              {/* Fund-level rows */}
                              {isCatExpanded && (
                                loadingDetail === catKey ? (
                                  <tr key={`${catKey}-loading`} className="border-b border-[#2c2c2e]">
                                    <td colSpan={hasAnyFlowData ? 10 : 5} className="py-3 text-center">
                                      <div className="w-4 h-4 border-2 border-[#48484a] border-t-[#f5f5f7] rounded-full animate-spin inline-block" />
                                    </td>
                                  </tr>
                                ) : details ? details.map((fund, fi) => (
                                  <tr key={`${catKey}-${fi}`} className="border-b border-[#2c2c2e]/50 bg-[#1c1c1e]/30">
                                    <td className="py-1.5 px-4 md:px-6 pl-16 sticky left-0 bg-[#1c1c1e]/30 z-10">
                                      <span className="text-[10px] text-[#636366]">{fund.scheme_name}</span>
                                    </td>
                                    <td className="py-1.5 px-3 text-right font-mono text-[10px] text-[#48484a]">{fmtNum(Math.round(fund.aum_from))}</td>
                                    <td className="py-1.5 px-3 text-right font-mono text-[10px] text-[#48484a]">{fmtNum(Math.round(fund.aum_to))}</td>
                                    <td className={`py-1.5 px-3 text-right font-mono text-[10px] ${fund.aum_change >= 0 ? "text-[#30d158]" : "text-[#ff453a]"}`}>
                                      {fmtCr(Math.round(fund.aum_change))}
                                    </td>
                                    <td className={`py-1.5 px-3 text-right font-mono text-[9px] ${fund.aum_change >= 0 ? "text-[#30d158]" : "text-[#ff453a]"}`}>
                                      {fund.aum_from > 0 ? fmtPctSigned(fund.aum_change / fund.aum_from) : "—"}
                                    </td>
                                    {hasAnyFlowData && (
                                      <>
                                        <td className={`py-1.5 px-3 text-right font-mono text-[10px] ${(fund.net_flow ?? 0) >= 0 ? "text-[#0a84ff]" : "text-[#ff453a]"}`}>
                                          {fund.net_flow != null ? fmtCr(Math.round(fund.net_flow)) : "—"}
                                        </td>
                                        <td className={`py-1.5 px-3 text-right font-mono text-[9px] ${(fund.net_flow ?? 0) >= 0 ? "text-[#0a84ff]" : "text-[#ff453a]"}`}>
                                          {fund.net_flow != null && fund.aum_from > 0 ? fmtPctSigned(fund.net_flow / fund.aum_from) : "—"}
                                        </td>
                                        <td className={`py-1.5 px-3 text-right font-mono text-[10px] ${(fund.m2m_gain ?? 0) >= 0 ? "text-[#30d158]" : "text-[#ff453a]"}`}>
                                          {fund.m2m_gain != null ? fmtCr(Math.round(fund.m2m_gain)) : "—"}
                                        </td>
                                        <td className={`py-1.5 px-3 text-right font-mono text-[9px] ${(fund.m2m_gain ?? 0) >= 0 ? "text-[#30d158]" : "text-[#ff453a]"}`}>
                                          {fund.m2m_gain != null && fund.aum_from > 0 ? fmtPctSigned(fund.m2m_gain / fund.aum_from) : "—"}
                                        </td>
                                      </>
                                    )}
                                  </tr>
                                )) : null
                              )}
                            </>
                          );
                        })}
                      </>
                    );
                  })}
                  {/* Totals row */}
                  {amcSummaries.length > 0 && (() => {
                    const totAumFrom = amcSummaries.reduce((s, a) => s + a.aum_from, 0);
                    const totAumTo = amcSummaries.reduce((s, a) => s + a.aum_to, 0);
                    const totChange = amcSummaries.reduce((s, a) => s + a.aum_change, 0);
                    const totFlow = hasAnyFlowData ? amcSummaries.reduce((s, a) => s + (a.net_flow ?? 0), 0) : null;
                    const totM2M = hasAnyFlowData ? amcSummaries.reduce((s, a) => s + (a.m2m_gain ?? 0), 0) : null;
                    return (
                      <tr className="border-t-2 border-[#48484a] bg-[#2c2c2e]/30">
                        <td className="py-3 px-4 md:px-6 font-bold text-[#f5f5f7] text-[13px] sticky left-0 bg-[#2c2c2e]/30 z-10">
                          Total{selectedCategory ? ` (${selectedCategory})` : ""}
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-bold text-[#f5f5f7]">{fmtNum(Math.round(totAumFrom))}</td>
                        <td className="py-3 px-3 text-right font-mono font-bold text-[#f5f5f7]">{fmtNum(Math.round(totAumTo))}</td>
                        <td className={`py-3 px-3 text-right font-mono font-bold ${totChange >= 0 ? "text-[#30d158]" : "text-[#ff453a]"}`}>
                          {fmtCr(Math.round(totChange))}
                        </td>
                        <td className={`py-3 px-3 text-right font-mono text-[11px] font-bold ${totChange >= 0 ? "text-[#30d158]" : "text-[#ff453a]"}`}>
                          {totAumFrom > 0 ? fmtPctSigned(totChange / totAumFrom) : "—"}
                        </td>
                        {hasAnyFlowData && (
                          <>
                            <td className={`py-3 px-3 text-right font-mono font-bold ${(totFlow ?? 0) >= 0 ? "text-[#0a84ff]" : "text-[#ff453a]"}`}>
                              {totFlow != null ? fmtCr(Math.round(totFlow)) : "—"}
                            </td>
                            <td className={`py-3 px-3 text-right font-mono text-[11px] font-bold ${(totFlow ?? 0) >= 0 ? "text-[#0a84ff]" : "text-[#ff453a]"}`}>
                              {totFlow != null && totAumFrom > 0 ? fmtPctSigned(totFlow / totAumFrom) : "—"}
                            </td>
                            <td className={`py-3 px-3 text-right font-mono font-bold ${(totM2M ?? 0) >= 0 ? "text-[#30d158]" : "text-[#ff453a]"}`}>
                              {totM2M != null ? fmtCr(Math.round(totM2M)) : "—"}
                            </td>
                            <td className={`py-3 px-3 text-right font-mono text-[11px] font-bold ${(totM2M ?? 0) >= 0 ? "text-[#30d158]" : "text-[#ff453a]"}`}>
                              {totM2M != null && totAumFrom > 0 ? fmtPctSigned(totM2M / totAumFrom) : "—"}
                            </td>
                          </>
                        )}
                      </tr>
                    );
                  })()}
                </tbody>
              </table>
            </div>
            {/* Footnote: coverage info */}
            {hasAnyFlowData && (
              <div className="px-4 md:px-6 py-3 border-t border-[#2c2c2e] flex items-start gap-2">
                <span className="text-[10px] text-[#48484a] leading-relaxed">
                  * ΔAUM, Net Flow, and M2M only include schemes with NAV data in both periods ({(() => {
                    const totalWith = amcSummaries.reduce((s, a) => s + a.categories.reduce((s2, c) => s2 + c.schemes_with_nav, 0), 0);
                    const totalAll = amcSummaries.reduce((s, a) => s + a.schemes_total, 0);
                    const excluded = totalAll - totalWith;
                    return `${fmtNum(totalWith)} of ${fmtNum(totalAll)} schemes covered · ${fmtNum(excluded)} excluded`;
                  })()}).
                  Excluded schemes are typically newer funds, FMPs, or index funds without consistent NAV history.
                </span>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
