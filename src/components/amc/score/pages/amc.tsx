// Ported from tusk-amc-dashboard @ 8eb55f9 (src/app/(app)/amc/page.tsx) -- AMC Score.
// Logic and figures unchanged. Changes: imports point at src/lib/score; next/link is
// the in-tab ScoreLink; chart grid/axis colours lightened for the AMC Analytics theme.
/* eslint-disable react-hooks/set-state-in-effect, react-hooks/static-components -- ported verbatim from the old site (linted with eslint-config-next 15, which predates these rules); left unchanged so the pages behave exactly as they do there. */
"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import { createSupabaseBrowser } from "@/lib/score/client";
import type { AMC, AmcScore } from "@/lib/score/types";
import Link from "../score-nav";
import { Search, ArrowUpDown, ArrowUpRight } from "lucide-react";
import { isMtdDate, isVisibleSnapshot } from "@/lib/score/constants";
import { safeQuery } from "@/lib/score/supabase-query";

type SortKey = "name" | "rank" | "score" | "aum" | "mktShare";

const CATEGORIES = [
  { value: "overall", label: "Overall" },
  { value: "equity", label: "Equity" },
  { value: "debt", label: "Debt" },
  { value: "hybrid", label: "Hybrid" },
  { value: "solution", label: "Solution" },
  { value: "other", label: "Other" },
];

