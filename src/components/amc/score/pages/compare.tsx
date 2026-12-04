// Ported from tusk-amc-dashboard @ 8eb55f9 (src/app/(app)/compare/page.tsx) -- AMC Score.
// Logic and figures unchanged. Changes: imports point at src/lib/score; next/link is
// the in-tab ScoreLink; chart grid/axis colours lightened for the AMC Analytics theme.
"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import { createSupabaseBrowser } from "@/lib/score/client";
import type { AMC, AmcScore } from "@/lib/score/types";
import {
  RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Radar, ResponsiveContainer, Tooltip, Legend,
} from "recharts";
import { Plus, X } from "lucide-react";
import { DEFAULT_AMC_IDS, windowedDates } from "@/lib/score/constants";
import { tooltipStyle, fmt } from "@/lib/score/shared-ui";
import { safeQuery, safeQueryAll } from "@/lib/score/supabase-query";

const CATEGORIES = ["equity", "debt", "hybrid", "solution", "other"];

const SCORE_VIEWS = [
  { value: "overall", label: "Overall" },
  { value: "equity", label: "Equity" },
  { value: "debt", label: "Debt" },
  { value: "hybrid", label: "Hybrid" },
  { value: "solution", label: "Solution" },
  { value: "other", label: "Other" },
];

