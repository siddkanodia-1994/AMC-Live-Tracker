// Ported from tusk-amc-dashboard @ 8eb55f9 (src/app/(app)/amc/[slug]/page.tsx) -- AMC Score.
// Logic and figures unchanged. Changes: imports point at src/lib/score; next/link is
// the in-tab ScoreLink; chart grid/axis colours lightened for the AMC Analytics theme.
/* eslint-disable react-hooks/static-components -- ported verbatim from the old site (linted with eslint-config-next 15, which predates these rules); left unchanged so the pages behave exactly as they do there. */
"use client";

import { useEffect, useState, useMemo } from "react";
import { createSupabaseBrowser } from "@/lib/score/client";
import type { AMC, AmcScore, FundScore, FundCategory, MonthlySnapshot } from "@/lib/score/types";
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, BarChart, Bar, Cell, PieChart, Pie, ComposedChart,
} from "recharts";
import { ArrowLeft, TrendingUp, TrendingDown, ArrowUpDown } from "lucide-react";
import Link from "../score-nav";
import { tooltipStyle, CAT_COLORS } from "@/lib/score/shared-ui";
import { safeQuery, safeQueryAll } from "@/lib/score/supabase-query";
import { windowedDates, fmtDayLabel } from "@/lib/score/constants";

type AumFrequency = "monthly" | "quarterly";
type AumGrowthType = "yoy" | "qoq";
type AumMetric = "exit" | "average";

type FundSortKey = "name" | "category" | "aum" | "score" | "score6m" | "score1y" | "mktShare";

const SCORE_VIEWS = [
  { value: "overall", label: "Overall" },
  { value: "equity", label: "Equity" },
  { value: "debt", label: "Debt" },
  { value: "hybrid", label: "Hybrid" },
  { value: "solution", label: "Solution" },
  { value: "other", label: "Other" },
];

