// Ported from tusk-amc-dashboard @ 8eb55f9 (src/app/(app)/pat/page.tsx) -- AMC Score.
// Logic and figures unchanged. Changes: imports point at src/lib/score; next/link is
// the in-tab ScoreLink; chart grid/axis colours lightened for the AMC Analytics theme.
/* eslint-disable react-hooks/set-state-in-effect -- ported verbatim from the old site (linted with eslint-config-next 15, which predates these rules); left unchanged so the pages behave exactly as they do there. */
"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import { createSupabaseBrowser } from "@/lib/score/client";
import type { AMC, AmcScore } from "@/lib/score/types";
import {
  Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend,
  Line, ComposedChart, ReferenceLine,
} from "recharts";
import { tooltipStyle, fmtNum } from "@/lib/score/shared-ui";
import { safeQuery } from "@/lib/score/supabase-query";

interface Financial {
  fiscal_year: number;
  quarter: string;
  avg_aum: number;
  revenue: number;
  employee_costs: number;
  other_expenses: number;
  fee_and_commission: number;
  depreciation: number;
  finance_costs: number;
  other_cost_items: number | null;
  total_costs: number;
  operating_profit: number;
  other_income: number;
  investment_book: number;
  equity_ratio: number | null;
  pbt: number;
  tax: number;
  tax_rate: number;
  pat: number;
}

interface Assumptions {
  take_rate_equity: number;
  take_rate_debt: number;
  take_rate_hybrid: number;
  take_rate_solution: number;
  take_rate_other: number;
  cost_escalation_pct: number;
  base_quarterly_cost: number;
  investment_book: number;
  investment_equity_ratio: number;
  base_yield_quarterly: number;
  nifty_quarterly_return: number;
  tax_rate: number;
}

function fmtQ(fy: number, q: string): string {
  return `${q}FY${fy.toString().slice(-2)}`;
}

function fmtCr(v: number | null | undefined): string {
  if (v == null) return "—";
  return `₹${v.toLocaleString("en-IN", { maximumFractionDigits: 0 })} Cr`;
}

function fmtPct(v: number | null | undefined, d = 1): string {
  if (v == null) return "—";
  return `${(v * 100).toFixed(d)}%`;
}

function fmtGrowth(v: number | null | undefined): string {
  if (v == null || !isFinite(v)) return "—";
  const pct = v * 100;
  const sign = pct >= 0 ? "+" : "";
  return `${sign}${pct.toFixed(1)}%`;
}

type GrowthMode = "absolute" | "yoy" | "qoq";
type ChartMode = "reported" | "core";