export default function AmcListPage() {
  const [amcs, setAmcs] = useState<AMC[]>([]);
  const [scores, setScores] = useState<AmcScore[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState("overall");
  const [sortKey, setSortKey] = useState<SortKey>("rank");
  const [sortAsc, setSortAsc] = useState(true);
  const [latestDate, setLatestDate] = useState("");
  const supabase = useMemo(() => createSupabaseBrowser(), []);

  useEffect(() => {
    async function loadAmcs() {
      const amcData = await safeQuery<AMC>(supabase.from("amcs").select("*").eq("is_active", true).order("name"), [], "amcs");
      setAmcs(amcData);
    }
    loadAmcs();
  }, [supabase]);

  const loadScores = useCallback(async () => {
    setLoading(true);
    // Get latest visible date (frozen OR > 7 days old) to exclude recent partial MTD pulls
    const [candidateDates, frozenRes] = await Promise.all([
      safeQuery<Pick<AmcScore, "snapshot_date">>(
        supabase.from("amc_scores").select("snapshot_date").is("parent_category", null).order("snapshot_date", { ascending: false }).limit(60),
        [], "amc_scores:dates"
      ),
      safeQuery<{ snapshot_date: string }>(
        supabase.from("monthly_snapshots").select("snapshot_date").eq("is_frozen", true),
        [], "monthly_snapshots:frozen"
      ),
    ]);
    const frozenSet = new Set(frozenRes.map((r) => r.snapshot_date));
    const date = candidateDates.map((r) => r.snapshot_date).find((d) => isVisibleSnapshot(d, frozenSet));
    if (!date) { setLoading(false); return; }
    setLatestDate(date);

    // Fetch scores for selected category
    let q = supabase.from("amc_scores").select("*").eq("snapshot_date", date);
    if (category === "overall") {
      q = q.is("parent_category", null);
    } else {
      q = q.eq("parent_category", category);
    }
    const scoreData = await safeQuery<AmcScore>(q, [], "amc_scores");
    // Exclude the untracked-industry sentinel row from the market-share denominator.
    setScores(scoreData.filter((s) => s.amc_id !== "00000000-0000-0000-0000-000000000000"));
    setLoading(false);
  }, [category, supabase]);

  useEffect(() => { loadScores(); }, [loadScores]);

  const totalAum = useMemo(() => scores.reduce((s, sc) => s + (sc.total_aum || 0), 0), [scores]);

  const rows = useMemo(() => {
    const filtered = amcs.filter((a) => (a.display_name || a.name).toLowerCase().includes(search.toLowerCase()));
    const mapped = filtered.map((amc) => {
      const score = scores.find((s) => s.amc_id === amc.id);
      const mktShare = totalAum > 0 && score?.total_aum ? (score.total_aum / totalAum) * 100 : 0;
      return { amc, score, mktShare };
    }).filter((r) => r.score != null);

    const sorted = [...mapped].sort((a, b) => {
      let va: number | string | null, vb: number | string | null;
      switch (sortKey) {
        case "name": va = (a.amc.display_name || a.amc.name); vb = (b.amc.display_name || b.amc.name); break;
        case "rank": va = a.score?.rank_amc_weighted ?? 999; vb = b.score?.rank_amc_weighted ?? 999; break;
        case "score": va = a.score?.amc_weighted_score ?? 0; vb = b.score?.amc_weighted_score ?? 0; break;
        case "aum": va = a.score?.total_aum ?? 0; vb = b.score?.total_aum ?? 0; break;
        case "mktShare": va = a.mktShare; vb = b.mktShare; break;
        default: va = a.score?.rank_amc_weighted ?? 999; vb = b.score?.rank_amc_weighted ?? 999;
      }
      if (typeof va === "string") return sortAsc ? va.localeCompare(vb as string) : (vb as string).localeCompare(va);
      return sortAsc ? (va as number) - (vb as number) : (vb as number) - (va as number);
    });
    return sorted;
  }, [amcs, scores, search, sortKey, sortAsc, totalAum]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc(!sortAsc);
    else { setSortKey(key); setSortAsc(key === "name" || key === "rank"); }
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

  const isMtd = !!(latestDate && isMtdDate(latestDate));
  const dateLabel = latestDate
    ? (() => {
        const dt = new Date(latestDate + "T00:00:00");
        const base = dt.toLocaleDateString("en-IN", { month: "short", year: "numeric" });
        return isMtd ? `${dt.getDate()} ${base} (MTD)` : base;
      })()
    : "";

  if (loading && amcs.length === 0) {
    return (<div className="flex items-center justify-center h-[60vh]">
      <div className="w-6 h-6 border-2 border-[#48484a] border-t-[#f5f5f7] rounded-full animate-spin" />
    </div>);
  }

  return (
    <div className="animate-in">
      <div className="mb-6 md:mb-8">
        <h1 className="text-[24px] md:text-[28px] font-bold tracking-[-0.03em] text-[#f5f5f7]">Funds</h1>
        <p className="text-[13px] text-[#98989d] mt-1">
          Select an AMC to explore fund-level performance
          {dateLabel && <span className="text-[#636366]"> · as of {dateLabel}</span>}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3 mb-6">
        <div className="flex bg-[#1c1c1e] rounded-full p-1 border border-[#38383a] overflow-x-auto">
          {CATEGORIES.map((cat) => (
            <button key={cat.value} onClick={() => setCategory(cat.value)}
              className={`px-3 md:px-4 py-[7px] rounded-full text-[11px] md:text-[12px] font-semibold transition-all whitespace-nowrap ${
                category === cat.value ? "bg-[#f5f5f7] text-[#1c1c1e]" : "text-[#98989d] hover:text-[#f5f5f7]"
              }`}>{cat.label}</button>
          ))}
        </div>
        <div className="relative max-w-[220px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#636366]" />
          <input type="text" placeholder="Search..." value={search} onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 bg-[#1c1c1e] border border-[#38383a] rounded-full text-[12px] text-[#f5f5f7] focus:outline-none focus:border-[#0a84ff] transition-all placeholder:text-[#636366]" />
        </div>
      </div>

      {/* Table View */}
      <div className="card p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] min-w-[640px]">
            <thead>
              <tr className="text-[11px] text-[#636366] font-medium border-b border-[#38383a]">
                <SortHeader label="#" k="rank" align="left" />
                <SortHeader label="AMC" k="name" align="left" />
                <SortHeader label="Score" k="score" />
                <SortHeader label="AUM (Cr)" k="aum" />
                <SortHeader label={category === "overall" ? "Mkt Share" : "Cat Share"} k="mktShare" />
                <th className="py-2.5 pr-5 w-10"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const { amc, score, mktShare } = row;
                const slug = amc.name.toLowerCase().replace(/\s+/g, "-");
                return (
                  <tr key={amc.id} className="border-b border-[#2c2c2e] last:border-0 hover:bg-[#2c2c2e]/60 transition-colors group">
                    <td className="py-3.5 px-5 text-[#636366] text-[12px] font-mono">{score?.rank_amc_weighted ?? "—"}</td>
                    <td className="py-3.5 px-5">
                      <Link href={`/amc/${slug}`} className="flex items-center gap-2.5">
                        <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: amc.color_hex || "#666" }} />
                        <span className="font-medium text-[#f5f5f7] group-hover:text-[#0a84ff] transition-colors">
                          {amc.display_name || amc.name}
                        </span>
                      </Link>
                    </td>
                    <td className="py-3.5 pr-4 text-right font-mono font-bold text-[#f5f5f7]">
                      {score?.amc_weighted_score != null ? score.amc_weighted_score.toFixed(2) : "—"}
                    </td>
                    <td className="py-3.5 pr-4 text-right font-mono text-[#d1d1d6]">
                      {score?.total_aum != null && score.total_aum > 0
                        ? score.total_aum.toLocaleString("en-IN", { maximumFractionDigits: 0 })
                        : "—"}
                    </td>
                    <td className="py-3.5 pr-4 text-right font-mono text-[#98989d]">
                      {mktShare > 0 ? `${mktShare.toFixed(1)}%` : "—"}
                    </td>
                    <td className="py-3.5 pr-5 text-right">
                      <Link href={`/amc/${slug}`}>
                        <ArrowUpRight className="w-4 h-4 text-[#48484a] group-hover:text-[#0a84ff] transition-colors inline-block" />
                      </Link>
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr><td colSpan={6} className="py-8 text-center text-[13px] text-[#636366]">No AMCs found</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
