// Ported from tusk-amc-dashboard @ 8eb55f9 (src/app/(app)/valuations/page.tsx) -- AMC Score.
// Logic and figures unchanged. Changes: imports point at src/lib/score; next/link is
// the in-tab ScoreLink; chart grid/axis colours lightened for the AMC Analytics theme;
// CMP auto-fill comes from this app's DHAN prices (props) instead of Yahoo /api/prices.
/* eslint-disable react-hooks/set-state-in-effect -- ported verbatim from the old site (linted with eslint-config-next 15, which predates these rules); left unchanged so the pages behave exactly as they do there. */
"use client";

import { useEffect, useRef, useState, useMemo } from "react";
import { createSupabaseBrowser } from "@/lib/score/client";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Cell, ReferenceLine } from "recharts";
import { tooltipStyle } from "@/lib/score/shared-ui";
import { safeQuery } from "@/lib/score/supabase-query";

interface Financial {
  fiscal_year: number;
  quarter: string;
  pat: number;
  revenue: number;
}

// Listed AMCs with approximate shares outstanding (in Cr)
// User can override these in the UI
const LISTED_AMC_CONFIG: Record<string, { displayName: string; shares: number; nameMatch: string; yahoo: string }> = {
  HDFC:   { displayName: "HDFC AMC",   shares: 21.3,  nameMatch: "HDFC",   yahoo: "HDFCAMC.NS" },
  ICICI:  { displayName: "ICICI Pru",  shares: 64.2,  nameMatch: "ICICI",  yahoo: "ICICIAMC.NS" },
  Nippon: { displayName: "Nippon",     shares: 61.5,  nameMatch: "Nippon", yahoo: "NAM-INDIA.NS" },
  Aditya: { displayName: "ABSL AMC",   shares: 28.9,  nameMatch: "Aditya", yahoo: "ABSLAMC.NS" },
  SBI:    { displayName: "SBI AMC",    shares: 9.86,  nameMatch: "SBI",     yahoo: "" },  // not listed
};

function pegColor(peg: number | null): string {
  if (peg === null || !isFinite(peg) || peg < 0) return "#636366";
  if (peg < 1.0) return "#30d158";
  if (peg < 2.0) return "#ff9f0a";
  return "#ff453a";
}

function pegLabel(peg: number | null): string {
  if (peg === null || !isFinite(peg)) return "—";
  if (peg < 0) return "Neg. growth";
  if (peg < 1.0) return "Undervalued";
  if (peg < 2.0) return "Fair";
  return "Expensive";
}

function fmtNum(v: number | null | undefined, d = 1): string {
  if (v == null || !isFinite(v)) return "—";
  return v.toLocaleString("en-IN", { maximumFractionDigits: d });
}

function fmtPct(v: number | null | undefined, d = 1): string {
  if (v == null || !isFinite(v)) return "—";
  return `${(v * 100).toFixed(d)}%`;
}

// Compute TTM PAT from sorted quarterly financials
function ttmPat(financials: Financial[], offsetQuarters = 0): number | null {
  const sorted = [...financials].sort((a, b) =>
    a.fiscal_year !== b.fiscal_year ? a.fiscal_year - b.fiscal_year : a.quarter.localeCompare(b.quarter)
  );
  const slice = sorted.slice(-(4 + offsetQuarters), sorted.length - offsetQuarters || undefined);
  if (slice.length < 4) return null;
  const last4 = slice.slice(-4);
  return last4.reduce((s, f) => s + (f.pat || 0), 0);
}

export type ScoreCmpPrices = Partial<Record<"HDFC" | "ICICI" | "Nippon" | "Aditya" | "SBI", number | null>>;

