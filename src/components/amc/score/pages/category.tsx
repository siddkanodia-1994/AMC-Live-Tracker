// Ported from tusk-amc-dashboard @ 8eb55f9 (src/app/(app)/category/[name]/page.tsx) -- AMC Score.
// Logic and figures unchanged. Changes: imports point at src/lib/score; next/link is
// the in-tab ScoreLink; chart grid/axis colours lightened for the AMC Analytics theme.
/* eslint-disable react-hooks/static-components -- ported verbatim from the old site (linted with eslint-config-next 15, which predates these rules); left unchanged so the pages behave exactly as they do there. */
"use client";

import { useEffect, useState, useMemo } from "react";
import { createSupabaseBrowser } from "@/lib/score/client";
import type { AMC, FundScore, FundCategory } from "@/lib/score/types";
import { safeQuery, safeQueryAll } from "@/lib/score/supabase-query";
import { ArrowLeft, ArrowUpDown } from "lucide-react";
import Link from "../score-nav";
import { isMtdDate, isVisibleSnapshot, windowedDates } from "@/lib/score/constants";

type SortKey = "name" | "amc" | "score" | "score6m" | "score1y" | "aum" | "mktShare";

const fmt = (v: number | null | undefined, d = 2) => v != null ? v.toFixed(d) : "\u2014";

interface FundWithAum extends FundScore {
  aum_crores: number;
}