export default function ComparePage() {
  const [amcs, setAmcs] = useState<AMC[]>([]);
  const [overallScores, setOverallScores] = useState<AmcScore[]>([]);
  const [categoryScores, setCategoryScores] = useState<AmcScore[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<string[]>(DEFAULT_AMC_IDS);
  const [showPicker, setShowPicker] = useState(false);
  const [scoreView, setScoreView] = useState("overall");
  const supabase = useMemo(() => createSupabaseBrowser(), []);

  useEffect(() => {
    async function load() {
      const amcData = await safeQuery(supabase.from("amcs").select("*").eq("is_active", true).order("name"), [], "amcs");
      setAmcs(amcData);

      const overallRaw = await safeQueryAll<AmcScore>(
        (from, to) => supabase.from("amc_scores").select("*").is("parent_category", null).order("snapshot_date", { ascending: false }).range(from, to),
        "amc_scores:overall"
      );
      setOverallScores([...overallRaw].reverse());

      const catRaw = await safeQueryAll<AmcScore>(
        (from, to) => supabase.from("amc_scores").select("*").not("parent_category", "is", null).order("snapshot_date", { ascending: false }).range(from, to),
        "amc_scores:categories"
      );
      setCategoryScores([...catRaw].reverse());

      setLoading(false);
    }
    load();
  }, [supabase]);

  const allDates = useMemo(() => [...new Set(overallScores.map((s) => s.snapshot_date))].sort(), [overallScores]);
  const latestDate = allDates[allDates.length - 1] || "";

  // Get scores based on current view (overall or category-specific)
  const activeScores = useMemo(() => {
    return scoreView === "overall" ? overallScores : categoryScores.filter((s) => s.parent_category === scoreView);
  }, [scoreView, overallScores, categoryScores]);

  const activeDates = useMemo(() => [...new Set(activeScores.map((s) => s.snapshot_date))].sort(), [activeScores]);
  const activeLatestDate = activeDates[activeDates.length - 1] || "";

  // Rolling average for active scores
  const rollingAvg = useCallback((amcId: string, months: number): number | null => {
    const recentDates = windowedDates(activeDates, months);
    const vals = recentDates
      .map((d) => activeScores.find((s) => s.snapshot_date === d && s.amc_id === amcId)?.amc_weighted_score)
      .filter((v): v is number => v != null);
    return vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  }, [activeDates, activeScores]);

  // Latest month score
  const monthScore = useCallback((amcId: string): number | null => {
    const score = activeScores.find((s) => s.snapshot_date === activeLatestDate && s.amc_id === amcId);
    return score?.amc_weighted_score ?? null;
  }, [activeScores, activeLatestDate]);

  // AUM for an AMC (always from overall, latest date)
  const getAum = useCallback((amcId: string): number => {
    if (scoreView === "overall") {
      const score = overallScores.find((s) => s.amc_id === amcId && s.snapshot_date === latestDate);
      return score?.total_aum ?? 0;
    } else {
      const score = categoryScores.find((s) => s.amc_id === amcId && s.snapshot_date === activeLatestDate && s.parent_category === scoreView);
      return score?.total_aum ?? 0;
    }
  }, [scoreView, overallScores, categoryScores, latestDate, activeLatestDate]);

  // Rank for an AMC
  const getRank = useCallback((amcId: string): number | null => {
    const score = activeScores.find((s) => s.amc_id === amcId && s.snapshot_date === activeLatestDate);
    return score?.rank_amc_weighted ?? null;
  }, [activeScores, activeLatestDate]);

  // Category avg for radar (use 3M as default for radar)
  const catAvgScore = useCallback((amcId: string, cat: string, months: number): number | null => {
    const recentDates = windowedDates(allDates, months);
    const vals = recentDates
      .map((d) => categoryScores.find((s) => s.snapshot_date === d && s.amc_id === amcId && s.parent_category === cat)?.amc_weighted_score)
      .filter((v): v is number => v != null);
    return vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  }, [allDates, categoryScores]);

  const radarData = useMemo(() => {
    return CATEGORIES.map((cat) => {
      const entry: Record<string, string | number> = { category: cat };
      selected.forEach((amcId) => {
        const amc = amcs.find((a) => a.id === amcId);
        if (amc) entry[amc.name] = catAvgScore(amcId, cat, 3) ?? 0;
      });
      return entry;
    });
  }, [selected, amcs, catAvgScore]);

  const addAmc = (id: string) => { if (!selected.includes(id) && selected.length < 5) setSelected([...selected, id]); setShowPicker(false); };
  const removeAmc = (id: string) => setSelected(selected.filter((s) => s !== id));

  if (loading) return (<div className="flex items-center justify-center h-[60vh]">
    <div className="w-6 h-6 border-2 border-[#48484a] border-t-[#f5f5f7] rounded-full animate-spin" /></div>);

  // Rolling avg row definitions
  const SCORE_ROWS = [
    { label: "Month Score", getValue: (id: string) => monthScore(id), bold: true },
    { label: "3M Rolling Avg", getValue: (id: string) => rollingAvg(id, 3), bold: false },
    { label: "6M Rolling Avg", getValue: (id: string) => rollingAvg(id, 6), bold: false },
    { label: "1Y Rolling Avg", getValue: (id: string) => rollingAvg(id, 12), bold: false },
    { label: "3Y Rolling Avg", getValue: (id: string) => rollingAvg(id, 36), bold: false },
  ];

  const viewLabel = SCORE_VIEWS.find((sv) => sv.value === scoreView)?.label || "Overall";

  return (
    <div className="animate-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-6 md:mb-8 gap-3">
        <div>
          <h1 className="text-[24px] md:text-[28px] font-bold tracking-[-0.03em] text-[#f5f5f7]">Compare</h1>
          <p className="text-[13px] text-[#98989d] mt-1">Head-to-head AMC comparison (up to 5)</p>
        </div>
      </div>

      {/* AMC Selection */}
      <div className="flex flex-wrap gap-2.5 mb-6">
        {selected.map((id) => {
          const amc = amcs.find((a) => a.id === id);
          if (!amc) return null;
          return (
            <div key={id} className="flex items-center gap-2 px-3.5 py-2 bg-[#2c2c2e] border border-[#38383a] rounded-full text-[13px] font-medium text-[#f5f5f7]">
              <div className="w-2 h-2 rounded-full" style={{ backgroundColor: amc.color_hex || "#666" }} />
              {amc.display_name || amc.name}
              <button onClick={() => removeAmc(id)} className="text-[#636366] hover:text-[#ff453a] transition-colors ml-1"><X className="w-3.5 h-3.5" /></button>
            </div>
          );
        })}
        {selected.length < 5 && (
          <div className="relative">
            <button onClick={() => setShowPicker(!showPicker)}
              className="flex items-center gap-1.5 px-3.5 py-2 border border-dashed border-[#48484a] rounded-full text-[13px] text-[#98989d] hover:border-[#0a84ff] hover:text-[#0a84ff] transition-all font-medium">
              <Plus className="w-3.5 h-3.5" /> Add AMC
            </button>
            {showPicker && (
              <div className="absolute top-full left-0 mt-2 w-56 bg-[#2c2c2e] border border-[#48484a] rounded-2xl shadow-lg z-20 max-h-72 overflow-y-auto">
                {amcs.filter((a) => !selected.includes(a.id)).map((amc) => (
                  <button key={amc.id} onClick={() => addAmc(amc.id)}
                    className="w-full flex items-center gap-2.5 px-4 py-2.5 text-[13px] text-left text-[#f5f5f7] hover:bg-[#3a3a3c] transition-colors">
                    <div className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: amc.color_hex || "#666" }} />
                    {amc.display_name || amc.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Category View Selector */}
      <div className="flex bg-[#1c1c1e] rounded-full p-1 border border-[#38383a] overflow-x-auto mb-8 w-fit">
        {SCORE_VIEWS.map((sv) => (
          <button key={sv.value} onClick={() => setScoreView(sv.value)}
            className={`px-3 md:px-4 py-[7px] rounded-full text-[11px] md:text-[12px] font-semibold transition-all whitespace-nowrap ${
              scoreView === sv.value ? "bg-[#f5f5f7] text-[#1c1c1e]" : "text-[#98989d] hover:text-[#f5f5f7]"
            }`}>{sv.label}</button>
        ))}
      </div>

      {selected.length === 0 ? (
        <div className="card p-16 md:p-20 text-center">
          <p className="text-[15px] text-[#636366]">Select AMCs above to start comparing</p>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Head-to-Head Score Table */}
          <div className="card p-0 overflow-hidden">
            <div className="px-4 md:px-6 pt-5 pb-4">
              <h2 className="text-[15px] font-semibold text-[#f5f5f7]">{viewLabel} Scores</h2>
              <p className="text-[12px] text-[#636366] mt-0.5">{viewLabel} weighted score · Rolling averages</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[13px] min-w-[400px]">
                <thead>
                  <tr className="text-[11px] text-[#636366] font-medium border-b border-[#38383a]">
                    <th className="text-left py-2.5 px-4 md:px-6">Period</th>
                    {selected.map((id) => {
                      const amc = amcs.find((a) => a.id === id);
                      return (<th key={id} className="text-right py-2.5 px-3 md:px-4">
                        <span style={{ color: amc?.color_hex }}>{amc?.display_name || amc?.name}</span></th>);
                    })}
                  </tr>
                </thead>
                <tbody>
                  {SCORE_ROWS.map((row) => (
                    <tr key={row.label} className="border-b border-[#2c2c2e] last:border-0">
                      <td className={`py-3 px-4 md:px-6 text-[#98989d] ${row.bold ? "font-semibold" : ""}`}>{row.label}</td>
                      {selected.map((id) => (
                        <td key={id} className={`py-3 px-3 md:px-4 text-right font-mono ${row.bold ? "font-bold text-[15px] text-[#f5f5f7]" : "text-[#d1d1d6]"}`}>
                          {fmt(row.getValue(id))}
                        </td>
                      ))}
                    </tr>
                  ))}
                  {/* Rank row */}
                  <tr className="border-t border-[#38383a]">
                    <td className="py-3 px-4 md:px-6 text-[#98989d] font-semibold">Rank</td>
                    {selected.map((id) => {
                      const rank = getRank(id);
                      return (<td key={id} className="py-3 px-3 md:px-4 text-right font-mono font-bold text-[#f5f5f7]">
                        {rank != null ? `#${rank}` : "—"}
                      </td>);
                    })}
                  </tr>
                  {/* AUM row */}
                  <tr className="border-b border-[#2c2c2e]">
                    <td className="py-3 px-4 md:px-6 text-[#98989d]">{scoreView === "overall" ? "Total AUM (Cr)" : `${viewLabel} AUM (Cr)`}</td>
                    {selected.map((id) => {
                      const aum = getAum(id);
                      return (<td key={id} className="py-3 px-3 md:px-4 text-right font-mono text-[#d1d1d6]">
                        {aum > 0 ? aum.toLocaleString("en-IN", { maximumFractionDigits: 0 }) : "—"}
                      </td>);
                    })}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Radar */}
            <div className="card p-4 md:p-6">
              <h2 className="text-[15px] font-semibold text-[#f5f5f7] mb-1">Category Radar</h2>
              <p className="text-[12px] text-[#636366] mb-4">3M Rolling Avg · Weighted Score by Category</p>
              <div className="h-[300px] md:h-[380px]">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart data={radarData}>
                    <PolarGrid stroke="#d9d9d4" />
                    <PolarAngleAxis dataKey="category" tick={{ fontSize: 12, fill: "#686b72" }} className="capitalize" />
                    <PolarRadiusAxis tick={{ fontSize: 10, fill: "#636366" }} axisLine={false} />
                    {selected.map((id) => {
                      const amc = amcs.find((a) => a.id === id);
                      if (!amc) return null;
                      return (<Radar key={id} name={amc.name} dataKey={amc.name} stroke={amc.color_hex || "#0a84ff"}
                        fill={amc.color_hex || "#0a84ff"} fillOpacity={0.1} strokeWidth={2} />);
                    })}
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                    <Tooltip contentStyle={tooltipStyle} />
                  </RadarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Category Breakdown Table */}
            <div className="card p-0 overflow-hidden">
              <div className="px-4 md:px-6 pt-5 pb-4">
                <h2 className="text-[15px] font-semibold text-[#f5f5f7]">Category Scores</h2>
                <p className="text-[12px] text-[#636366] mt-0.5">3M Rolling Avg · By asset class</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[13px] min-w-[400px]">
                  <thead>
                    <tr className="text-[11px] text-[#636366] font-medium border-b border-[#38383a]">
                      <th className="text-left py-2.5 px-4 md:px-6">Category</th>
                      {selected.map((id) => {
                        const amc = amcs.find((a) => a.id === id);
                        return (<th key={id} className="text-right py-2.5 px-3 md:px-4">
                          <span style={{ color: amc?.color_hex }}>{amc?.display_name || amc?.name}</span></th>);
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {CATEGORIES.map((cat) => (
                      <tr key={cat} className="border-b border-[#2c2c2e] last:border-0">
                        <td className="py-3 px-4 md:px-6 text-[#98989d] capitalize">{cat}</td>
                        {selected.map((id) => (
                          <td key={id} className="py-3 px-3 md:px-4 text-right font-mono text-[#d1d1d6]">{fmt(catAvgScore(id, cat, 3))}</td>
                        ))}
                      </tr>
                    ))}
                    {/* Category AUM row */}
                    <tr className="border-t border-[#38383a]">
                      <td className="py-3 px-4 md:px-6 text-[#98989d] font-semibold">Total AUM (Cr)</td>
                      {selected.map((id) => {
                        const totalAum = CATEGORIES.reduce((sum, cat) => {
                          const score = categoryScores.find((s) => s.amc_id === id && s.snapshot_date === latestDate && s.parent_category === cat);
                          return sum + (score?.total_aum ?? 0);
                        }, 0);
                        return (<td key={id} className="py-3 px-3 md:px-4 text-right font-mono font-semibold text-[#f5f5f7]">
                          {totalAum > 0 ? totalAum.toLocaleString("en-IN", { maximumFractionDigits: 0 }) : "—"}
                        </td>);
                      })}
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