// The AMC arrives from the tab (?score=/amc/<slug>) instead of the route params.
export default function AmcDetailPage({ slug }: { slug: string }) {
  const [amc, setAmc] = useState<AMC | null>(null);
  const [scores, setScores] = useState<AmcScore[]>([]);
  const [allCatScores, setAllCatScores] = useState<AmcScore[]>([]);
  const [categoryScores, setCategoryScores] = useState<AmcScore[]>([]);
  const [fundScores, setFundScores] = useState<FundScore[]>([]);
  const [historicalFundScores, setHistoricalFundScores] = useState<FundScore[]>([]);
  const [allDates, setAllDates] = useState<string[]>([]);
  const [categories, setCategories] = useState<FundCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [scoreView, setScoreView] = useState("overall");
  const [fundSortKey, setFundSortKey] = useState<FundSortKey>("score");
  const [fundSortAsc, setFundSortAsc] = useState(false);
  const [aumFrequency, setAumFrequency] = useState<AumFrequency>("quarterly");
  const [aumGrowthType, setAumGrowthType] = useState<AumGrowthType>("yoy");
  const [aumMetric, setAumMetric] = useState<AumMetric>("exit");
  const [aumCategoryView, setAumCategoryView] = useState("overall");
  const supabase = useMemo(() => createSupabaseBrowser(), []);

  useEffect(() => {
    async function load() {
      const amcs = await safeQuery<AMC>(supabase.from("amcs").select("*").eq("is_active", true), [], "amcs");
      const found = amcs.find((a) => a.name.toLowerCase().replace(/\s+/g, "-") === slug);
      if (!found) { setLoading(false); return; }
      setAmc(found);

      const cats = await safeQuery<FundCategory>(supabase.from("fund_categories").select("*").order("name"), [], "fund_categories");
      setCategories(cats);

      const overallScores = await safeQuery<AmcScore>(
        supabase.from("amc_scores").select("*").eq("amc_id", found.id).is("parent_category", null).order("snapshot_date"),
        [], "amc_scores"
      );
      setScores(overallScores);

      // Load ALL category scores for this AMC (for the trend filter)
      const allCatData = await safeQuery<AmcScore>(
        supabase.from("amc_scores").select("*").eq("amc_id", found.id).not("parent_category", "is", null).order("snapshot_date"),
        [], "amc_scores:categories"
      );
      setAllCatScores(allCatData);

      // Get all unique snapshot dates (sorted)
      const dates = [...new Set(overallScores.map((s) => s.snapshot_date))].sort();
      setAllDates(dates);

      const latestDate = dates[dates.length - 1];
      if (latestDate) {
        const latestCatScores = allCatData.filter((s) => s.snapshot_date === latestDate);
        setCategoryScores(latestCatScores);
        const funds = await safeQuery<FundScore>(
          supabase.from("fund_scores").select("*").eq("amc_id", found.id).eq("snapshot_date", latestDate).order("final_score", { ascending: false, nullsFirst: false }),
          [], "fund_scores"
        );

        // Fetch AUM from monthly_snapshots for these funds
        const snapshots = await safeQuery<MonthlySnapshot>(
          supabase.from("monthly_snapshots").select("scheme_name, fund_category_id, aum_crores").eq("amc_id", found.id).eq("snapshot_date", latestDate),
          [], "monthly_snapshots"
        );
        const aumMap = new Map<string, number>();
        snapshots.forEach((s) => {
          aumMap.set(`${s.scheme_name}|${s.fund_category_id}`, s.aum_crores || 0);
        });
        const fundsWithAum = funds.map((f) => ({
          ...f,
          aum_crores: aumMap.get(`${f.scheme_name}|${f.fund_category_id}`) || 0,
        }));
        setFundScores(fundsWithAum);

        // Fetch historical fund scores for rolling averages (last 12 months)
        const last12Dates = windowedDates(dates, 12); // ~12 months of cuts (fortnightly-aware)
        if (last12Dates.length > 1) {
          const hist = await safeQueryAll<FundScore>(
            (from, to) => supabase.from("fund_scores").select("scheme_name, fund_category_id, snapshot_date, final_score").eq("amc_id", found.id).in("snapshot_date", last12Dates).range(from, to),
            "fund_scores:historical"
          );
          setHistoricalFundScores(hist);
        }
      }
      setLoading(false);
    }
    load();
  }, [slug, supabase]);

  // Score trend data based on scoreView
  const trendData = useMemo(() => {
    const source = scoreView === "overall"
      ? scores
      : allCatScores.filter((s) => s.parent_category === scoreView);

    return source.map((s) => ({
      date: fmtDayLabel(s.snapshot_date), // every cut, day-aware so fortnightly points don't collide
      score: s.amc_weighted_score ?? 0,
    }));
  }, [scores, allCatScores, scoreView]);

  // AUM pie chart data from latest category scores
  const aumPieData = useMemo(() => {
    return categoryScores
      .filter((cs) => (cs.total_aum || 0) > 0)
      .map((cs) => ({
        name: cs.parent_category || "other",
        value: cs.total_aum || 0,
        color: CAT_COLORS[cs.parent_category || "other"] || "#636366",
      }))
      .sort((a, b) => b.value - a.value);
  }, [categoryScores]);

  const totalCatAum = aumPieData.reduce((s, d) => s + d.value, 0);

  // AUM Trends data computation
  const aumTrendData = useMemo(() => {
    // Pick source: overall scores or category-specific
    const source = aumCategoryView === "overall"
      ? scores
      : allCatScores.filter((s) => s.parent_category === aumCategoryView);

    if (source.length === 0) return [];

    // Collapse to one point per calendar month (latest cut that month) so the
    // Monthly/Quarterly AUM views keep proper monthly spacing under fortnightly cadence.
    const byMonth = new Map<string, { date: string; exitAum: number }>();
    source.filter((s) => (s.total_aum || 0) > 0).forEach((s) => {
      const ym = s.snapshot_date.slice(0, 7);
      const cur = byMonth.get(ym);
      if (!cur || s.snapshot_date > cur.date) byMonth.set(ym, { date: s.snapshot_date, exitAum: s.total_aum || 0 });
    });
    const monthlyPoints = [...byMonth.values()].sort((a, b) => a.date.localeCompare(b.date));

    // Compute average AUM: (current + previous) / 2
    const monthlyWithAvg = monthlyPoints.map((pt, i) => ({
      ...pt,
      avgAum: i > 0 ? (pt.exitAum + monthlyPoints[i - 1].exitAum) / 2 : pt.exitAum,
    }));

    // Helper to get fiscal quarter label: "Q1 FY25" for Apr-Jun 2024
    const getFQ = (dateStr: string) => {
      const d = new Date(dateStr + "T00:00:00");
      const m = d.getMonth(); // 0-11
      const y = d.getFullYear();
      if (m >= 3 && m <= 5) return { qLabel: "Q1", fy: y + 1, sortKey: `${y + 1}-1` };
      if (m >= 6 && m <= 8) return { qLabel: "Q2", fy: y + 1, sortKey: `${y + 1}-2` };
      if (m >= 9 && m <= 11) return { qLabel: "Q3", fy: y + 1, sortKey: `${y + 1}-3` };
      return { qLabel: "Q4", fy: y, sortKey: `${y}-4` };
    };

    let dataPoints: { label: string; aum: number; sortKey: string; date: string }[];

    if (aumFrequency === "monthly") {
      dataPoints = monthlyWithAvg.map((pt) => {
        const d = new Date(pt.date + "T00:00:00");
        const label = d.toLocaleDateString("en-IN", { month: "short", year: "2-digit" });
        return {
          label,
          aum: aumMetric === "exit" ? pt.exitAum : pt.avgAum,
          sortKey: pt.date,
          date: pt.date,
        };
      });
    } else {
      // Quarterly: group by fiscal quarter, take last month of quarter as exit AUM, average all months for avg
      const qMap = new Map<string, { label: string; sortKey: string; exitAums: number[]; avgAums: number[]; dates: string[] }>();
      for (const pt of monthlyWithAvg) {
        const fq = getFQ(pt.date);
        const key = fq.sortKey;
        if (!qMap.has(key)) {
          qMap.set(key, {
            label: `${fq.qLabel} FY${String(fq.fy).slice(-2)}`,
            sortKey: key,
            exitAums: [],
            avgAums: [],
            dates: [],
          });
        }
        const entry = qMap.get(key)!;
        entry.exitAums.push(pt.exitAum);
        entry.avgAums.push(pt.avgAum);
        entry.dates.push(pt.date);
      }
      dataPoints = Array.from(qMap.values())
        .sort((a, b) => a.sortKey.localeCompare(b.sortKey))
        .map((q) => ({
          label: q.label,
          aum: aumMetric === "exit"
            ? q.exitAums[q.exitAums.length - 1] // last month = quarter-end
            : q.avgAums.reduce((a, b) => a + b, 0) / q.avgAums.length, // average of months
          sortKey: q.sortKey,
          date: q.dates[q.dates.length - 1],
        }));
    }

    // Compute growth rates
    const withGrowth = dataPoints.map((pt, i) => {
      let growth: number | null = null;
      if (aumGrowthType === "qoq") {
        // Compare to immediately prior period
        if (i > 0 && dataPoints[i - 1].aum > 0) {
          growth = ((pt.aum - dataPoints[i - 1].aum) / dataPoints[i - 1].aum) * 100;
        }
      } else {
        // YoY: compare to same period 12 months ago (monthly) or 4 quarters ago
        const lookback = aumFrequency === "monthly" ? 12 : 4;
        if (i >= lookback && dataPoints[i - lookback].aum > 0) {
          growth = ((pt.aum - dataPoints[i - lookback].aum) / dataPoints[i - lookback].aum) * 100;
        }
      }
      return { ...pt, growth };
    });

    return withGrowth;
  }, [scores, allCatScores, aumCategoryView, aumFrequency, aumMetric, aumGrowthType]);

  // Compute rolling average scores for each fund
  const fundRollingScores = useMemo(() => {
    const last6Dates = windowedDates(allDates, 6);   // calendar-window (fortnightly-aware)
    const last12Dates = windowedDates(allDates, 12);
    const map = new Map<string, { avg6m: number | null; avg1y: number | null }>();

    for (const fund of fundScores) {
      const key = `${fund.scheme_name}|${fund.fund_category_id}`;
      const histForFund = historicalFundScores.filter(
        (h) => h.scheme_name === fund.scheme_name && h.fund_category_id === fund.fund_category_id
      );

      const scores6m = last6Dates
        .map((d) => histForFund.find((h) => h.snapshot_date === d)?.final_score)
        .filter((v): v is number => v != null);
      const scores1y = last12Dates
        .map((d) => histForFund.find((h) => h.snapshot_date === d)?.final_score)
        .filter((v): v is number => v != null);

      map.set(key, {
        avg6m: scores6m.length > 0 ? scores6m.reduce((a, b) => a + b, 0) / scores6m.length : null,
        avg1y: scores1y.length > 0 ? scores1y.reduce((a, b) => a + b, 0) / scores1y.length : null,
      });
    }
    return map;
  }, [fundScores, historicalFundScores, allDates]);

  const displayedFunds = useMemo(() => {
    const filtered = selectedCategory === "all" ? fundScores
      : fundScores.filter((f) => { const cat = categories.find((c) => c.id === f.fund_category_id); return cat?.parent_category === selectedCategory; });

    return [...filtered].sort((a, b) => {
      let va: number | string | null, vb: number | string | null;
      const keyA = `${a.scheme_name}|${a.fund_category_id}`;
      const keyB = `${b.scheme_name}|${b.fund_category_id}`;
      switch (fundSortKey) {
        case "name": va = a.scheme_name; vb = b.scheme_name; break;
        case "category": {
          const ca = categories.find((c) => c.id === a.fund_category_id)?.name || "";
          const cb = categories.find((c) => c.id === b.fund_category_id)?.name || "";
          va = ca; vb = cb; break;
        }
        case "aum": va = (a as unknown as Record<string, number>).aum_crores ?? 0; vb = (b as unknown as Record<string, number>).aum_crores ?? 0; break;
        case "score": va = a.final_score ?? 0; vb = b.final_score ?? 0; break;
        case "score6m": va = fundRollingScores.get(keyA)?.avg6m ?? 0; vb = fundRollingScores.get(keyB)?.avg6m ?? 0; break;
        case "score1y": va = fundRollingScores.get(keyA)?.avg1y ?? 0; vb = fundRollingScores.get(keyB)?.avg1y ?? 0; break;
        case "mktShare": va = (a as unknown as Record<string, number>).aum_crores ?? 0; vb = (b as unknown as Record<string, number>).aum_crores ?? 0; break;
        default: va = a.final_score ?? 0; vb = b.final_score ?? 0;
      }
      if (typeof va === "string") return fundSortAsc ? va.localeCompare(vb as string) : (vb as string).localeCompare(va);
      return fundSortAsc ? (va as number) - (vb as number) : (vb as number) - (va as number);
    });
  }, [fundScores, selectedCategory, categories, fundSortKey, fundSortAsc, fundRollingScores]);

  const toggleFundSort = (key: FundSortKey) => {
    if (fundSortKey === key) setFundSortAsc(!fundSortAsc);
    else { setFundSortKey(key); setFundSortAsc(key === "name" || key === "category"); }
  };

  const FundSortHeader = ({ label, k, align = "right" }: { label: string; k: FundSortKey; align?: string }) => (
    <th className={`py-2.5 pr-4 md:pr-6 cursor-pointer select-none hover:text-[#f5f5f7] transition-colors whitespace-nowrap ${align === "left" ? "text-left px-4 md:px-6" : "text-right"}`}
      onClick={() => toggleFundSort(k)}>
      <span className="inline-flex items-center gap-1">
        {label}
        {fundSortKey === k && <ArrowUpDown className="w-3 h-3 text-[#0a84ff]" />}
      </span>
    </th>
  );

  const fmt = (v: number | null | undefined, d = 2) => v != null ? v.toFixed(d) : "—";

  if (loading) return (<div className="flex items-center justify-center h-[60vh]">
    <div className="w-6 h-6 border-2 border-[#48484a] border-t-[#f5f5f7] rounded-full animate-spin" /></div>);

  if (!amc) return (<div className="flex flex-col items-center justify-center h-[60vh] gap-3">
    <p className="text-[#636366]">AMC not found</p>
    <Link href="/amc" className="text-[#0a84ff] text-[13px] font-medium">Back to Funds</Link></div>);

  const latestScore = scores[scores.length - 1];
  const previousScore = scores[scores.length - 2];
  const scoreDelta = latestScore && previousScore
    ? (latestScore.amc_weighted_score ?? 0) - (previousScore.amc_weighted_score ?? 0) : 0;

  const catBreakdown = categoryScores.map((cs) => ({ name: cs.parent_category, score: cs.amc_weighted_score ?? 0 }));

  return (
    <div className="animate-in">
      <Link href="/amc" className="inline-flex items-center gap-1.5 text-[13px] text-[#98989d] hover:text-[#0a84ff] transition-colors mb-6 font-medium">
        <ArrowLeft className="w-3.5 h-3.5" /> All Funds
      </Link>

      <div className="flex items-center gap-4 mb-8">
        <div className="w-11 h-11 rounded-2xl flex items-center justify-center" style={{ backgroundColor: (amc.color_hex || "#666") + "25" }}>
          <div className="w-4 h-4 rounded-full" style={{ backgroundColor: amc.color_hex || "#666" }} />
        </div>
        <div>
          <h1 className="text-[20px] md:text-[24px] font-bold tracking-[-0.02em] text-[#f5f5f7]">{amc.display_name || amc.name}</h1>
          {latestScore && (
            <div className="flex items-center gap-4 mt-1 flex-wrap">
              <span className="text-[13px] text-[#98989d]">Rank <span className="text-[#f5f5f7] font-bold">#{latestScore.rank_amc_weighted ?? "—"}</span></span>
              <span className="text-[13px] text-[#98989d]">Score <span className="text-[#f5f5f7] font-bold">{fmt(latestScore.amc_weighted_score)}</span></span>
              <span className="text-[13px] text-[#98989d]">AUM <span className="text-[#f5f5f7] font-bold">{latestScore.total_aum ? `${latestScore.total_aum.toLocaleString("en-IN", { maximumFractionDigits: 0 })} Cr` : "—"}</span></span>
              {scoreDelta !== 0 && (
                <span className={`flex items-center gap-1 text-[12px] font-medium ${scoreDelta > 0 ? "text-[#30d158]" : "text-[#ff453a]"}`}>
                  {scoreDelta > 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                  {scoreDelta > 0 ? "+" : ""}{scoreDelta.toFixed(2)}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Score Trend + Category Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-6">
        <div className="card p-4 md:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <h2 className="text-[15px] font-semibold text-[#f5f5f7]">Score Trend</h2>
            <div className="flex bg-[#2c2c2e] rounded-full p-0.5 overflow-x-auto">
              {SCORE_VIEWS.map((sv) => (
                <button key={sv.value} onClick={() => setScoreView(sv.value)}
                  className={`px-2.5 py-[4px] rounded-full text-[10px] md:text-[11px] font-semibold transition-all whitespace-nowrap ${
                    scoreView === sv.value ? "bg-[#f5f5f7] text-[#1c1c1e]" : "text-[#98989d] hover:text-[#f5f5f7]"
                  }`}>{sv.label}</button>
              ))}
            </div>
          </div>
          <div className="h-[240px] md:h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trendData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e2" vertical={false} />
                <XAxis dataKey="date" tick={{ fontSize: 10, fill: "#686b72" }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10, fill: "#686b72" }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Line type="monotone" dataKey="score" stroke={scoreView === "overall" ? (amc.color_hex || "#0a84ff") : (CAT_COLORS[scoreView] || "#0a84ff")} strokeWidth={2} dot={false} activeDot={{ r: 3.5 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card p-4 md:p-6">
          <h2 className="text-[15px] font-semibold text-[#f5f5f7] mb-4">Category Breakdown</h2>
          <div className="h-[240px] md:h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={catBreakdown} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e2" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 10, fill: "#686b72" }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 11, fill: "#686b72" }} axisLine={false} tickLine={false} width={70} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="score" radius={[0, 6, 6, 0]}>
                  {catBreakdown.map((entry, i) => (<Cell key={i} fill={CAT_COLORS[entry.name || "other"] || amc.color_hex || "#0a84ff"} opacity={0.8} />))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* AUM Mix Pie Chart */}
      {aumPieData.length > 0 && (
        <div className="card p-4 md:p-6 mb-6">
          <h2 className="text-[15px] font-semibold text-[#f5f5f7] mb-1">AUM Mix</h2>
          <p className="text-[12px] text-[#636366] mb-4">Total AUM: {totalCatAum > 0 ? `${totalCatAum.toLocaleString("en-IN", { maximumFractionDigits: 0 })} Cr` : "—"}</p>
          <div className="flex flex-col md:flex-row items-center gap-6">
            <div className="h-[220px] w-[220px] md:h-[250px] md:w-[250px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={aumPieData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius="55%"
                    outerRadius="85%"
                    paddingAngle={2}
                    strokeWidth={0}
                  >
                    {aumPieData.map((entry, i) => (
                      <Cell key={i} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={tooltipStyle}
                    // @ts-expect-error -- recharts 3.9 types `value` as ValueType; the old site's (recharts 3.7) number formatter is kept verbatim
                    formatter={(value: number | undefined) => value !== undefined ? `${value.toLocaleString("en-IN", { maximumFractionDigits: 0 })} Cr` : "—"}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="flex flex-col gap-3">
              {aumPieData.map((d) => (
                <div key={d.name} className="flex items-center gap-3">
                  <div className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: d.color }} />
                  <span className="text-[13px] text-[#f5f5f7] capitalize font-medium w-16">{d.name}</span>
                  <span className="text-[13px] text-[#98989d] font-mono">{d.value.toLocaleString("en-IN", { maximumFractionDigits: 0 })} Cr</span>
                  <span className="text-[12px] text-[#636366] font-mono">({totalCatAum > 0 ? ((d.value / totalCatAum) * 100).toFixed(1) : 0}%)</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* AUM Trends */}
      {aumTrendData.length > 0 && (
        <div className="card p-4 md:p-6 mb-6">
          <div className="flex flex-col gap-4 mb-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="text-[15px] font-semibold text-[#f5f5f7]">AUM Trends</h2>
              {/* Category toggle */}
              <div className="flex bg-[#2c2c2e] rounded-full p-0.5 overflow-x-auto">
                {SCORE_VIEWS.map((sv) => (
                  <button key={sv.value} onClick={() => setAumCategoryView(sv.value)}
                    className={`px-2.5 py-[4px] rounded-full text-[10px] md:text-[11px] font-semibold transition-all whitespace-nowrap ${
                      aumCategoryView === sv.value ? "bg-[#f5f5f7] text-[#1c1c1e]" : "text-[#98989d] hover:text-[#f5f5f7]"
                    }`}>{sv.label}</button>
                ))}
              </div>
            </div>
            {/* Control toggles row */}
            <div className="flex flex-wrap items-center gap-3">
              {/* Monthly / Quarterly toggle */}
              <div className="flex bg-[#2c2c2e] rounded-full p-0.5">
                {(["monthly", "quarterly"] as AumFrequency[]).map((v) => (
                  <button key={v} onClick={() => setAumFrequency(v)}
                    className={`px-3 py-[4px] rounded-full text-[11px] font-semibold capitalize transition-all ${
                      aumFrequency === v ? "bg-[#0a84ff] text-white" : "text-[#98989d] hover:text-[#f5f5f7]"
                    }`}>{v}</button>
                ))}
              </div>
              {/* YoY / QoQ growth toggle */}
              <div className="flex bg-[#2c2c2e] rounded-full p-0.5">
                {([{ v: "yoy" as AumGrowthType, l: "YoY Growth" }, { v: "qoq" as AumGrowthType, l: aumFrequency === "monthly" ? "MoM Growth" : "QoQ Growth" }]).map(({ v, l }) => (
                  <button key={v} onClick={() => setAumGrowthType(v)}
                    className={`px-3 py-[4px] rounded-full text-[11px] font-semibold transition-all ${
                      aumGrowthType === v ? "bg-[#0a84ff] text-white" : "text-[#98989d] hover:text-[#f5f5f7]"
                    }`}>{l}</button>
                ))}
              </div>
              {/* Exit AUM / Average AUM toggle */}
              <div className="flex bg-[#2c2c2e] rounded-full p-0.5">
                {([{ v: "exit" as AumMetric, l: "Exit AUM" }, { v: "average" as AumMetric, l: "Avg AUM" }]).map(({ v, l }) => (
                  <button key={v} onClick={() => setAumMetric(v)}
                    className={`px-3 py-[4px] rounded-full text-[11px] font-semibold transition-all ${
                      aumMetric === v ? "bg-[#0a84ff] text-white" : "text-[#98989d] hover:text-[#f5f5f7]"
                    }`}>{l}</button>
                ))}
              </div>
            </div>
          </div>
          <div className="h-[300px] md:h-[340px]">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={aumTrendData} margin={{ top: 5, right: 10, bottom: 5, left: 10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e2" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#686b72" }} axisLine={false} tickLine={false}
                  interval={aumFrequency === "monthly" ? Math.max(0, Math.floor(aumTrendData.length / 12)) : 0}
                  angle={aumFrequency === "monthly" && aumTrendData.length > 18 ? -45 : 0}
                  textAnchor={aumFrequency === "monthly" && aumTrendData.length > 18 ? "end" : "middle"}
                  height={aumFrequency === "monthly" && aumTrendData.length > 18 ? 50 : 30}
                />
                <YAxis yAxisId="aum" tick={{ fontSize: 10, fill: "#686b72" }} axisLine={false} tickLine={false}
                  tickFormatter={(v: number) => v >= 100000 ? `${(v / 100000).toFixed(1)}L` : v >= 1000 ? `${(v / 1000).toFixed(0)}K` : String(v)}
                  width={50}
                />
                <YAxis yAxisId="growth" orientation="right" tick={{ fontSize: 10, fill: "#686b72" }} axisLine={false} tickLine={false}
                  tickFormatter={(v: number) => `${v.toFixed(0)}%`}
                  width={45}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  // @ts-expect-error -- recharts 3.9 types `value` as ValueType; the old site's (recharts 3.7) number formatter is kept verbatim
                  formatter={(value?: number, name?: string) => {
                    if (value == null) return ["—", name ?? ""];
                    if (name === "AUM") return [`${value.toLocaleString("en-IN", { maximumFractionDigits: 0 })} Cr`, aumMetric === "exit" ? "Exit AUM" : "Avg AUM"];
                    if (name === "Growth") return [`${value.toFixed(1)}%`, aumGrowthType === "yoy" ? "YoY Growth" : (aumFrequency === "monthly" ? "MoM Growth" : "QoQ Growth")];
                    return [String(value), name ?? ""];
                  }}
                />
                <Bar yAxisId="aum" dataKey="aum" name="AUM" fill={aumCategoryView === "overall" ? "#5AC8FA" : ({"equity":"#34C759","debt":"#5AC8FA","hybrid":"#FFD60A","solution":"#BF5AF2","other":"#A2845E"}[aumCategoryView] || "#5AC8FA")} opacity={0.85} radius={[3, 3, 0, 0]} />
                <Line yAxisId="growth" type="monotone" dataKey="growth" name="Growth" stroke="#FF375F" strokeWidth={2.5} dot={false} activeDot={{ r: 4, fill: "#FF375F" }} connectNulls={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <p className="text-[11px] text-[#636366] mt-2">
            {aumMetric === "exit" ? "Exit AUM" : "Average AUM (avg of current + prior month)"} · Growth shown on right axis (orange line) · {aumGrowthType === "yoy" ? "Year-on-Year" : (aumFrequency === "monthly" ? "Month-on-Month" : "Quarter-on-Quarter")} comparison
          </p>
        </div>
      )}

      {/* Individual Funds Table */}
      <div className="card p-0 overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between px-4 md:px-6 pt-5 pb-4 gap-3">
          <div>
            <h2 className="text-[15px] font-semibold text-[#f5f5f7]">Individual Funds</h2>
            {/* Category AUM summary */}
            {selectedCategory !== "all" && (() => {
              const catScore = categoryScores.find((cs) => cs.parent_category === selectedCategory);
              return catScore?.total_aum ? (
                <p className="text-[12px] text-[#636366] mt-0.5">
                  <span className="capitalize">{selectedCategory}</span> AUM: <span className="text-[#d1d1d6] font-mono">{catScore.total_aum.toLocaleString("en-IN", { maximumFractionDigits: 0 })} Cr</span>
                  {totalCatAum > 0 && <span className="text-[#636366]"> ({((catScore.total_aum / totalCatAum) * 100).toFixed(1)}% of total)</span>}
                </p>
              ) : null;
            })()}
            {selectedCategory === "all" && totalCatAum > 0 && (
              <p className="text-[12px] text-[#636366] mt-0.5">
                Total AUM: <span className="text-[#d1d1d6] font-mono">{totalCatAum.toLocaleString("en-IN", { maximumFractionDigits: 0 })} Cr</span>
                <span className="text-[#636366] ml-3">
                  {categoryScores.filter((cs) => (cs.total_aum || 0) > 0).map((cs) => (
                    `${cs.parent_category}: ${cs.total_aum!.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`
                  )).join(" · ")}
                </span>
              </p>
            )}
          </div>
          <div className="flex bg-[#2c2c2e] rounded-full p-1 overflow-x-auto">
            {["all", "equity", "debt", "hybrid", "solution", "other"].map((cat) => {
              const catAum = cat === "all" ? totalCatAum : (categoryScores.find((cs) => cs.parent_category === cat)?.total_aum || 0);
              return (
                <button key={cat} onClick={() => setSelectedCategory(cat)}
                  className={`px-3 py-[5px] rounded-full text-[11px] font-semibold capitalize transition-all whitespace-nowrap ${
                    selectedCategory === cat ? "bg-[#f5f5f7] text-[#1c1c1e]" : "text-[#98989d] hover:text-[#f5f5f7]"
                  }`}>
                  {cat}{catAum > 0 && selectedCategory === cat ? ` · ${(catAum / 1000).toFixed(0)}K` : ""}
                </button>
              );
            })}
          </div>
        </div>
        <div className="px-4 md:px-6 pb-3">
          <p className="text-[12px] text-[#636366]">Click column headers to sort</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] min-w-[780px]">
            <thead>
              <tr className="text-[11px] text-[#636366] font-medium border-b border-[#38383a]">
                <FundSortHeader label="Scheme" k="name" align="left" />
                <FundSortHeader label="Category" k="category" align="left" />
                <FundSortHeader label="AUM (Cr)" k="aum" />
                <FundSortHeader label="Score" k="score" />
                <FundSortHeader label="6M Avg" k="score6m" />
                <FundSortHeader label="1Y Avg" k="score1y" />
                <FundSortHeader label="AUM Share" k="mktShare" />
              </tr>
            </thead>
            <tbody>
              {(() => {
                const displayedTotalAum = displayedFunds.reduce((s, f) => s + ((f as unknown as Record<string, number>).aum_crores ?? 0), 0);
                return displayedFunds.slice(0, 50).map((fund) => {
                const cat = categories.find((c) => c.id === fund.fund_category_id);
                const aumVal = (fund as unknown as Record<string, number>).aum_crores ?? 0;
                const aumShare = displayedTotalAum > 0 ? (aumVal / displayedTotalAum) * 100 : 0;
                const key = `${fund.scheme_name}|${fund.fund_category_id}`;
                const rolling = fundRollingScores.get(key);
                const score6m = rolling?.avg6m ?? null;
                const score1y = rolling?.avg1y ?? null;
                return (
                  <tr key={fund.id} className="border-b border-[#2c2c2e] last:border-0 hover:bg-[#2c2c2e]/60 transition-colors">
                    <td className="py-3 px-4 md:px-6 max-w-[280px] truncate text-[#f5f5f7]" title={fund.scheme_name}>{fund.scheme_name}</td>
                    <td className="py-3 px-4 md:px-6">
                      {cat ? (
                        <Link href={`/category/${encodeURIComponent(cat.name.toLowerCase().replace(/\s+/g, "-"))}`}
                          className="text-[#98989d] hover:text-[#0a84ff] transition-colors hover:underline underline-offset-2">
                          {cat.name}
                        </Link>
                      ) : "—"}
                    </td>
                    <td className="py-3 pr-4 md:pr-6 text-right font-mono text-[#d1d1d6] text-[12px]">
                      {aumVal > 0 ? aumVal.toLocaleString("en-IN", { maximumFractionDigits: 0 }) : "—"}
                    </td>
                    <td className="py-3 pr-4 md:pr-6 text-right font-mono font-medium text-[#f5f5f7]">{fmt(fund.final_score)}</td>
                    <td className="py-3 pr-4 md:pr-6 text-right font-mono text-[#d1d1d6]">{fmt(score6m)}</td>
                    <td className="py-3 pr-4 md:pr-6 text-right font-mono text-[#d1d1d6]">{fmt(score1y)}</td>
                    <td className="py-3 pr-4 md:pr-6 text-right font-mono text-[#636366]">{aumShare > 0 ? `${aumShare.toFixed(1)}%` : "\u2014"}</td>
                  </tr>
                );
                });
              })()}
              {displayedFunds.length === 0 && (
                <tr><td colSpan={7} className="py-8 text-center text-[13px] text-[#636366]">No fund data available</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {displayedFunds.length > 50 && (<p className="text-[12px] text-[#636366] text-center py-3">Showing 50 of {displayedFunds.length} funds</p>)}
      </div>
    </div>
  );
}