export default function PatPredictorPage() {
  const [amcs, setAmcs] = useState<AMC[]>([]);
  const [selectedAmcId, setSelectedAmcId] = useState<string>("");
  const [financials, setFinancials] = useState<Financial[]>([]);
  const [assumptions, setAssumptions] = useState<Assumptions | null>(null);
  const [loading, setLoading] = useState(true);
  const [categoryAum, setCategoryAum] = useState<Record<string, number>>({});
  const [growthMode, setGrowthMode] = useState<GrowthMode>("absolute");
  const [chartMode, setChartMode] = useState<ChartMode>("reported");
  const [aprilAumGrowthPct, setAprilAumGrowthPct] = useState(0);
  const [fyAumGrowthPct, setFyAumGrowthPct] = useState(0);
  const [showAprilCol, setShowAprilCol] = useState(false);
  const supabase = useMemo(() => createSupabaseBrowser(), []);

  // Editable assumption overrides
  const [editAssumptions, setEditAssumptions] = useState<Partial<Assumptions>>({});

  const merged = useMemo<Assumptions | null>(() => {
    if (!assumptions) return null;
    return { ...assumptions, ...editAssumptions };
  }, [assumptions, editAssumptions]);

  const setAssField = (key: keyof Assumptions, value: number) => {
    setEditAssumptions((prev) => ({ ...prev, [key]: value }));
  };

  // Load AMCs
  useEffect(() => {
    async function load() {
      const data = await safeQuery<AMC>(supabase.from("amcs").select("*").eq("is_active", true).order("name"), [], "amcs");
      setAmcs(data);
      if (data[0]) setSelectedAmcId(data[0].id);
      setLoading(false);
    }
    load();
  }, [supabase]);

  // Load financials + assumptions when AMC changes
  const loadData = useCallback(async () => {
    if (!selectedAmcId) return;
    const fin = await safeQuery<Financial>(
      supabase.from("amc_financials").select("*").eq("amc_id", selectedAmcId).order("fiscal_year").order("quarter"),
      [], "amc_financials"
    );
    setFinancials(fin);

    const ass = await safeQuery<Assumptions>(
      supabase.from("pat_assumptions").select("*").eq("amc_id", selectedAmcId).limit(1),
      [], "pat_assumptions"
    );
    if (ass.length > 0) {
      setAssumptions(ass[0]);
    } else {
      setAssumptions(null);
    }
    setEditAssumptions({});

    const latestDates = await safeQuery<Pick<AmcScore, "snapshot_date">>(
      supabase.from("amc_scores").select("snapshot_date").is("parent_category", null).order("snapshot_date", { ascending: false }).limit(1),
      [], "amc_scores:latest_date"
    );
    const date = latestDates[0]?.snapshot_date;
    if (date) {
      const catAum = await safeQuery<Pick<AmcScore, "parent_category" | "total_aum">>(
        supabase.from("amc_scores").select("parent_category, total_aum").eq("amc_id", selectedAmcId).eq("snapshot_date", date).not("parent_category", "is", null),
        [], "amc_scores:cat_aum"
      );
      const map: Record<string, number> = {};
      catAum.forEach((r) => { if (r.parent_category) map[r.parent_category] = r.total_aum || 0; });
      setCategoryAum(map);
    }
  }, [selectedAmcId, supabase]);

  useEffect(() => { loadData(); }, [loadData]);

  // Compute projected quarter
  const projection = useMemo(() => {
    if (!merged || financials.length === 0) return null;

    const latest = financials[financials.length - 1];
    const totalAum = Object.values(categoryAum).reduce((s, v) => s + v, 0);

    const revEquity = (categoryAum.equity || 0) * merged.take_rate_equity / 4;
    const revDebt = (categoryAum.debt || 0) * merged.take_rate_debt / 4;
    const revHybrid = (categoryAum.hybrid || 0) * merged.take_rate_hybrid / 4;
    const revSolution = (categoryAum.solution || 0) * merged.take_rate_solution / 4;
    const revOther = (categoryAum.other || 0) * merged.take_rate_other / 4;
    const projRevenue = revEquity + revDebt + revHybrid + revSolution + revOther;

    const projCosts = merged.base_quarterly_cost * (1 + merged.cost_escalation_pct / 4);
    const projOpProfit = projRevenue - projCosts;

    const debtPortion = merged.investment_book * (1 - merged.investment_equity_ratio);
    const equityPortion = merged.investment_book * merged.investment_equity_ratio;
    const projOtherIncome = (debtPortion * merged.base_yield_quarterly) + (equityPortion * merged.nifty_quarterly_return);

    const projPbt = projOpProfit + projOtherIncome;
    const projTax = projPbt * merged.tax_rate;
    const projPat = projPbt - projTax;

    const nextQ = latest.quarter === "Q4" ? "Q1" : `Q${parseInt(latest.quarter.slice(1)) + 1}`;
    const nextFY = latest.quarter === "Q4" ? latest.fiscal_year + 1 : latest.fiscal_year;

    return {
      label: fmtQ(nextFY, nextQ),
      fiscalYear: nextFY,
      quarter: nextQ,
      aum: totalAum,
      revenue: projRevenue,
      revBreakdown: { equity: revEquity, debt: revDebt, hybrid: revHybrid, solution: revSolution, other: revOther },
      costs: projCosts,
      opProfit: projOpProfit,
      otherIncome: projOtherIncome,
      pbt: projPbt,
      tax: projTax,
      pat: projPat,
      impliedTakeRate: totalAum > 0 ? (projRevenue / totalAum) * 4 : 0,
    };
  }, [merged, financials, categoryAum]);

  // Forward projections: April, Q1FY27, FY27
  const forwardProjections = useMemo(() => {
    if (!merged || !projection) return null;

    const grow = (1 + aprilAumGrowthPct);

    // April revenue = each category AUM × growth × take_rate / 12
    const aprilRevEquity   = (categoryAum.equity   || 0) * grow * merged.take_rate_equity   / 12;
    const aprilRevDebt     = (categoryAum.debt     || 0) * grow * merged.take_rate_debt     / 12;
    const aprilRevHybrid   = (categoryAum.hybrid   || 0) * grow * merged.take_rate_hybrid   / 12;
    const aprilRevSolution = (categoryAum.solution || 0) * grow * merged.take_rate_solution / 12;
    const aprilRevOther    = (categoryAum.other    || 0) * grow * merged.take_rate_other    / 12;
    const aprilRevenue = aprilRevEquity + aprilRevDebt + aprilRevHybrid + aprilRevSolution + aprilRevOther;
    const aprilAum = projection.aum * grow;

    // April costs = quarterly cost / 3
    const aprilCosts = merged.base_quarterly_cost * (1 + merged.cost_escalation_pct / 4) / 3;
    const aprilOpProfit = aprilRevenue - aprilCosts;
    const aprilOtherIncome = projection.otherIncome / 3;
    const aprilPbt = aprilOpProfit + aprilOtherIncome;
    const aprilTax = aprilPbt * merged.tax_rate;
    const aprilPat = aprilPbt - aprilTax;

    // Q1FY27 = April × 3
    const q1Revenue    = aprilRevenue    * 3;
    const q1Costs      = aprilCosts      * 3;
    const q1OpProfit   = aprilOpProfit   * 3;
    const q1OtherIncome = aprilOtherIncome * 3;
    const q1Pbt = q1OpProfit + q1OtherIncome;
    const q1Tax = q1Pbt * merged.tax_rate;
    const q1Pat = q1Pbt - q1Tax;

    // FY27 = Q1 × 4, with optional FY AUM growth applied to revenue
    const fyRev = q1Revenue * 4 * (1 + fyAumGrowthPct);
    // Apply annual cost escalation on top of current quarterly base × 4
    const fyCosts      = q1Costs * 4 * (1 + merged.cost_escalation_pct);
    const fyOpProfit   = fyRev - fyCosts;
    const fyOtherIncome = q1OtherIncome * 4;
    const fyPbt = fyOpProfit + fyOtherIncome;
    const fyTax = fyPbt * merged.tax_rate;
    const fyPat = fyPbt - fyTax;
    const fyAum = aprilAum * (1 + fyAumGrowthPct);

    return {
      april: {
        label: "Apr FY27",
        aum: Math.round(aprilAum),
        revenue: Math.round(aprilRevenue),
        costs: Math.round(aprilCosts),
        opProfit: Math.round(aprilOpProfit),
        otherIncome: Math.round(aprilOtherIncome),
        pbt: Math.round(aprilPbt),
        tax: Math.round(aprilTax),
        pat: Math.round(aprilPat),
        takeRate: aprilAum > 0 ? (aprilRevenue / aprilAum) * 12 : 0,
      },
      q1: {
        label: "Q1FY27",
        aum: Math.round(aprilAum),
        revenue: Math.round(q1Revenue),
        costs: Math.round(q1Costs),
        opProfit: Math.round(q1OpProfit),
        otherIncome: Math.round(q1OtherIncome),
        pbt: Math.round(q1Pbt),
        tax: Math.round(q1Tax),
        pat: Math.round(q1Pat),
        takeRate: aprilAum > 0 ? (q1Revenue / aprilAum) * 4 : 0,
      },
      fy: {
        label: "FY27",
        aum: Math.round(fyAum),
        revenue: Math.round(fyRev),
        costs: Math.round(fyCosts),
        opProfit: Math.round(fyOpProfit),
        otherIncome: Math.round(fyOtherIncome),
        pbt: Math.round(fyPbt),
        tax: Math.round(fyTax),
        pat: Math.round(fyPat),
        takeRate: fyAum > 0 ? (fyRev / fyAum) * 4 : 0,
      },
    };
  }, [merged, projection, categoryAum, aprilAumGrowthPct, fyAumGrowthPct]);

  // Chart data with YoY growth + Core mode
  const chartData = useMemo(() => {
    const allQuarters = financials.map((f) => ({
      quarter: fmtQ(f.fiscal_year, f.quarter),
      fiscalYear: f.fiscal_year,
      q: f.quarter,
      Revenue: f.revenue,
      CoreRevenue: f.revenue, // operating revenue = revenue (already net of other income)
      Costs: f.total_costs,
      PAT: f.pat,
      CorePAT: f.pat - f.other_income * (1 - f.tax_rate), // PAT excluding other income contribution
      "Other Income": f.other_income,
      isProjection: false,
    }));

    if (projection) {
      const corePat = projection.pat - projection.otherIncome * (1 - (merged?.tax_rate || 0.25));
      allQuarters.push({
        quarter: projection.label,
        fiscalYear: projection.fiscalYear,
        q: projection.quarter,
        Revenue: Math.round(projection.revenue),
        CoreRevenue: Math.round(projection.revenue),
        Costs: Math.round(projection.costs),
        PAT: Math.round(projection.pat),
        CorePAT: Math.round(corePat),
        "Other Income": Math.round(projection.otherIncome),
        isProjection: true,
      });
    }

    // Calculate YoY growth for each quarter
    return allQuarters.map((item) => {
      // Find same quarter previous year
      const yoyMatch = allQuarters.find(
        (prev) => prev.q === item.q && prev.fiscalYear === item.fiscalYear - 1
      );
      const revYoY = yoyMatch && yoyMatch.Revenue > 0 ? (item.Revenue - yoyMatch.Revenue) / yoyMatch.Revenue : null;
      const patYoY = yoyMatch && yoyMatch.PAT > 0 ? (item.PAT - yoyMatch.PAT) / yoyMatch.PAT : null;
      return {
        ...item,
        "Rev YoY %": revYoY != null ? Math.round(revYoY * 1000) / 10 : null,
        "PAT YoY %": patYoY != null ? Math.round(patYoY * 1000) / 10 : null,
      };
    });
  }, [financials, projection, merged]);

  const selectedAmc = amcs.find((a) => a.id === selectedAmcId);

  // Helper: get value for a given quarter and key, with growth computation
  const getDisplayValue = useCallback((
    row: { key: string; format: (v: number) => string },
    f: Financial,
    idx: number,
  ): { display: string; color?: string } => {
    const val = (f as unknown as Record<string, number>)[row.key];
    if (val == null) return { display: "—" };

    if (growthMode === "absolute") {
      return { display: row.format(val) };
    }

    // Find comparison quarter
    let compVal: number | null = null;
    if (growthMode === "yoy") {
      const match = financials.find(
        (prev) => prev.quarter === f.quarter && prev.fiscal_year === f.fiscal_year - 1
      );
      if (match) compVal = (match as unknown as Record<string, number>)[row.key];
    } else if (growthMode === "qoq") {
      if (idx > 0) {
        compVal = (financials[idx - 1] as unknown as Record<string, number>)[row.key];
      }
    }

    if (compVal == null || compVal === 0) return { display: "—" };
    const growth = (val - compVal) / Math.abs(compVal);
    const color = growth >= 0 ? "#30d158" : "#ff453a";
    return { display: fmtGrowth(growth), color };
  }, [growthMode, financials]);

  if (loading) return (
    <div className="flex items-center justify-center h-[60vh]">
      <div className="w-6 h-6 border-2 border-[#48484a] border-t-[#f5f5f7] rounded-full animate-spin" />
    </div>
  );

  return (
    <div className="animate-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-6 gap-3">
        <div>
          <h1 className="text-[24px] md:text-[28px] font-bold tracking-[-0.03em] text-[#f5f5f7]">AMC PAT Predictor</h1>
          <p className="text-[13px] text-[#98989d] mt-1">Quarterly earnings projection for tracked AMCs</p>
        </div>
        <select
          value={selectedAmcId}
          onChange={(e) => setSelectedAmcId(e.target.value)}
          className="bg-[#1c1c1e] border border-[#38383a] rounded-xl px-4 py-2.5 text-[13px] text-[#f5f5f7] focus:outline-none focus:border-[#0a84ff] self-start"
        >
          {amcs.map((a) => (
            <option key={a.id} value={a.id}>{a.display_name || a.name}</option>
          ))}
        </select>
      </div>

      {financials.length === 0 ? (
        <div className="card p-8 text-center">
          <p className="text-[#636366] text-[14px]">No financial data available for {selectedAmc?.display_name || "this AMC"}</p>
          <p className="text-[#48484a] text-[12px] mt-2">Financial data needs to be added for this AMC to generate projections</p>
        </div>
      ) : (
        <>
          {/* Revenue & PAT trend chart — full width */}
          <div className="card p-4 md:p-6 mb-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-4 gap-2">
              <div>
                <h2 className="text-[15px] font-semibold text-[#f5f5f7]">Revenue & PAT Trend</h2>
                <p className="text-[12px] text-[#636366]">Historical + projected quarter (dashed) · with YoY growth</p>
              </div>
              {/* Core / Reported toggle */}
              <div className="flex items-center gap-1 bg-[#2c2c2e] rounded-lg p-0.5">
                <button
                  onClick={() => setChartMode("reported")}
                  className={`px-3 py-1.5 rounded-md text-[11px] font-medium transition-all ${
                    chartMode === "reported"
                      ? "bg-[#3a3a3c] text-[#f5f5f7] shadow-sm"
                      : "text-[#98989d] hover:text-[#f5f5f7]"
                  }`}
                >
                  Reported
                </button>
                <button
                  onClick={() => setChartMode("core")}
                  className={`px-3 py-1.5 rounded-md text-[11px] font-medium transition-all ${
                    chartMode === "core"
                      ? "bg-[#3a3a3c] text-[#f5f5f7] shadow-sm"
                      : "text-[#98989d] hover:text-[#f5f5f7]"
                  }`}
                >
                  Core (ex Other Income)
                </button>
              </div>
            </div>
            <div className="h-[320px]">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e2" vertical={false} />
                  <XAxis dataKey="quarter" tick={{ fontSize: 10, fill: "#686b72" }} axisLine={false} tickLine={false} />
                  <YAxis yAxisId="left" tick={{ fontSize: 10, fill: "#686b72" }} axisLine={false} tickLine={false} />
                  <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 10, fill: "#636366" }} axisLine={false} tickLine={false} unit="%" />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    // @ts-expect-error -- recharts 3.9 types `value` as ValueType; the old site's (recharts 3.7) number formatter is kept verbatim
                    formatter={(v: number | undefined, name?: string) => {
                      if (v === undefined || v === null) return ["—", name || ""];
                      if ((name || "").includes("%")) return [`${v}%`, name || ""];
                      return [`₹${v} Cr`, name || ""];
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: "11px", paddingTop: "8px" }} />
                  <Bar
                    yAxisId="left"
                    dataKey={chartMode === "core" ? "CoreRevenue" : "Revenue"}
                    name={chartMode === "core" ? "Core Revenue" : "Revenue"}
                    fill="#0a84ff"
                    radius={[4, 4, 0, 0]}
                    opacity={0.8}
                  />
                  <Bar
                    yAxisId="left"
                    dataKey={chartMode === "core" ? "CorePAT" : "PAT"}
                    name={chartMode === "core" ? "Core PAT" : "PAT"}
                    fill="#30d158"
                    radius={[4, 4, 0, 0]}
                    opacity={0.8}
                  />
                  <Line
                    yAxisId="right"
                    dataKey="Rev YoY %"
                    name="Rev YoY %"
                    stroke="#ff9f0a"
                    strokeWidth={2}
                    dot={{ r: 3, fill: "#ff9f0a" }}
                    connectNulls={false}
                  />
                  <Line
                    yAxisId="right"
                    dataKey="PAT YoY %"
                    name="PAT YoY %"
                    stroke="#bf5af2"
                    strokeWidth={2}
                    dot={{ r: 3, fill: "#bf5af2" }}
                    connectNulls={false}
                  />
                  <ReferenceLine yAxisId="right" y={0} stroke="#9a9ca3" strokeDasharray="3 3" />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Assumptions Panel */}
          {merged && (
            <div className="card p-4 md:p-6 mb-6">
              <h2 className="text-[15px] font-semibold text-[#f5f5f7] mb-1">Assumptions</h2>
              <p className="text-[12px] text-[#636366] mb-4">Adjust inputs to see how projections change</p>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                {(["equity", "debt", "hybrid", "other"] as const).map((cat) => {
                  const key = `take_rate_${cat}` as keyof Assumptions;
                  return (
                    <div key={cat}>
                      <label className="text-[11px] text-[#98989d] font-medium capitalize block mb-1">{cat} Take Rate (ann.)</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={0} max={0.015} step={0.0001}
                          value={merged[key] as number}
                          onChange={(e) => setAssField(key, parseFloat(e.target.value))}
                          className="flex-1 accent-[#0a84ff] h-1"
                        />
                        <span className="text-[12px] font-mono text-[#f5f5f7] w-14 text-right">{fmtPct(merged[key] as number, 2)}</span>
                      </div>
                      <p className="text-[10px] text-[#48484a] mt-0.5">AUM: {fmtNum(Math.round(categoryAum[cat] || 0))} Cr</p>
                    </div>
                  );
                })}

                <div>
                  <label className="text-[11px] text-[#98989d] font-medium block mb-1">Cost Escalation (annual)</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min={0} max={0.25} step={0.01}
                      value={merged.cost_escalation_pct}
                      onChange={(e) => setAssField("cost_escalation_pct", parseFloat(e.target.value))}
                      className="flex-1 accent-[#ff453a] h-1"
                    />
                    <span className="text-[12px] font-mono text-[#f5f5f7] w-14 text-right">{fmtPct(merged.cost_escalation_pct, 0)}</span>
                  </div>
                  <p className="text-[10px] text-[#48484a] mt-0.5">Base: {fmtCr(merged.base_quarterly_cost)}/Q</p>
                </div>

                <div>
                  <label className="text-[11px] text-[#98989d] font-medium block mb-1">NIFTY Q Return</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min={-0.15} max={0.15} step={0.005}
                      value={merged.nifty_quarterly_return}
                      onChange={(e) => setAssField("nifty_quarterly_return", parseFloat(e.target.value))}
                      className="flex-1 accent-[#ff9f0a] h-1"
                    />
                    <span className="text-[12px] font-mono text-[#f5f5f7] w-14 text-right">{fmtPct(merged.nifty_quarterly_return, 1)}</span>
                  </div>
                </div>

                <div>
                  <label className="text-[11px] text-[#98989d] font-medium block mb-1">Book Equity Ratio</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min={0} max={1} step={0.05}
                      value={merged.investment_equity_ratio}
                      onChange={(e) => setAssField("investment_equity_ratio", parseFloat(e.target.value))}
                      className="flex-1 accent-[#bf5af2] h-1"
                    />
                    <span className="text-[12px] font-mono text-[#f5f5f7] w-14 text-right">{fmtPct(merged.investment_equity_ratio, 0)}</span>
                  </div>
                  <p className="text-[10px] text-[#48484a] mt-0.5">Book: {fmtCr(merged.investment_book)}</p>
                </div>

                <div>
                  <label className="text-[11px] text-[#98989d] font-medium block mb-1">Tax Rate</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min={0.15} max={0.35} step={0.005}
                      value={merged.tax_rate}
                      onChange={(e) => setAssField("tax_rate", parseFloat(e.target.value))}
                      className="flex-1 accent-[#636366] h-1"
                    />
                    <span className="text-[12px] font-mono text-[#f5f5f7] w-14 text-right">{fmtPct(merged.tax_rate, 1)}</span>
                  </div>
                </div>

                {/* Forward projection growth inputs */}
                <div className="col-span-2 md:col-span-3 lg:col-span-4 border-t border-[#38383a] pt-3 mt-1">
                  <p className="text-[10px] text-[#636366] font-medium uppercase tracking-wide mb-3">Forward Projection Assumptions</p>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-[11px] text-[#98989d] font-medium block mb-1">April AUM Growth (MoM)</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={-0.05} max={0.10} step={0.005}
                          value={aprilAumGrowthPct}
                          onChange={(e) => setAprilAumGrowthPct(parseFloat(e.target.value))}
                          className="flex-1 accent-[#ff9f0a] h-1"
                        />
                        <span className="text-[12px] font-mono text-[#ff9f0a] w-14 text-right">{fmtPct(aprilAumGrowthPct, 1)}</span>
                      </div>
                      <p className="text-[10px] text-[#48484a] mt-0.5">Applied to current AUM → April base</p>
                    </div>
                    <div>
                      <label className="text-[11px] text-[#98989d] font-medium block mb-1">FY27 AUM Growth (FY)</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={-0.10} max={0.30} step={0.01}
                          value={fyAumGrowthPct}
                          onChange={(e) => setFyAumGrowthPct(parseFloat(e.target.value))}
                          className="flex-1 accent-[#5ac8fa] h-1"
                        />
                        <span className="text-[12px] font-mono text-[#5ac8fa] w-14 text-right">{fmtPct(fyAumGrowthPct, 0)}</span>
                      </div>
                      <p className="text-[10px] text-[#48484a] mt-0.5">Applied to Q1FY27 run-rate → FY27</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Historical P&L Table */}
          <div className="card p-0 overflow-hidden">
            <div className="px-4 md:px-6 pt-5 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-semibold text-[#f5f5f7]">Quarterly P&L</h2>
                <p className="text-[12px] text-[#636366] mt-0.5">Historical actuals{projection ? ` + ${projection.label} projected` : ""}</p>
              </div>
              {/* Growth mode dropdown */}
              <select
                value={growthMode}
                onChange={(e) => setGrowthMode(e.target.value as GrowthMode)}
                className="bg-[#2c2c2e] border border-[#38383a] rounded-lg px-3 py-1.5 text-[11px] text-[#f5f5f7] focus:outline-none focus:border-[#0a84ff] self-start"
              >
                <option value="absolute">Absolute (₹ Cr)</option>
                <option value="yoy">YoY Growth %</option>
                <option value="qoq">QoQ Growth %</option>
              </select>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[12px]">
                <thead>
                  <tr className="text-[10px] text-[#636366] font-medium border-b border-[#38383a]">
                    <th className="text-left py-2 px-4 md:px-6 sticky left-0 bg-[#1c1c1e] z-10">Line Item</th>
                    {financials.map((f) => (
                      <th key={`${f.fiscal_year}-${f.quarter}`} className="text-right py-2 px-3 whitespace-nowrap">{fmtQ(f.fiscal_year, f.quarter)}</th>
                    ))}
                    {projection && (
                      <th className="text-right py-2 px-3 whitespace-nowrap text-[#ff9f0a]">{projection.label} (P)</th>
                    )}
                    {forwardProjections && showAprilCol && (
                      <th className="text-right py-2 px-3 whitespace-nowrap text-[#ff9f0a] opacity-70 border-l border-[#38383a]">
                        Apr FY27 (P)
                      </th>
                    )}
                    {forwardProjections && (
                      <th className="text-right py-2 px-3 whitespace-nowrap text-[#ff9f0a] border-l border-[#38383a]">
                        <button
                          onClick={() => setShowAprilCol((v) => !v)}
                          className="inline-flex items-center gap-1 hover:text-[#f5f5f7] transition-colors"
                          title={showAprilCol ? "Hide monthly breakdown" : "Show monthly breakdown"}
                        >
                          <span>{showAprilCol ? "▾" : "▸"}</span>
                          Q1FY27 (P)
                        </button>
                      </th>
                    )}
                    {forwardProjections && (
                      <th className="text-right py-2 px-3 whitespace-nowrap text-[#5ac8fa] border-l border-[#2c2c2e]">
                        FY27 (P)
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {[
                    { label: "Avg AUM (Cr)", key: "avg_aum", proj: projection?.aum, aprilProj: forwardProjections?.april.aum, q1Proj: forwardProjections?.q1.aum, fyProj: forwardProjections?.fy.aum, format: (v: number) => fmtNum(Math.round(v)) },
                    { label: "Revenue", key: "revenue", proj: projection ? Math.round(projection.revenue) : null, aprilProj: forwardProjections?.april.revenue, q1Proj: forwardProjections?.q1.revenue, fyProj: forwardProjections?.fy.revenue, format: (v: number) => fmtNum(v), bold: true },
                    { label: "Total Costs", key: "total_costs", proj: projection ? Math.round(projection.costs) : null, aprilProj: forwardProjections?.april.costs, q1Proj: forwardProjections?.q1.costs, fyProj: forwardProjections?.fy.costs, format: (v: number) => `(${fmtNum(v)})` },
                    { label: "Operating Profit", key: "operating_profit", proj: projection ? Math.round(projection.opProfit) : null, aprilProj: forwardProjections?.april.opProfit, q1Proj: forwardProjections?.q1.opProfit, fyProj: forwardProjections?.fy.opProfit, format: (v: number) => fmtNum(v), bold: true },
                    { label: "Other Income", key: "other_income", proj: projection ? Math.round(projection.otherIncome) : null, aprilProj: forwardProjections?.april.otherIncome, q1Proj: forwardProjections?.q1.otherIncome, fyProj: forwardProjections?.fy.otherIncome, format: (v: number) => fmtNum(v) },
                    { label: "PBT", key: "pbt", proj: projection ? Math.round(projection.pbt) : null, aprilProj: forwardProjections?.april.pbt, q1Proj: forwardProjections?.q1.pbt, fyProj: forwardProjections?.fy.pbt, format: (v: number) => fmtNum(v), bold: true },
                    { label: "Tax", key: "tax", proj: projection ? Math.round(projection.tax) : null, aprilProj: forwardProjections?.april.tax, q1Proj: forwardProjections?.q1.tax, fyProj: forwardProjections?.fy.tax, format: (v: number) => `(${fmtNum(v)})` },
                    { label: "PAT", key: "pat", proj: projection ? Math.round(projection.pat) : null, aprilProj: forwardProjections?.april.pat, q1Proj: forwardProjections?.q1.pat, fyProj: forwardProjections?.fy.pat, format: (v: number) => fmtNum(v), bold: true, highlight: true },
                  ].map((row) => (
                    <tr key={row.label} className={`border-b border-[#2c2c2e] last:border-0 ${row.highlight ? "bg-[#2c2c2e]/40" : ""}`}>
                      <td className={`py-2.5 px-4 md:px-6 text-[#98989d] sticky left-0 bg-[#1c1c1e] z-10 ${row.bold ? "font-semibold text-[#f5f5f7]" : ""}`}>{row.label}</td>
                      {financials.map((f, idx) => {
                        if (growthMode === "absolute") {
                          const val = (f as unknown as Record<string, number>)[row.key];
                          return (
                            <td key={`${f.fiscal_year}-${f.quarter}`} className={`py-2.5 px-3 text-right font-mono ${row.bold ? "font-semibold text-[#f5f5f7]" : "text-[#d1d1d6]"}`}>
                              {val != null ? row.format(val) : "—"}
                            </td>
                          );
                        }
                        // Growth mode
                        const { display, color } = getDisplayValue(row, f, idx);
                        return (
                          <td
                            key={`${f.fiscal_year}-${f.quarter}`}
                            className={`py-2.5 px-3 text-right font-mono text-[12px] ${row.bold ? "font-semibold" : ""}`}
                            style={color ? { color } : { color: "#333333" }}
                          >
                            {display}
                          </td>
                        );
                      })}
                      {projection && (
                        <td className={`py-2.5 px-3 text-right font-mono text-[#ff9f0a] ${row.bold ? "font-semibold" : ""}`}>
                          {growthMode === "absolute" && row.proj != null ? row.format(row.proj) : growthMode !== "absolute" ? (() => {
                            if (row.proj == null) return "—";
                            let compVal: number | null = null;
                            if (growthMode === "yoy") {
                              const match = financials.find(
                                (prev) => prev.quarter === projection.quarter && prev.fiscal_year === projection.fiscalYear - 1
                              );
                              if (match) compVal = (match as unknown as Record<string, number>)[row.key];
                            } else if (growthMode === "qoq" && financials.length > 0) {
                              compVal = (financials[financials.length - 1] as unknown as Record<string, number>)[row.key];
                            }
                            if (compVal == null || compVal === 0) return "—";
                            const growth = (row.proj - compVal) / Math.abs(compVal);
                            return fmtGrowth(growth);
                          })() : "—"}
                        </td>
                      )}
                      {/* April (monthly, expandable) */}
                      {forwardProjections && showAprilCol && (
                        <td className={`py-2.5 px-3 text-right font-mono text-[#ff9f0a] opacity-70 border-l border-[#38383a] ${row.bold ? "font-semibold" : ""}`}>
                          {growthMode === "absolute" && row.aprilProj != null ? row.format(row.aprilProj) : "—"}
                        </td>
                      )}
                      {/* Q1FY27 */}
                      {forwardProjections && (
                        <td className={`py-2.5 px-3 text-right font-mono text-[#ff9f0a] border-l border-[#38383a] ${row.bold ? "font-semibold" : ""}`}>
                          {growthMode === "absolute" && row.q1Proj != null ? row.format(row.q1Proj) : "—"}
                        </td>
                      )}
                      {/* FY27 annual */}
                      {forwardProjections && (
                        <td className={`py-2.5 px-3 text-right font-mono text-[#5ac8fa] border-l border-[#2c2c2e] ${row.bold ? "font-semibold" : ""}`}>
                          {growthMode === "absolute" && row.fyProj != null ? row.format(row.fyProj) : "—"}
                        </td>
                      )}
                    </tr>
                  ))}
                  {/* Margins row */}
                  <tr className="border-t border-[#38383a]">
                    <td className="py-2.5 px-4 md:px-6 text-[#636366] text-[11px] sticky left-0 bg-[#1c1c1e] z-10">OPM %</td>
                    {financials.map((f) => (
                      <td key={`m-${f.fiscal_year}-${f.quarter}`} className="py-2.5 px-3 text-right font-mono text-[11px] text-[#636366]">
                        {f.revenue > 0 ? fmtPct(f.operating_profit / f.revenue) : "—"}
                      </td>
                    ))}
                    {projection && <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#ff9f0a]">{projection.revenue > 0 ? fmtPct(projection.opProfit / projection.revenue) : "—"}</td>}
                    {forwardProjections && showAprilCol && <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#ff9f0a] opacity-70 border-l border-[#38383a]">{forwardProjections.april.revenue > 0 ? fmtPct(forwardProjections.april.opProfit / forwardProjections.april.revenue) : "—"}</td>}
                    {forwardProjections && <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#ff9f0a] border-l border-[#38383a]">{forwardProjections.q1.revenue > 0 ? fmtPct(forwardProjections.q1.opProfit / forwardProjections.q1.revenue) : "—"}</td>}
                    {forwardProjections && <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#5ac8fa] border-l border-[#2c2c2e]">{forwardProjections.fy.revenue > 0 ? fmtPct(forwardProjections.fy.opProfit / forwardProjections.fy.revenue) : "—"}</td>}
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 md:px-6 text-[#636366] text-[11px] sticky left-0 bg-[#1c1c1e] z-10">PAT Margin %</td>
                    {financials.map((f) => (
                      <td key={`pm-${f.fiscal_year}-${f.quarter}`} className="py-2.5 px-3 text-right font-mono text-[11px] text-[#636366]">
                        {f.revenue > 0 ? fmtPct(f.pat / f.revenue) : "—"}
                      </td>
                    ))}
                    {projection && <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#ff9f0a]">{projection.revenue > 0 ? fmtPct(projection.pat / projection.revenue) : "—"}</td>}
                    {forwardProjections && showAprilCol && <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#ff9f0a] opacity-70 border-l border-[#38383a]">{forwardProjections.april.revenue > 0 ? fmtPct(forwardProjections.april.pat / forwardProjections.april.revenue) : "—"}</td>}
                    {forwardProjections && <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#ff9f0a] border-l border-[#38383a]">{forwardProjections.q1.revenue > 0 ? fmtPct(forwardProjections.q1.pat / forwardProjections.q1.revenue) : "—"}</td>}
                    {forwardProjections && <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#5ac8fa] border-l border-[#2c2c2e]">{forwardProjections.fy.revenue > 0 ? fmtPct(forwardProjections.fy.pat / forwardProjections.fy.revenue) : "—"}</td>}
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 md:px-6 text-[#636366] text-[11px] sticky left-0 bg-[#1c1c1e] z-10">Take Rate (ann.)</td>
                    {financials.map((f) => (
                      <td key={`tr-${f.fiscal_year}-${f.quarter}`} className="py-2.5 px-3 text-right font-mono text-[11px] text-[#636366]">
                        {f.avg_aum > 0 ? fmtPct((f.revenue / f.avg_aum) * 4, 2) : "—"}
                      </td>
                    ))}
                    {projection && <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#ff9f0a]">{fmtPct(projection.impliedTakeRate, 2)}</td>}
                    {forwardProjections && showAprilCol && <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#ff9f0a] opacity-70 border-l border-[#38383a]">{fmtPct(forwardProjections.april.takeRate, 2)}</td>}
                    {forwardProjections && <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#ff9f0a] border-l border-[#38383a]">{fmtPct(forwardProjections.q1.takeRate, 2)}</td>}
                    {forwardProjections && <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#5ac8fa] border-l border-[#2c2c2e]">{fmtPct(forwardProjections.fy.takeRate, 2)}</td>}
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 md:px-6 text-[#636366] text-[11px] sticky left-0 bg-[#1c1c1e] z-10">Eff. Tax Rate</td>
                    {financials.map((f) => (
                      <td key={`tx-${f.fiscal_year}-${f.quarter}`} className="py-2.5 px-3 text-right font-mono text-[11px] text-[#636366]">
                        {fmtPct(f.tax_rate)}
                      </td>
                    ))}
                    {projection && <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#ff9f0a]">{fmtPct(merged?.tax_rate)}</td>}
                    {forwardProjections && showAprilCol && <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#ff9f0a] opacity-70 border-l border-[#38383a]">{fmtPct(merged?.tax_rate)}</td>}
                    {forwardProjections && <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#ff9f0a] border-l border-[#38383a]">{fmtPct(merged?.tax_rate)}</td>}
                    {forwardProjections && <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#5ac8fa] border-l border-[#2c2c2e]">{fmtPct(merged?.tax_rate)}</td>}
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 md:px-6 text-[#636366] text-[11px] sticky left-0 bg-[#1c1c1e] z-10">Investment Book</td>
                    {financials.map((f) => (
                      <td key={`ib-${f.fiscal_year}-${f.quarter}`} className="py-2.5 px-3 text-right font-mono text-[11px] text-[#636366]">
                        {f.investment_book ? fmtNum(Math.round(f.investment_book)) : "—"}
                      </td>
                    ))}
                    {projection && <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#ff9f0a]">{fmtNum(Math.round(merged?.investment_book || 0))}</td>}
                    {forwardProjections && showAprilCol && <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#ff9f0a] opacity-70 border-l border-[#38383a]">{fmtNum(Math.round(merged?.investment_book || 0))}</td>}
                    {forwardProjections && <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#ff9f0a] border-l border-[#38383a]">{fmtNum(Math.round(merged?.investment_book || 0))}</td>}
                    {forwardProjections && <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#5ac8fa] border-l border-[#2c2c2e]">{fmtNum(Math.round(merged?.investment_book || 0))}</td>}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