export default function ValuationsPage({ prices, priceSourceLabel }: { prices?: ScoreCmpPrices; priceSourceLabel?: string | null } = {}) {
  const supabase = useMemo(() => createSupabaseBrowser(), []);
  const [financialsMap, setFinancialsMap] = useState<Record<string, Financial[]>>({});
  const [loading, setLoading] = useState(true);

  // User-editable: CMP per AMC (₹) — auto-filled from live prices, editable.
  const [cmpMap, setCmpMap] = useState<Record<string, string>>({
    HDFC: "", ICICI: "", Nippon: "", Aditya: "", SBI: "",
  });
  const [priceSource, setPriceSource] = useState<string | null>(null);

  // Auto-fill CMP from this app's DHAN prices (live in market hours, else the
  // last stored close), handed in by AMC Analytics -- replacing the old site's
  // Yahoo /api/prices (user's choice, 2026-12-03). Only fills cells the user
  // hasn't typed into, so manual overrides are preserved, as before.
  // Once, like the old site's single fetch: later price polls don't refill a
  // cell the user has cleared to retype.
  const filledRef = useRef(false);
  useEffect(() => {
    if (!prices || filledRef.current) return;
    filledRef.current = true;
    setCmpMap((prev) => {
      const next = { ...prev };
      for (const [k, v] of Object.entries(prices)) {
        if (typeof v === "number" && (!next[k] || next[k] === "")) next[k] = String(v);
      }
      return next;
    });
    if (priceSourceLabel) setPriceSource(priceSourceLabel);
  }, [prices, priceSourceLabel]);

  // User-editable: shares outstanding (Cr)
  const [sharesMap, setSharesMap] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(LISTED_AMC_CONFIG).map(([k, v]) => [k, String(v.shares)]))
  );

  useEffect(() => {
    async function load() {
      const amcs = await safeQuery<{ id: string; name: string }>(supabase.from("amcs").select("id, name").eq("is_active", true), [], "amcs");
      if (!amcs.length) return;

      // Map each listed AMC key to its Supabase ID
      const idMap: Record<string, string> = {};
      for (const [key, cfg] of Object.entries(LISTED_AMC_CONFIG)) {
        const match = amcs.find((a) => a.name.startsWith(cfg.nameMatch));
        if (match) idMap[key] = match.id;
      }

      // Fetch financials for all matched AMCs in parallel
      const entries = await Promise.all(
        Object.entries(idMap).map(async ([key, id]) => {
          const data = await safeQuery(
            supabase.from("amc_financials").select("fiscal_year, quarter, pat, revenue").eq("amc_id", id).order("fiscal_year").order("quarter"),
            [], "amc_financials"
          );
          return [key, data as Financial[]] as const;
        })
      );
      setFinancialsMap(Object.fromEntries(entries));
      setLoading(false);
    }
    load();
  }, [supabase]);

  // Derived metrics per AMC
  const metrics = useMemo(() => {
    return Object.keys(LISTED_AMC_CONFIG).map((key) => {
      const cfg = LISTED_AMC_CONFIG[key];
      const financials = financialsMap[key] || [];
      const cmp = parseFloat(cmpMap[key]) || null;
      const shares = parseFloat(sharesMap[key]) || cfg.shares;

      const currentTTM = ttmPat(financials, 0);       // last 4 quarters
      const priorTTM   = ttmPat(financials, 4);       // 4 quarters ending 1Y ago

      const ttmEps = currentTTM != null ? currentTTM / shares : null;
      const priorEps = priorTTM != null ? priorTTM / shares : null;
      const epsGrowthPct = ttmEps != null && priorEps != null && priorEps > 0
        ? (ttmEps - priorEps) / priorEps
        : null;

      const marketCap = cmp != null ? cmp * shares : null; // ₹Cr = CMP(₹) × shares(Cr)
      // P/E = Market Cap (Cr) / TTM PAT (Cr) = CMP / EPS (Rs)
      const pe = cmp != null && ttmEps != null && ttmEps > 0 ? cmp / ttmEps : null;
      const peg = pe != null && epsGrowthPct != null && epsGrowthPct > 0
        ? pe / (epsGrowthPct * 100)
        : null;

      // Latest quarter's quarterly PAT annualized (for reference)
      const sorted = [...financials].sort((a, b) =>
        a.fiscal_year !== b.fiscal_year ? a.fiscal_year - b.fiscal_year : a.quarter.localeCompare(b.quarter)
      );
      const latestQ = sorted[sorted.length - 1];

      return {
        key,
        displayName: cfg.displayName,
        shares,
        cmp,
        marketCap,
        currentTTM,
        ttmEps,
        priorEps,
        epsGrowthPct,
        pe,
        peg,
        latestQ,
        hasData: financials.length > 0,
      };
    });
  }, [financialsMap, cmpMap, sharesMap]);

  const chartData = metrics
    .filter((m) => m.peg !== null && isFinite(m.peg) && m.peg > 0)
    .map((m) => ({ name: m.displayName, PEG: parseFloat(m.peg!.toFixed(2)) }))
    .sort((a, b) => a.PEG - b.PEG);

  if (loading) return (
    <div className="flex items-center justify-center h-[60vh]">
      <div className="w-6 h-6 border-2 border-[#48484a] border-t-[#f5f5f7] rounded-full animate-spin" />
    </div>
  );

  return (
    <div className="animate-in">
      <div className="mb-6">
        <h1 className="text-[24px] md:text-[28px] font-bold tracking-[-0.03em] text-[#f5f5f7]">Valuations</h1>
        <p className="text-[13px] text-[#98989d] mt-1">PEG ratio analysis for listed AMC stocks · TTM earnings from financial data</p>
      </div>

      {/* CMP Input Panel */}
      <div className="card p-4 md:p-6 mb-6">
        <h2 className="text-[15px] font-semibold text-[#f5f5f7] mb-1">Market Inputs</h2>
        <p className="text-[12px] text-[#636366] mb-4">
          {priceSource
            ? `CMP auto-filled from ${priceSource} — editable; verify shares outstanding`
            : "Enter current market price (CMP) and verify shares outstanding"}
        </p>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
          {metrics.map((m) => (
            <div key={m.key}>
              <p className="text-[11px] font-semibold text-[#f5f5f7] mb-2">{m.displayName}</p>
              <div className="space-y-2">
                <div>
                  <label className="text-[10px] text-[#636366] block mb-1">CMP (₹)</label>
                  <input
                    type="number"
                    placeholder="e.g. 4200"
                    value={cmpMap[m.key]}
                    onChange={(e) => setCmpMap((prev) => ({ ...prev, [m.key]: e.target.value }))}
                    className="w-full bg-[#2c2c2e] border border-[#38383a] rounded-lg px-3 py-2 text-[12px] text-[#f5f5f7] focus:outline-none focus:border-[#0a84ff] font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-[#636366] block mb-1">Shares (Cr)</label>
                  <input
                    type="number"
                    value={sharesMap[m.key]}
                    onChange={(e) => setSharesMap((prev) => ({ ...prev, [m.key]: e.target.value }))}
                    className="w-full bg-[#2c2c2e] border border-[#38383a] rounded-lg px-3 py-2 text-[12px] text-[#98989d] focus:outline-none focus:border-[#0a84ff] font-mono"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* PEG Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4 mb-6">
        {metrics.map((m) => {
          const color = pegColor(m.peg);
          return (
            <div key={m.key} className="card p-4" style={{ borderColor: m.peg !== null ? `${color}30` : undefined }}>
              <p className="text-[11px] text-[#98989d] font-medium mb-3">{m.displayName}</p>
              <div className="mb-2">
                <p className="text-[28px] font-bold tracking-[-0.03em]" style={{ color: m.peg !== null ? color : "#48484a" }}>
                  {m.peg !== null && isFinite(m.peg) && m.peg > 0 ? fmtNum(m.peg, 1) + "x" : "—"}
                </p>
                <p className="text-[11px] mt-0.5" style={{ color }}>
                  {pegLabel(m.peg)}
                </p>
              </div>
              <div className="space-y-1 pt-2 border-t border-[#2c2c2e]">
                <div className="flex justify-between text-[10px]">
                  <span className="text-[#636366]">P/E</span>
                  <span className="text-[#d1d1d6] font-mono">{m.pe != null ? fmtNum(m.pe, 1) + "x" : "—"}</span>
                </div>
                <div className="flex justify-between text-[10px]">
                  <span className="text-[#636366]">EPS growth</span>
                  <span className="font-mono" style={{ color: m.epsGrowthPct != null && m.epsGrowthPct > 0 ? "#30d158" : "#ff453a" }}>
                    {m.epsGrowthPct != null ? fmtPct(m.epsGrowthPct) : "—"}
                  </span>
                </div>
                <div className="flex justify-between text-[10px]">
                  <span className="text-[#636366]">TTM EPS</span>
                  <span className="text-[#d1d1d6] font-mono">{m.ttmEps != null ? "₹" + fmtNum(m.ttmEps, 1) : "—"}</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* PEG Chart */}
      {chartData.length > 0 && (
        <div className="card p-4 md:p-6 mb-6">
          <h2 className="text-[15px] font-semibold text-[#f5f5f7] mb-1">PEG Comparison</h2>
          <p className="text-[12px] text-[#636366] mb-4">Lower is better · &lt;1 undervalued · 1–2 fair · &gt;2 expensive</p>
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} layout="vertical" margin={{ left: 8, right: 32 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e2" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 10, fill: "#636366" }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 11, fill: "#686b72" }} axisLine={false} tickLine={false} width={72} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  // @ts-expect-error -- recharts 3.9 types `value` as ValueType; the old site's (recharts 3.7) number formatter is kept verbatim
                  formatter={(v: number | undefined) => [v != null ? v + "x" : "—", "PEG"]}
                />
                <ReferenceLine x={1} stroke="#30d158" strokeDasharray="4 2" label={{ value: "1x", fontSize: 10, fill: "#30d158", position: "top" }} />
                <ReferenceLine x={2} stroke="#ff453a" strokeDasharray="4 2" label={{ value: "2x", fontSize: 10, fill: "#ff453a", position: "top" }} />
                <Bar dataKey="PEG" radius={[0, 4, 4, 0]}>
                  {chartData.map((entry) => (
                    <Cell key={entry.name} fill={pegColor(entry.PEG)} opacity={0.85} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Detailed Metrics Table */}
      <div className="card p-0 overflow-hidden">
        <div className="px-4 md:px-6 pt-5 pb-3">
          <h2 className="text-[15px] font-semibold text-[#f5f5f7]">PEG Detail</h2>
          <p className="text-[12px] text-[#636366] mt-0.5">TTM = trailing 12 months · EPS growth = YoY TTM comparison</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-[10px] text-[#636366] font-medium border-b border-[#38383a]">
                <th className="text-left py-2 px-4 md:px-6 sticky left-0 bg-[#1c1c1e] z-10">AMC</th>
                <th className="text-right py-2 px-3">CMP (₹)</th>
                <th className="text-right py-2 px-3">Mkt Cap (Cr)</th>
                <th className="text-right py-2 px-3">TTM PAT (Cr)</th>
                <th className="text-right py-2 px-3">TTM EPS (₹)</th>
                <th className="text-right py-2 px-3">Prior EPS (₹)</th>
                <th className="text-right py-2 px-3">EPS Growth</th>
                <th className="text-right py-2 px-3">P/E</th>
                <th className="text-right py-2 px-3 font-bold text-[#f5f5f7]">PEG</th>
              </tr>
            </thead>
            <tbody>
              {metrics.map((m) => {
                const color = pegColor(m.peg);
                return (
                  <tr key={m.key} className="border-b border-[#2c2c2e] last:border-0 hover:bg-[#2c2c2e]/30">
                    <td className="py-3 px-4 md:px-6 sticky left-0 bg-[#1c1c1e] z-10 font-semibold text-[#f5f5f7]">
                      {m.displayName}
                      {!m.hasData && <span className="ml-2 text-[10px] text-[#48484a] font-normal">no data</span>}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-[#d1d1d6]">
                      {m.cmp != null ? "₹" + fmtNum(m.cmp, 0) : <span className="text-[#48484a]">—</span>}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-[#d1d1d6]">
                      {m.marketCap != null ? fmtNum(m.marketCap, 0) : "—"}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-[#d1d1d6]">
                      {m.currentTTM != null ? fmtNum(m.currentTTM, 0) : "—"}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-[#d1d1d6]">
                      {m.ttmEps != null ? "₹" + fmtNum(m.ttmEps, 1) : "—"}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-[#636366]">
                      {m.priorEps != null ? "₹" + fmtNum(m.priorEps, 1) : "—"}
                    </td>
                    <td className="py-3 px-3 text-right font-mono" style={{
                      color: m.epsGrowthPct != null ? (m.epsGrowthPct > 0 ? "#30d158" : "#ff453a") : "#636366"
                    }}>
                      {m.epsGrowthPct != null ? (m.epsGrowthPct > 0 ? "+" : "") + fmtPct(m.epsGrowthPct) : "—"}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-[#d1d1d6]">
                      {m.pe != null ? fmtNum(m.pe, 1) + "x" : "—"}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-semibold" style={{ color }}>
                      {m.peg != null && isFinite(m.peg) && m.peg > 0
                        ? fmtNum(m.peg, 2) + "x"
                        : <span className="text-[#48484a]">—</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="px-4 md:px-6 py-3 border-t border-[#2c2c2e]">
          <p className="text-[10px] text-[#48484a]">
            PEG = P/E ÷ EPS Growth (%) · TTM PAT sourced from financial records · Shares outstanding are editable above · Enter CMP to compute P/E and PEG
          </p>
        </div>
      </div>
    </div>
  );
}