// The category arrives from the tab (?score=/category/<name>) instead of the route params.
export default function CategoryDrilldownPage({ name: rawName }: { name: string }) {
  const categoryName = decodeURIComponent(rawName).replace(/-/g, " ");

  const [funds, setFunds] = useState<FundWithAum[]>([]);
  const [historicalFunds, setHistoricalFunds] = useState<FundScore[]>([]);
  const [allDates, setAllDates] = useState<string[]>([]);
  const [amcs, setAmcs] = useState<AMC[]>([]);
  const [loading, setLoading] = useState(true);
  const [sortKey, setSortKey] = useState<SortKey>("score");
  const [sortAsc, setSortAsc] = useState(false);
  const [snapshotDate, setSnapshotDate] = useState("");
  const supabase = useMemo(() => createSupabaseBrowser(), []);

  useEffect(() => {
    async function load() {
      const cats = await safeQuery<FundCategory>(
        supabase.from("fund_categories").select("*").order("name"),
        [], "fund_categories"
      );

      const matchingCats = cats.filter(
        (c) => c.name.toLowerCase() === categoryName.toLowerCase()
      );
      if (matchingCats.length === 0) { setLoading(false); return; }
      const catIds = matchingCats.map((c) => c.id);

      const amcsData = await safeQuery<AMC>(
        supabase.from("amcs").select("*").eq("is_active", true),
        [], "amcs"
      );
      setAmcs(amcsData);

      const [dateRows, frozenRows] = await Promise.all([
        safeQuery<{ snapshot_date: string }>(
          supabase.from("amc_scores").select("snapshot_date").is("parent_category", null).order("snapshot_date", { ascending: false }).limit(500),
          [], "amc_scores:dates"
        ),
        safeQuery<{ snapshot_date: string }>(
          supabase.from("monthly_snapshots").select("snapshot_date").eq("is_frozen", true),
          [], "monthly_snapshots:frozen"
        ),
      ]);
      const frozenSet = new Set(frozenRows.map((r) => r.snapshot_date));
      const dates = [...new Set(dateRows.map((r) => r.snapshot_date))]
        .filter((d) => isVisibleSnapshot(d, frozenSet))
        .sort();
      setAllDates(dates);

      const latestDate = dates[dates.length - 1];
      if (!latestDate) { setLoading(false); return; }
      setSnapshotDate(latestDate);

      const fundScores = await safeQueryAll<FundScore>(
        (from, to) => supabase
          .from("fund_scores").select("*")
          .eq("snapshot_date", latestDate)
          .in("fund_category_id", catIds)
          .order("final_score", { ascending: false, nullsFirst: false })
          .range(from, to),
        "fund_scores"
      );

      const snapshots = await safeQueryAll<{ scheme_name: string; fund_category_id: number; aum_crores: number | null }>(
        (from, to) => supabase
          .from("monthly_snapshots").select("scheme_name, fund_category_id, aum_crores")
          .eq("snapshot_date", latestDate)
          .in("fund_category_id", catIds)
          .range(from, to),
        "monthly_snapshots"
      );

      const aumMap = new Map<string, number>();
      snapshots.forEach((s) => {
        aumMap.set(`${s.scheme_name}|${s.fund_category_id}`, s.aum_crores || 0);
      });

      setFunds(fundScores.map((f) => ({
        ...f,
        aum_crores: aumMap.get(`${f.scheme_name}|${f.fund_category_id}`) || 0,
      })));

      const last12Dates = windowedDates(dates, 12); // ~12 months of cuts (fortnightly-aware)
      if (last12Dates.length > 1) {
        const historicalFunds = await safeQueryAll<FundScore>(
          (from, to) => supabase.from("fund_scores")
            .select("scheme_name, fund_category_id, snapshot_date, final_score, amc_id")
            .in("fund_category_id", catIds)
            .in("snapshot_date", last12Dates)
            .range(from, to),
          "historical_fund_scores"
        );
        setHistoricalFunds(historicalFunds);
      }

      setLoading(false);
    }
    load();
  }, [categoryName, supabase]);

  const totalAum = useMemo(() => funds.reduce((s, f) => s + (f.aum_crores || 0), 0), [funds]);
  const avgScore = useMemo(() => {
    const scored = funds.filter((f) => f.final_score != null);
    return scored.length > 0 ? scored.reduce((s, f) => s + (f.final_score ?? 0), 0) / scored.length : 0;
  }, [funds]);

  // Rolling averages
  const fundRollingScores = useMemo(() => {
    const last6Dates = windowedDates(allDates, 6);   // calendar-window (fortnightly-aware)
    const last12Dates = windowedDates(allDates, 12);
    const map = new Map<string, { avg6m: number | null; avg1y: number | null }>();

    for (const fund of funds) {
      const key = `${fund.scheme_name}|${fund.fund_category_id}`;
      const hist = historicalFunds.filter(
        (h) => h.scheme_name === fund.scheme_name && h.fund_category_id === fund.fund_category_id
      );
      const s6 = last6Dates.map((d) => hist.find((h) => h.snapshot_date === d)?.final_score).filter((v): v is number => v != null);
      const s12 = last12Dates.map((d) => hist.find((h) => h.snapshot_date === d)?.final_score).filter((v): v is number => v != null);
      map.set(key, {
        avg6m: s6.length > 0 ? s6.reduce((a, b) => a + b, 0) / s6.length : null,
        avg1y: s12.length > 0 ? s12.reduce((a, b) => a + b, 0) / s12.length : null,
      });
    }
    return map;
  }, [funds, historicalFunds, allDates]);

  const sortedFunds = useMemo(() => {
    return [...funds].sort((a, b) => {
      let va: number | string | null, vb: number | string | null;
      const keyA = `${a.scheme_name}|${a.fund_category_id}`;
      const keyB = `${b.scheme_name}|${b.fund_category_id}`;
      switch (sortKey) {
        case "name": va = a.scheme_name; vb = b.scheme_name; break;
        case "amc": {
          const amcA = amcs.find((am) => am.id === a.amc_id)?.name || "";
          const amcB = amcs.find((am) => am.id === b.amc_id)?.name || "";
          va = amcA; vb = amcB; break;
        }
        case "score": va = a.final_score ?? 0; vb = b.final_score ?? 0; break;
        case "score6m": va = fundRollingScores.get(keyA)?.avg6m ?? 0; vb = fundRollingScores.get(keyB)?.avg6m ?? 0; break;
        case "score1y": va = fundRollingScores.get(keyA)?.avg1y ?? 0; vb = fundRollingScores.get(keyB)?.avg1y ?? 0; break;
        case "aum": va = a.aum_crores ?? 0; vb = b.aum_crores ?? 0; break;
        case "mktShare": va = totalAum > 0 ? (a.aum_crores ?? 0) / totalAum : 0; vb = totalAum > 0 ? (b.aum_crores ?? 0) / totalAum : 0; break;
        default: va = a.final_score ?? 0; vb = b.final_score ?? 0;
      }
      if (typeof va === "string") return sortAsc ? va.localeCompare(vb as string) : (vb as string).localeCompare(va);
      return sortAsc ? (va as number) - (vb as number) : (vb as number) - (va as number);
    });
  }, [funds, amcs, sortKey, sortAsc, fundRollingScores, totalAum]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc(!sortAsc);
    else { setSortKey(key); setSortAsc(key === "name" || key === "amc"); }
  };

  const SortHeader = ({ label, k, align = "right" }: { label: string; k: SortKey; align?: string }) => (
    <th className={`py-2.5 pr-4 md:pr-6 cursor-pointer select-none hover:text-[#f5f5f7] transition-colors whitespace-nowrap ${align === "left" ? "text-left px-4 md:px-6" : "text-right"}`}
      onClick={() => toggleSort(k)}>
      <span className="inline-flex items-center gap-1">
        {label}
        {sortKey === k && <ArrowUpDown className="w-3 h-3 text-[#0a84ff]" />}
      </span>
    </th>
  );

  const isMtd = !!(snapshotDate && isMtdDate(snapshotDate));
  const dateLabel = snapshotDate
    ? (() => {
        const dt = new Date(snapshotDate + "T00:00:00");
        const base = dt.toLocaleDateString("en-IN", { month: "short", year: "numeric" });
        return isMtd ? `${dt.getDate()} ${base} (MTD)` : base;
      })()
    : "";

  if (loading) return (
    <div className="flex items-center justify-center h-[60vh]">
      <div className="w-6 h-6 border-2 border-[#48484a] border-t-[#f5f5f7] rounded-full animate-spin" />
    </div>
  );

  if (funds.length === 0) return (
    <div className="animate-in">
      <Link href="/amc" className="inline-flex items-center gap-1.5 text-[13px] text-[#98989d] hover:text-[#0a84ff] transition-colors mb-6 font-medium">
        <ArrowLeft className="w-3.5 h-3.5" /> Back to Funds
      </Link>
      <div className="flex flex-col items-center justify-center h-[40vh] gap-3">
        <p className="text-[#636366]">No funds found for &ldquo;{categoryName}&rdquo;</p>
      </div>
    </div>
  );

  return (
    <div className="animate-in">
      <Link href="/amc" className="inline-flex items-center gap-1.5 text-[13px] text-[#98989d] hover:text-[#0a84ff] transition-colors mb-6 font-medium">
        <ArrowLeft className="w-3.5 h-3.5" /> Back to Funds
      </Link>

      <div className="mb-8">
        <h1 className="text-[20px] md:text-[24px] font-bold tracking-[-0.02em] text-[#f5f5f7] capitalize">{categoryName}</h1>
        <div className="flex items-center gap-4 mt-1.5 flex-wrap">
          <span className="text-[13px] text-[#98989d]">
            {funds.length} funds across {new Set(funds.map((f) => f.amc_id)).size} AMCs
          </span>
          <span className="text-[13px] text-[#98989d]">
            Avg Score <span className="text-[#f5f5f7] font-bold">{avgScore.toFixed(2)}</span>
          </span>
          <span className="text-[13px] text-[#98989d]">
            Total AUM <span className="text-[#f5f5f7] font-bold">{totalAum > 0 ? `${totalAum.toLocaleString("en-IN", { maximumFractionDigits: 0 })} Cr` : "\u2014"}</span>
          </span>
          {dateLabel && (
            <span className="text-[13px] text-[#636366]">
              as of {dateLabel}
              {isMtd && (
                <span className="ml-1.5 inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#ff9f0a]/20 text-[#ff9f0a] border border-[#ff9f0a]/30">
                  MTD
                </span>
              )}
            </span>
          )}
        </div>
      </div>

      {/* Funds Table */}
      <div className="card p-0 overflow-hidden">
        <div className="px-4 md:px-6 pt-5 pb-3">
          <p className="text-[12px] text-[#636366]">All funds in this category across all tracked AMCs. Click headers to sort.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] min-w-[850px]">
            <thead>
              <tr className="text-[11px] text-[#636366] font-medium border-b border-[#38383a]">
                <SortHeader label="Scheme" k="name" align="left" />
                <SortHeader label="AMC" k="amc" align="left" />
                <SortHeader label="Score" k="score" />
                <SortHeader label="6M Avg" k="score6m" />
                <SortHeader label="1Y Avg" k="score1y" />
                <th className="py-2.5 pr-4 md:pr-6 text-center whitespace-nowrap">Trend</th>
                <SortHeader label="AUM (Cr)" k="aum" />
                <SortHeader label="Category Share" k="mktShare" />
              </tr>
            </thead>
            <tbody>
              {sortedFunds.map((fund) => {
                const amc = amcs.find((a) => a.id === fund.amc_id);
                const key = `${fund.scheme_name}|${fund.fund_category_id}`;
                const rolling = fundRollingScores.get(key);
                const s1y = rolling?.avg1y;
                const s6m = rolling?.avg6m;
                const sNow = fund.final_score;
                const vals = [s1y, s6m, sNow].filter((v): v is number => v != null);
                const trending = vals.length >= 2 ? vals[vals.length - 1] >= vals[0] : null;
                return (
                  <tr key={fund.id} className="border-b border-[#2c2c2e] last:border-0 hover:bg-[#2c2c2e]/60 transition-colors">
                    <td className="py-3 px-4 md:px-6 max-w-[300px] truncate text-[#f5f5f7]" title={fund.scheme_name}>
                      {fund.scheme_name}
                    </td>
                    <td className="py-3 px-4 md:px-6">
                      {amc ? (
                        <Link href={`/amc/${amc.name.toLowerCase().replace(/\s+/g, "-")}`}
                          className="flex items-center gap-2 text-[#98989d] hover:text-[#0a84ff] transition-colors">
                          <div className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: amc.color_hex || "#666" }} />
                          {amc.display_name || amc.name}
                        </Link>
                      ) : (
                        <span className="text-[#636366]">{"\u2014"}</span>
                      )}
                    </td>
                    <td className="py-3 pr-4 md:pr-6 text-right font-mono font-medium text-[#f5f5f7]">{fmt(fund.final_score)}</td>
                    <td className="py-3 pr-4 md:pr-6 text-right font-mono text-[#d1d1d6]">{fmt(rolling?.avg6m)}</td>
                    <td className="py-3 pr-4 md:pr-6 text-right font-mono text-[#d1d1d6]">{fmt(rolling?.avg1y)}</td>
                    <td className="py-3 pr-4 md:pr-6">
                      {vals.length >= 2 ? (() => {
                        const min = Math.min(...vals);
                        const max = Math.max(...vals);
                        const range = max - min || 0.5;
                        const barColor = trending ? "#30d158" : "#ff453a";
                        const labels = ["1Y", "6M", "Now"].slice(3 - vals.length);
                        return (
                          <div className="flex items-end gap-[3px] justify-center h-[24px]">
                            {vals.map((v, i) => {
                              const h = Math.max(4, ((v - min) / range) * 20 + 4);
                              return (
                                <div key={i} className="flex flex-col items-center gap-0.5" title={`${labels[i]}: ${v.toFixed(2)}`}>
                                  <div style={{ height: `${h}px`, width: "8px", backgroundColor: barColor, borderRadius: "2px", opacity: 0.4 + (i / (vals.length - 1)) * 0.6 }} />
                                </div>
                              );
                            })}
                          </div>
                        );
                      })() : <span className="text-[#636366] text-[10px] block text-center">{"\u2014"}</span>}
                    </td>
                    <td className="py-3 pr-4 md:pr-6 text-right font-mono text-[#d1d1d6] text-[12px]">
                      {fund.aum_crores > 0 ? fund.aum_crores.toLocaleString("en-IN", { maximumFractionDigits: 0 }) : "\u2014"}
                    </td>
                    <td className="py-3 pr-4 md:pr-6 text-right font-mono text-[#636366]">
                      {totalAum > 0 ? ((fund.aum_crores / totalAum) * 100).toFixed(1) + "%" : "\u2014"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {sortedFunds.length > 0 && (
          <p className="text-[12px] text-[#636366] text-center py-3">
            {sortedFunds.length} fund{sortedFunds.length !== 1 ? "s" : ""} total
          </p>
        )}
      </div>
    </div>
  );
}
