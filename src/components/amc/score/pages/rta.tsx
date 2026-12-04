// Ported from tusk-amc-dashboard @ 8eb55f9 (src/app/(app)/rta/page.tsx) -- AMC Score.
// Logic and figures unchanged. Changes: imports point at src/lib/score; next/link is
// the in-tab ScoreLink; chart grid/axis colours lightened for the AMC Analytics theme.
/* eslint-disable react-hooks/set-state-in-effect -- ported verbatim from the old site (linted with eslint-config-next 15, which predates these rules); left unchanged so the pages behave exactly as they do there. */
"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import { createSupabaseBrowser } from "@/lib/score/client";
interface AumRecord { snapshot_date: string; total_aum: number; amc_id: string; parent_category: string | null; }
type AumMode = "total" | "active";
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
  CartesianGrid, Legend, ComposedChart, Area,
} from "recharts";
import { ChevronDown, ChevronUp, Save, Clock } from "lucide-react";
import {
  DEFAULT_ASSUMPTIONS, type RTAAssumptions, type QuarterlyOutput,
  computeMFRevenue,
} from "@/lib/score/rta-assumptions";
import { KFIN_HISTORICAL, deriveCamsQuarter } from "@/lib/score/rta-historical";
import { getCurrentFYAndQ, isVisibleSnapshot } from "@/lib/score/constants";
import { tooltipStyle, fmt } from "@/lib/score/shared-ui";
import { safeQuery, safeQuerySingle, safeQueryAll } from "@/lib/score/supabase-query";

// ─── Helpers ────────────────────────────────────────────────────────
function pctChange(curr: number, prev: number): number | null {
  if (!prev || prev === 0) return null;
  return ((curr - prev) / prev) * 100;
}

// Map FY quarter to its month date-keys
// Month keys (YYYY-MM) for a fiscal quarter — matched against the month-keyed AUM maps.
function quarterMonthKeys(fy: number, q: number): string[] {
  const cy = fy - 1;
  if (q === 1) return [`${cy}-04`, `${cy}-05`, `${cy}-06`];
  if (q === 2) return [`${cy}-07`, `${cy}-08`, `${cy}-09`];
  if (q === 3) return [`${cy}-10`, `${cy}-11`, `${cy}-12`];
  return [`${fy}-01`, `${fy}-02`, `${fy}-03`];
}

// ─── Assumption Input Component ─────────────────────────────────────
function AInput({ label, value, onChange, unit, step = 0.1, min = 0, max }: {
  label: string; value: number; onChange: (v: number) => void;
  unit: string; step?: number; min?: number; max?: number;
}) {
  return (
    <div className="flex items-center justify-between gap-2 py-1.5">
      <label className="text-[12px] text-[#98989d] shrink-0">{label}</label>
      <div className="flex items-center gap-1">
        <input
          type="number" value={value} step={step} min={min} max={max}
          onChange={(e) => onChange(parseFloat(e.target.value) || 0)}
          className="w-[80px] bg-[#2c2c2e] border border-[#48484a] rounded-lg px-2 py-1 text-[13px] text-right text-[#f5f5f7] font-mono focus:border-[#0a84ff] focus:outline-none"
        />
        <span className="text-[10px] text-[#636366] w-[28px]">{unit}</span>
      </div>
    </div>
  );
}

// ─── KPI Tile ───────────────────────────────────────────────────────
function KPITile({ title, value, subtitle, accent = false }: {
  title: string; value: string; subtitle?: string; accent?: boolean;
}) {
  return (
    <div className={`card p-4 ${accent ? "border-l-4 border-l-[#0a84ff]" : ""}`}>
      <p className="text-[10px] font-semibold text-[#636366] uppercase tracking-wide mb-1.5">{title}</p>
      <p className="text-[20px] font-bold tracking-[-0.02em] text-[#f5f5f7]">{value}</p>
      {subtitle && <p className="text-[11px] text-[#98989d] mt-0.5">{subtitle}</p>}
    </div>
  );
}

type CompanyTab = "kfin" | "cams" | "both";

// ═════════════════════════════════════════════════════════════════════
export default function RTAPredictorPage() {
  const [scores, setScores] = useState<AumRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [assumptions, setAssumptions] = useState<RTAAssumptions>({ ...DEFAULT_ASSUMPTIONS });
  const [savedAssumptions, setSavedAssumptions] = useState<RTAAssumptions | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [savedBy, setSavedBy] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [hasUnsaved, setHasUnsaved] = useState(false);
  const [showAssumptions, setShowAssumptions] = useState(false);
  const [companyTab, setCompanyTab] = useState<CompanyTab>("both");
  const [aumMode, setAumMode] = useState<AumMode>("total");
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const supabase = useMemo(() => createSupabaseBrowser(), []);

  // ─── Load AUM + saved assumptions ─────────────────────────────────
  useEffect(() => {
    async function load() {
      // Fetch BOTH the per-AMC rollup (parent_category IS NULL) and the
      // 'other' bucket (Index Funds + FOFs = passive). Active = Total − Other.
      const [scoreData, frozenRows] = await Promise.all([
        safeQueryAll<AumRecord>(
          (from, to) => supabase.from("amc_scores").select("snapshot_date, total_aum, amc_id, parent_category").or("parent_category.is.null,parent_category.eq.other").order("snapshot_date").range(from, to),
          "amc_scores"
        ),
        safeQuery<{ snapshot_date: string }>(
          supabase.from("monthly_snapshots").select("snapshot_date").eq("is_frozen", true),
          [], "monthly_snapshots:frozen"
        ),
      ]);
      const frozenSet = new Set(frozenRows.map((r) => r.snapshot_date));
      setScores(scoreData.filter((r) => isVisibleSnapshot(r.snapshot_date, frozenSet)));

      interface RtaAssumptionsRow { assumptions: RTAAssumptions; saved_by: string; saved_at: string; }
      const saved = await safeQuerySingle<RtaAssumptionsRow>(
        supabase.from("rta_assumptions").select("assumptions, saved_by, saved_at").eq("id", 1).single(),
        null, "rta_assumptions"
      );
      if (saved?.assumptions) {
        const merged = { ...DEFAULT_ASSUMPTIONS, ...saved.assumptions };
        setAssumptions(merged);
        setSavedAssumptions(merged);
        setSavedAt(saved.saved_at);
        setSavedBy(saved.saved_by);
      }

      const { data: { session } } = await supabase.auth.getSession();
      setUserEmail(session?.user?.email ?? null);

      setLoading(false);
    }
    load();
  }, [supabase]);

  useEffect(() => {
    if (savedAssumptions) {
      setHasUnsaved(JSON.stringify(assumptions) !== JSON.stringify(savedAssumptions));
    }
  }, [assumptions, savedAssumptions]);

  const saveAssumptions = useCallback(async () => {
    setSaving(true);
    const now = new Date().toISOString();
    const savedByValue = userEmail ?? "unknown";
    const { error } = await supabase
      .from("rta_assumptions")
      .upsert({ id: 1, assumptions: assumptions as unknown as Record<string, unknown>, saved_by: savedByValue, saved_at: now });
    if (!error) {
      setSavedAssumptions({ ...assumptions });
      setSavedAt(now);
      setSavedBy(savedByValue);
      setHasUnsaved(false);
    }
    setSaving(false);
  }, [assumptions, supabase, userEmail]);

  // ─── Build monthly industry AUM from dashboard data (real-time) ───
  // Dashboard tracks ~21 AMCs; we need full industry AUM (40+ AMCs).
  // Compute a scaling factor from the last historical quarter where we have both
  // the full AMFI industry number and the dashboard sum.
  // Also split into Active (parent_category IS NULL minus 'other') vs Passive ('other').
  const { monthlyAUM, monthlyActiveAUM, monthlyPassiveAUM, aumScaleFactor, latestActiveRatio } = useMemo(() => {
    const SENTINEL = "00000000-0000-0000-0000-000000000000";
    // Key by calendar MONTH (YYYY-MM). With fortnightly cadence a month has ~2 cuts,
    // so use the LATEST cut of each month. Exclude the untracked-industry sentinel so
    // the calibration compares against tracked-dashboard AUM.
    const latestDateForMonth: Record<string, string> = {};
    scores.forEach((s) => {
      const ym = s.snapshot_date.slice(0, 7);
      if (!latestDateForMonth[ym] || s.snapshot_date > latestDateForMonth[ym]) latestDateForMonth[ym] = s.snapshot_date;
    });
    const totals: Record<string, number> = {};   // parent_category IS NULL rollup
    const passives: Record<string, number> = {}; // parent_category = 'other'
    scores.forEach((s) => {
      if (s.amc_id === SENTINEL) return;
      const ym = s.snapshot_date.slice(0, 7);
      if (s.snapshot_date !== latestDateForMonth[ym]) return;
      const aum = s.total_aum || 0;
      if (s.parent_category === null) totals[ym] = (totals[ym] || 0) + aum;
      else if (s.parent_category === "other") passives[ym] = (passives[ym] || 0) + aum;
    });
    const actives: Record<string, number> = {};
    Object.keys(totals).forEach((ym) => { actives[ym] = totals[ym] - (passives[ym] || 0); });

    // Last historical quarter is Q1 FY26 (Apr-Jun 2025), industry AUM = 74.4L Cr.
    // Compare with the dashboard sum for that quarter's last month to derive the scale.
    const lastHistorical = KFIN_HISTORICAL[KFIN_HISTORICAL.length - 1];
    const lastHistAumCr = lastHistorical.industry_aum_lakh_cr * 100000;
    const calibrationMonth = lastHistorical.q === 1
      ? `${lastHistorical.fy - 1}-06`
      : lastHistorical.q === 2
      ? `${lastHistorical.fy - 1}-09`
      : lastHistorical.q === 3
      ? `${lastHistorical.fy - 1}-12`
      : `${lastHistorical.fy}-03`;
    const dashboardAumForMonth = totals[calibrationMonth];
    // Scale = full industry / tracked AMCs (e.g. 74.4L / 65.9L ≈ 1.13)
    const factor = dashboardAumForMonth && dashboardAumForMonth > 0
      ? lastHistAumCr / dashboardAumForMonth
      : 1.0;

    // Active ratio from the most recent month with data.
    const sortedMonths = Object.keys(totals).sort();
    const latestMonth = sortedMonths[sortedMonths.length - 1];
    const latestTotal = latestMonth ? totals[latestMonth] : 0;
    const latestActive = latestMonth ? actives[latestMonth] : 0;
    const ratio = latestTotal > 0 ? latestActive / latestTotal : 1;

    return {
      monthlyAUM: totals,          // keyed by YYYY-MM
      monthlyActiveAUM: actives,
      monthlyPassiveAUM: passives,
      aumScaleFactor: factor,
      latestActiveRatio: ratio,
    };
  }, [scores]);

  // Selected AUM series (total or active) drives all forward-looking revenue calcs.
  const selectedMonthlyAUM = aumMode === "active" ? monthlyActiveAUM : monthlyAUM;

  const setA = useCallback(<K extends keyof RTAAssumptions>(key: K, val: RTAAssumptions[K]) => {
    setAssumptions((prev) => ({ ...prev, [key]: val }));
  }, []);

  // ─── Build full timeline: historical actuals + real-time current Q + forecasts ─
  const fullTimeline = useMemo<QuarterlyOutput[]>(() => {
    const a = assumptions;
    const results: QuarterlyOutput[] = [];

    // ── 1. Historical quarters from Excel data (Q1 FY24 → Q1 FY26) ──
    // Historical revenue/PAT are REPORTED (not derived), so they stay fixed regardless
    // of aumMode. We only adjust the displayed Industry/KFin/CAMS AUM columns to show
    // the active-only equivalent (= total × latestActiveRatio) when toggle is on, so
    // the implied take rate (rev / AUM) stays apples-to-apples with forward quarters.
    const aumDisplayFactor = aumMode === "active" ? latestActiveRatio : 1;
    for (const h of KFIN_HISTORICAL) {
      const indAumCrTotal = h.industry_aum_lakh_cr * 100000; // Lakh Cr → Cr
      const indAumCr = indAumCrTotal * aumDisplayFactor;
      const cams = deriveCamsQuarter(h);
      results.push({
        label: h.label, status: "actual", industryAumCr: indAumCr,
        kfin_aum_cr: indAumCr * (a.kfin_mf_share / 100),
        kfin_rev_mf: h.kfin_rev_mf, kfin_rev_issuer: h.kfin_rev_issuer,
        kfin_rev_other: h.kfin_rev_other, kfin_rev_total: h.kfin_rev_total,
        kfin_pat: h.kfin_pat,
        cams_aum_cr: indAumCr * (a.cams_mf_share / 100),
        cams_rev_mf: cams.cams_rev_mf, cams_rev_issuer: cams.cams_rev_issuer,
        cams_rev_other: cams.cams_rev_other, cams_rev_total: cams.cams_rev_total,
        cams_pat: cams.cams_pat,
      });
    }

    // ── 2. Real-time quarters: from first quarter after last historical up to current ──
    const lastHist = KFIN_HISTORICAL[KFIN_HISTORICAL.length - 1];
    const { fy: todayFY, q: todayQ } = getCurrentFYAndQ();

    function buildRealtimeQuarters(lastHistFY: number, lastHistQ: number, currentFY: number, currentQ: number) {
      const quarters: { label: string; fy: number; q: number }[] = [];
      let fy = lastHistFY;
      let q = lastHistQ;
      q++; if (q > 4) { q = 1; fy++; }
      while (fy < currentFY || (fy === currentFY && q <= currentQ)) {
        const fyLabel = (fy % 100).toString().padStart(2, "0");
        quarters.push({ label: `Q${q} FY${fyLabel}`, fy, q });
        q++; if (q > 4) { q = 1; fy++; }
      }
      return quarters;
    }

    const realtimeQuarters = buildRealtimeQuarters(lastHist.fy, lastHist.q, todayFY, todayQ);

    // Track last known values for QoQ growth on forecast segments
    let lastKfinIssuerRev = KFIN_HISTORICAL[KFIN_HISTORICAL.length - 1].kfin_rev_issuer;
    let lastKfinOtherRev = KFIN_HISTORICAL[KFIN_HISTORICAL.length - 1].kfin_rev_other;
    let lastCamsIssuerRev = deriveCamsQuarter(KFIN_HISTORICAL[KFIN_HISTORICAL.length - 1]).cams_rev_issuer;
    let lastCamsOtherRev = deriveCamsQuarter(KFIN_HISTORICAL[KFIN_HISTORICAL.length - 1]).cams_rev_other;
    // Seed with active-equivalent if mode = active, so forecast continuity holds even
    // when no real-time quarters are present.
    let lastIndustryAumCr = KFIN_HISTORICAL[KFIN_HISTORICAL.length - 1].industry_aum_lakh_cr * 100000 * aumDisplayFactor;

    for (const rq of realtimeQuarters) {
      const monthKeys = quarterMonthKeys(rq.fy, rq.q);
      // Scale up dashboard AUM to full industry using calibration factor.
      // The calibration factor was derived against TOTAL AUM, so it's still the right
      // multiplier for active AUM as long as the active/passive mix among
      // non-tracked AMCs is similar to tracked AMCs (reasonable assumption).
      const actualMonthAUMs = monthKeys
        .map((m) => selectedMonthlyAUM[m] != null ? selectedMonthlyAUM[m] * aumScaleFactor : undefined)
        .filter((v): v is number => v != null && v > 0);

      const actualMonthCount = actualMonthAUMs.length;

      if (actualMonthCount === 0) break; // No data for this quarter yet → skip to forecast

      // Determine if this is the current quarter (estimate) or a fully complete quarter
      const isCurrentQ = rq.fy === todayFY && rq.q === todayQ;
      const isComplete = actualMonthCount === 3;

      // Quarter-end AUM: use last available month, or forecast missing months
      let quarterEndAumCr: number;
      if (isComplete) {
        quarterEndAumCr = actualMonthAUMs[actualMonthAUMs.length - 1];
      } else {
        // Extrapolate missing months using monthly growth rate from available data
        const lastKnownAum = actualMonthAUMs[actualMonthAUMs.length - 1];
        const monthlyGrowth = a.aum_growth_qoq_pct / 100 / 3; // quarterly → monthly
        let projected = lastKnownAum;
        for (let m = actualMonthCount; m < 3; m++) {
          projected = projected * (1 + monthlyGrowth);
        }
        quarterEndAumCr = projected;
      }

      // MF Revenue: use actual AUM months + projected months
      const avgAumCr = isComplete
        ? actualMonthAUMs.reduce((s, v) => s + v, 0) / 3
        : (actualMonthAUMs.reduce((s, v) => s + v, 0) + quarterEndAumCr * (3 - actualMonthCount)) / 3;

      const kfinMfRev = computeMFRevenue(avgAumCr * (a.kfin_mf_share / 100), a.kfin_mf_take_rate_bps);
      const camsMfRev = computeMFRevenue(avgAumCr * (a.cams_mf_share / 100), a.cams_mf_take_rate_bps);

      // Issuer & Other: apply QoQ growth from last quarter
      const kfinIssuerRev = lastKfinIssuerRev * (1 + a.kfin_issuer_folios_growth_qoq_pct / 100);
      const kfinOtherRev = lastKfinOtherRev * (1 + a.kfin_other_rev_growth_qoq_pct / 100);
      const camsIssuerRev = lastCamsIssuerRev * (1 + a.cams_issuer_folios_growth_qoq_pct / 100);
      const camsOtherRev = lastCamsOtherRev * (1 + a.cams_other_rev_growth_qoq_pct / 100);

      const kfinTotal = kfinMfRev + kfinIssuerRev + kfinOtherRev;
      const camsTotal = camsMfRev + camsIssuerRev + camsOtherRev;

      results.push({
        label: rq.label,
        status: isCurrentQ && !isComplete ? "estimate" : "actual",
        industryAumCr: quarterEndAumCr,
        actualMonths: actualMonthCount,
        kfin_aum_cr: quarterEndAumCr * (a.kfin_mf_share / 100),
        kfin_rev_mf: kfinMfRev, kfin_rev_issuer: kfinIssuerRev, kfin_rev_other: kfinOtherRev,
        kfin_rev_total: kfinTotal, kfin_pat: kfinTotal * (a.kfin_pat_margin / 100),
        cams_aum_cr: quarterEndAumCr * (a.cams_mf_share / 100),
        cams_rev_mf: camsMfRev, cams_rev_issuer: camsIssuerRev, cams_rev_other: camsOtherRev,
        cams_rev_total: camsTotal, cams_pat: camsTotal * (a.cams_pat_margin / 100),
      });

      lastKfinIssuerRev = kfinIssuerRev;
      lastKfinOtherRev = kfinOtherRev;
      lastCamsIssuerRev = camsIssuerRev;
      lastCamsOtherRev = camsOtherRev;
      lastIndustryAumCr = quarterEndAumCr;
    }

    // ── 3. Forecast quarters ──
    let prevAUM = lastIndustryAumCr;
    const lastResult = results[results.length - 1];
    let lastFY = 0, lastQNum = 0;
    if (lastResult) {
      // Parse from label: "Q2 FY26" → fy=2026, q=2
      const match = lastResult.label.match(/Q(\d) FY(\d{2})/);
      if (match) {
        lastQNum = parseInt(match[1]);
        lastFY = 2000 + parseInt(match[2]);
      }
    }

    let lastKfinIssuerForForecast = lastKfinIssuerRev;
    let lastKfinOtherForForecast = lastKfinOtherRev;
    let lastCamsIssuerForForecast = lastCamsIssuerRev;
    let lastCamsOtherForForecast = lastCamsOtherRev;

    for (let i = 0; i < a.forecast_quarters; i++) {
      lastQNum++;
      if (lastQNum > 4) { lastQNum = 1; lastFY++; }
      const fyLabel = (lastFY % 100).toString().padStart(2, "0");
      const label = `Q${lastQNum} FY${fyLabel}`;
      const indAUM = prevAUM * (1 + a.aum_growth_qoq_pct / 100);
      prevAUM = indAUM;

      const kfinMfRev = computeMFRevenue(indAUM * (a.kfin_mf_share / 100), a.kfin_mf_take_rate_bps);
      const kfinIssuerRev = lastKfinIssuerForForecast * (1 + a.kfin_issuer_folios_growth_qoq_pct / 100);
      const kfinOtherRev = lastKfinOtherForForecast * (1 + a.kfin_other_rev_growth_qoq_pct / 100);
      const kfinTotal = kfinMfRev + kfinIssuerRev + kfinOtherRev;

      const camsMfRev = computeMFRevenue(indAUM * (a.cams_mf_share / 100), a.cams_mf_take_rate_bps);
      const camsIssuerRev = lastCamsIssuerForForecast * (1 + a.cams_issuer_folios_growth_qoq_pct / 100);
      const camsOtherRev = lastCamsOtherForForecast * (1 + a.cams_other_rev_growth_qoq_pct / 100);
      const camsTotal = camsMfRev + camsIssuerRev + camsOtherRev;

      results.push({
        label, status: "forecast", industryAumCr: indAUM,
        kfin_aum_cr: indAUM * (a.kfin_mf_share / 100),
        kfin_rev_mf: kfinMfRev, kfin_rev_issuer: kfinIssuerRev, kfin_rev_other: kfinOtherRev,
        kfin_rev_total: kfinTotal, kfin_pat: kfinTotal * (a.kfin_pat_margin / 100),
        cams_aum_cr: indAUM * (a.cams_mf_share / 100),
        cams_rev_mf: camsMfRev, cams_rev_issuer: camsIssuerRev, cams_rev_other: camsOtherRev,
        cams_rev_total: camsTotal, cams_pat: camsTotal * (a.cams_pat_margin / 100),
      });

      lastKfinIssuerForForecast = kfinIssuerRev;
      lastKfinOtherForForecast = kfinOtherRev;
      lastCamsIssuerForForecast = camsIssuerRev;
      lastCamsOtherForForecast = camsOtherRev;
    }

    return results;
  }, [selectedMonthlyAUM, assumptions, aumMode, latestActiveRatio, aumScaleFactor]);

  // Show last 5 actual/estimate + forecast
  const displayTimeline = useMemo(() => {
    const actualCount = fullTimeline.filter((q) => q.status !== "forecast").length;
    const startIdx = Math.max(0, actualCount - 5);
    return fullTimeline.slice(startIdx);
  }, [fullTimeline]);

  const latestActual = useMemo(() => {
    const actuals = displayTimeline.filter((q) => q.status !== "forecast");
    return actuals[actuals.length - 1] || null;
  }, [displayTimeline]);

  const nextForecast = useMemo(() => {
    return displayTimeline.find((q) => q.status === "forecast") || null;
  }, [displayTimeline]);

  // ─── Chart data ───────────────────────────────────────────────────
  const revenueChartData = useMemo(() => {
    return displayTimeline.map((q) => ({
      label: q.label,
      "KFin Revenue": parseFloat(q.kfin_rev_total.toFixed(1)),
      "CAMS Revenue": parseFloat(q.cams_rev_total.toFixed(1)),
      "KFin PAT": parseFloat(q.kfin_pat.toFixed(1)),
      "CAMS PAT": parseFloat(q.cams_pat.toFixed(1)),
    }));
  }, [displayTimeline]);

  const segmentChartData = useMemo(() => {
    const company = companyTab === "cams" ? "cams" : "kfin";
    return displayTimeline.map((q) => ({
      label: q.label,
      "MF Solutions": parseFloat(((q as unknown) as Record<string, number>)[`${company}_rev_mf`].toFixed(1)),
      "Issuer Solutions": parseFloat(((q as unknown) as Record<string, number>)[`${company}_rev_issuer`].toFixed(1)),
      "Other": parseFloat(((q as unknown) as Record<string, number>)[`${company}_rev_other`].toFixed(1)),
    }));
  }, [displayTimeline, companyTab]);

  const aumVsRevData = useMemo(() => {
    return displayTimeline.map((q) => ({
      label: q.label,
      "Industry AUM (L Cr)": parseFloat((q.industryAumCr / 100000).toFixed(1)),
      "KFin MF Rev": parseFloat(q.kfin_rev_mf.toFixed(1)),
      "CAMS MF Rev": parseFloat(q.cams_rev_mf.toFixed(1)),
    }));
  }, [displayTimeline]);

  // ─── Render ───────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="w-6 h-6 border-2 border-[#48484a] border-t-[#f5f5f7] rounded-full animate-spin" />
      </div>
    );
  }

  const a = assumptions;
  const kRevPerLakh = a.kfin_mf_take_rate_bps / 10000 * 100000;
  const cRevPerLakh = a.cams_mf_take_rate_bps / 10000 * 100000;

  // Count statuses for subtitle
  const actualCount = displayTimeline.filter((q) => q.status === "actual").length;
  const estimateCount = displayTimeline.filter((q) => q.status === "estimate").length;
  const forecastCount = displayTimeline.filter((q) => q.status === "forecast").length;

  return (
    <div className="animate-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-5 gap-3">
        <div>
          <h1 className="text-[24px] md:text-[28px] font-bold tracking-[-0.03em] text-[#f5f5f7]">RTA Predictor</h1>
          <p className="text-[13px] text-[#98989d] mt-1">
            Driver-based quarterly model · KFin Tech & CAMS · {actualCount} actual{estimateCount > 0 ? ` + ${estimateCount} estimate` : ""} + {forecastCount} forecast quarters
          </p>
          <p className="text-[11px] text-[#636366] mt-0.5">
            Real-time: MF revenue uses YTD AUM from AMFI · Issuer & Other use QoQ growth assumptions
          </p>
        </div>
        <div className="flex items-center gap-2 self-start">
          <button onClick={() => setShowAssumptions(!showAssumptions)}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-full text-[13px] font-medium transition-all border ${
              showAssumptions ? "bg-[#0a84ff] text-white border-[#0a84ff]" : "border-[#48484a] text-[#f5f5f7] hover:bg-[#2c2c2e]"
            }`}>
            {showAssumptions ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            Assumptions
            {hasUnsaved && <span className="w-1.5 h-1.5 rounded-full bg-[#ff9f0a] ml-1" />}
          </button>
          {showAssumptions && (
            <button onClick={saveAssumptions} disabled={saving || !hasUnsaved}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-full text-[13px] font-medium transition-all border ${
                hasUnsaved
                  ? "bg-[#30d158] text-white border-[#30d158] hover:bg-[#28b84d]"
                  : "border-[#38383a] text-[#636366] cursor-not-allowed"
              }`}>
              <Save className="w-3.5 h-3.5" />
              {saving ? "Saving..." : hasUnsaved ? "Save" : "Saved"}
            </button>
          )}
        </div>
      </div>

      {/* Saved timestamp */}
      {savedAt && (
        <div className="flex items-center gap-1.5 mb-4 text-[11px] text-[#636366]">
          <Clock className="w-3 h-3" />
          Assumptions frozen {new Date(savedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })} at {new Date(savedAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
          {savedBy && <span>by {savedBy}</span>}
          {hasUnsaved && <span className="text-[#ff9f0a] font-medium ml-1">· Unsaved changes</span>}
        </div>
      )}

      {/* Company + AUM Mode Selectors */}
      <div className="flex flex-wrap items-center gap-3 mb-5">
        <div className="flex bg-[#1c1c1e] rounded-full p-1 border border-[#38383a] w-fit">
          {([
            { value: "both" as CompanyTab, label: "Both" },
            { value: "kfin" as CompanyTab, label: "KFin Tech" },
            { value: "cams" as CompanyTab, label: "CAMS" },
          ]).map((t) => (
            <button key={t.value} onClick={() => setCompanyTab(t.value)}
              className={`px-4 py-[7px] rounded-full text-[12px] font-semibold transition-all whitespace-nowrap ${
                companyTab === t.value ? "bg-[#f5f5f7] text-[#1c1c1e]" : "text-[#98989d] hover:text-[#f5f5f7]"
              }`}>{t.label}</button>
          ))}
        </div>
        <div className="flex bg-[#1c1c1e] rounded-full p-1 border border-[#38383a] w-fit">
          {([
            { value: "total" as AumMode, label: "Total AUM" },
            { value: "active" as AumMode, label: "Active only" },
          ]).map((t) => (
            <button key={t.value} onClick={() => setAumMode(t.value)}
              title={t.value === "active" ? "Excludes Index Funds + FOFs (passive)" : "Full industry AUM incl. passives"}
              className={`px-4 py-[7px] rounded-full text-[12px] font-semibold transition-all whitespace-nowrap ${
                aumMode === t.value ? "bg-[#f5f5f7] text-[#1c1c1e]" : "text-[#98989d] hover:text-[#f5f5f7]"
              }`}>{t.label}</button>
          ))}
        </div>
        {aumMode === "active" && (
          <span className="text-[11px] text-[#ff9f0a] font-medium">
            Active = Total × {(latestActiveRatio * 100).toFixed(1)}% (excl. Index Funds + FOFs)
          </span>
        )}
      </div>

      {/* ═══ Assumptions Panel ═══ */}
      {showAssumptions && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
          {/* KFin Assumptions */}
          <div className="card p-4">
            <h3 className="text-[13px] font-semibold text-[#0a84ff] mb-3">KFin Tech</h3>
            <div className="space-y-0.5">
              <p className="text-[10px] font-semibold text-[#636366] uppercase tracking-wide mt-2 mb-1">MF Investor Solutions</p>
              <AInput label="MF Market Share" value={a.kfin_mf_share} onChange={(v) => setA("kfin_mf_share", v)} unit="%" step={0.5} />
              <AInput label="MF Take Rate" value={a.kfin_mf_take_rate_bps} onChange={(v) => setA("kfin_mf_take_rate_bps", v)} unit="bps" step={0.1} />
              <p className="text-[10px] font-semibold text-[#636366] uppercase tracking-wide mt-3 mb-1">Issuer Solutions</p>
              <AInput label="# Folios (Cr)" value={a.kfin_folios_cr} onChange={(v) => setA("kfin_folios_cr", v)} unit="Cr" step={0.1} />
              <AInput label="Yield/Folio" value={a.kfin_yield_per_folio} onChange={(v) => setA("kfin_yield_per_folio", v)} unit="₹" step={0.5} />
              <AInput label="Issuer QoQ Growth" value={a.kfin_issuer_folios_growth_qoq_pct} onChange={(v) => setA("kfin_issuer_folios_growth_qoq_pct", v)} unit="%" step={0.5} />
              <p className="text-[10px] font-semibold text-[#636366] uppercase tracking-wide mt-3 mb-1">Other Revenue</p>
              <AInput label="Intl + GBS (Q)" value={a.kfin_other_rev_cr} onChange={(v) => setA("kfin_other_rev_cr", v)} unit="Cr" step={1} />
              <AInput label="Other QoQ Growth" value={a.kfin_other_rev_growth_qoq_pct} onChange={(v) => setA("kfin_other_rev_growth_qoq_pct", v)} unit="%" step={0.5} />
              <p className="text-[10px] font-semibold text-[#636366] uppercase tracking-wide mt-3 mb-1">Profitability</p>
              <AInput label="PAT Margin" value={a.kfin_pat_margin} onChange={(v) => setA("kfin_pat_margin", v)} unit="%" step={0.5} />
            </div>
          </div>

          {/* CAMS Assumptions */}
          <div className="card p-4">
            <h3 className="text-[13px] font-semibold text-[#30d158] mb-3">CAMS</h3>
            <div className="space-y-0.5">
              <p className="text-[10px] font-semibold text-[#636366] uppercase tracking-wide mt-2 mb-1">MF Investor Solutions</p>
              <AInput label="MF Market Share" value={a.cams_mf_share} onChange={(v) => setA("cams_mf_share", v)} unit="%" step={0.5} />
              <AInput label="MF Take Rate" value={a.cams_mf_take_rate_bps} onChange={(v) => setA("cams_mf_take_rate_bps", v)} unit="bps" step={0.1} />
              <p className="text-[10px] font-semibold text-[#636366] uppercase tracking-wide mt-3 mb-1">Issuer Solutions</p>
              <AInput label="# Folios (Cr)" value={a.cams_folios_cr} onChange={(v) => setA("cams_folios_cr", v)} unit="Cr" step={0.1} />
              <AInput label="Yield/Folio" value={a.cams_yield_per_folio} onChange={(v) => setA("cams_yield_per_folio", v)} unit="₹" step={0.5} />
              <AInput label="Issuer QoQ Growth" value={a.cams_issuer_folios_growth_qoq_pct} onChange={(v) => setA("cams_issuer_folios_growth_qoq_pct", v)} unit="%" step={0.5} />
              <p className="text-[10px] font-semibold text-[#636366] uppercase tracking-wide mt-3 mb-1">Other Revenue</p>
              <AInput label="AIF/PMS + Other (Q)" value={a.cams_other_rev_cr} onChange={(v) => setA("cams_other_rev_cr", v)} unit="Cr" step={1} />
              <AInput label="Other QoQ Growth" value={a.cams_other_rev_growth_qoq_pct} onChange={(v) => setA("cams_other_rev_growth_qoq_pct", v)} unit="%" step={0.5} />
              <p className="text-[10px] font-semibold text-[#636366] uppercase tracking-wide mt-3 mb-1">Profitability</p>
              <AInput label="PAT Margin" value={a.cams_pat_margin} onChange={(v) => setA("cams_pat_margin", v)} unit="%" step={0.5} />
            </div>
          </div>

          {/* Forecast Settings */}
          <div className="card p-4">
            <h3 className="text-[13px] font-semibold text-[#ff9f0a] mb-3">Forecast Settings</h3>
            <div className="space-y-0.5">
              <AInput label="AUM Growth QoQ" value={a.aum_growth_qoq_pct} onChange={(v) => setA("aum_growth_qoq_pct", v)} unit="%" step={0.5} />
              <AInput label="Forecast Quarters" value={a.forecast_quarters} onChange={(v) => setA("forecast_quarters", Math.min(12, Math.max(1, v)))} unit="Q" step={1} />
            </div>
            <div className="mt-4 p-3 bg-[#2c2c2e] rounded-xl">
              <p className="text-[10px] font-semibold text-[#636366] uppercase tracking-wide mb-2">Quick Reference</p>
              <div className="space-y-1 text-[11px] text-[#98989d]">
                <p>Industry AUM (latest): <span className="text-[#f5f5f7] font-mono">{latestActual ? `₹${(latestActual.industryAumCr / 100000).toFixed(1)}L Cr` : "—"}</span></p>
                <p>KFin Rev/₹1L Cr AUM (ann): <span className="text-[#f5f5f7] font-mono">₹{kRevPerLakh.toFixed(1)} Cr</span></p>
                <p>CAMS Rev/₹1L Cr AUM (ann): <span className="text-[#f5f5f7] font-mono">₹{cRevPerLakh.toFixed(1)} Cr</span></p>
                <p>Mkt share check: <span className={`font-mono ${Math.abs(a.kfin_mf_share + a.cams_mf_share - 100) > 5 ? "text-[#ff453a]" : "text-[#30d158]"}`}>{a.kfin_mf_share + a.cams_mf_share}%</span></p>
              </div>
            </div>
            <button onClick={() => setAssumptions({ ...DEFAULT_ASSUMPTIONS })}
              className="mt-3 w-full text-[12px] text-[#636366] hover:text-[#ff453a] font-medium transition-colors">
              Reset to Defaults
            </button>
          </div>
        </div>
      )}

      {/* ═══ KPI Tiles ═══ */}
      {latestActual && nextForecast && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
          {(companyTab !== "cams") && (<>
            <KPITile title="KFin Next-Q Rev" value={`₹${fmt(nextForecast.kfin_rev_total)} Cr`}
              subtitle={`QoQ ${fmt(pctChange(nextForecast.kfin_rev_total, latestActual.kfin_rev_total) ?? 0)}%`} accent />
            <KPITile title="KFin Next-Q PAT" value={`₹${fmt(nextForecast.kfin_pat)} Cr`}
              subtitle={`Margin ${fmt(a.kfin_pat_margin)}%`} />
          </>)}
          {(companyTab !== "kfin") && (<>
            <KPITile title="CAMS Next-Q Rev" value={`₹${fmt(nextForecast.cams_rev_total)} Cr`}
              subtitle={`QoQ ${fmt(pctChange(nextForecast.cams_rev_total, latestActual.cams_rev_total) ?? 0)}%`} accent />
            <KPITile title="CAMS Next-Q PAT" value={`₹${fmt(nextForecast.cams_pat)} Cr`}
              subtitle={`Margin ${fmt(a.cams_pat_margin)}%`} />
          </>)}
          <KPITile title="Industry AUM (Forecast)" value={`₹${(nextForecast.industryAumCr / 100000).toFixed(1)}L Cr`}
            subtitle={`+${fmt(a.aum_growth_qoq_pct)}% QoQ`} />
          <KPITile title="Combined MF Share" value={`${fmt(a.kfin_mf_share + a.cams_mf_share)}%`}
            subtitle={`KFin ${fmt(a.kfin_mf_share)}% · CAMS ${fmt(a.cams_mf_share)}%`} />
        </div>
      )}

      {/* ═══ AUM Mix (Active vs Passive) ═══ */}
      {(() => {
        const sortedDates = Object.keys(monthlyAUM).sort();
        const latestDate = sortedDates[sortedDates.length - 1];
        if (!latestDate) return null;
        const total = (monthlyAUM[latestDate] || 0) * aumScaleFactor;
        const passive = (monthlyPassiveAUM[latestDate] || 0) * aumScaleFactor;
        const active = (monthlyActiveAUM[latestDate] || 0) * aumScaleFactor;
        const activePct = total > 0 ? (active / total) * 100 : 0;
        const passivePct = total > 0 ? (passive / total) * 100 : 0;
        const fmtL = (v: number) => `₹${(v / 100000).toFixed(2)}L Cr`;
        const fmtDate = new Date(latestDate).toLocaleDateString("en-IN", { month: "short", year: "numeric" });
        return (
          <div className="card p-4 md:p-6 mb-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-4">
              <div>
                <h2 className="text-[15px] font-semibold text-[#f5f5f7]">Industry AUM Mix — Active vs Passive</h2>
                <p className="text-[12px] text-[#636366] mt-0.5">
                  Latest snapshot: {fmtDate} · Active = equity + debt + hybrid + solution · Passive = Index Funds + FOFs
                </p>
              </div>
              <div className="text-right">
                <p className="text-[10px] font-semibold text-[#636366] uppercase tracking-wide">Total Industry</p>
                <p className="text-[20px] font-bold tracking-[-0.02em] text-[#f5f5f7] font-mono">{fmtL(total)}</p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
              <div className="bg-[#2c2c2e] rounded-xl p-4 border-l-4 border-l-[#0a84ff]">
                <p className="text-[10px] font-semibold text-[#636366] uppercase tracking-wide mb-1">Active AUM</p>
                <p className="text-[22px] font-bold tracking-[-0.02em] text-[#f5f5f7] font-mono">{fmtL(active)}</p>
                <p className="text-[12px] text-[#0a84ff] mt-0.5 font-medium">{activePct.toFixed(1)}% of total</p>
              </div>
              <div className="bg-[#2c2c2e] rounded-xl p-4 border-l-4 border-l-[#bf5af2]">
                <p className="text-[10px] font-semibold text-[#636366] uppercase tracking-wide mb-1">Passive AUM (Index + FOFs)</p>
                <p className="text-[22px] font-bold tracking-[-0.02em] text-[#f5f5f7] font-mono">{fmtL(passive)}</p>
                <p className="text-[12px] text-[#bf5af2] mt-0.5 font-medium">{passivePct.toFixed(1)}% of total</p>
              </div>
            </div>
            {/* Stacked share bar */}
            <div className="h-2 w-full bg-[#2c2c2e] rounded-full overflow-hidden flex">
              <div className="h-full bg-[#0a84ff] transition-all" style={{ width: `${activePct}%` }} />
              <div className="h-full bg-[#bf5af2] transition-all" style={{ width: `${passivePct}%` }} />
            </div>
            <p className="text-[11px] text-[#636366] mt-2">
              Tracked AMCs only (~21 of 40+). Industry-level split assumed similar.
              {aumMode === "active" && " · MF revenue calcs above are using Active AUM only."}
            </p>
          </div>
        );
      })()}

      {/* ═══ Output Table ═══ */}
      <div className="card p-0 overflow-hidden mb-6">
        <div className="px-4 md:px-6 pt-5 pb-3">
          <h2 className="text-[15px] font-semibold text-[#f5f5f7]">Quarterly Output</h2>
          <p className="text-[12px] text-[#636366] mt-0.5">
            Revenue & PAT in ₹ Cr · FY Quarters ·{" "}
            <span className="text-[#30d158]">A</span> = Actual ·{" "}
            <span className="text-[#ff9f0a]">E</span> = Estimate (YTD) ·{" "}
            <span className="text-[#0a84ff]">F</span> = Forecast
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[12px] min-w-[700px]">
            <thead>
              <tr className="text-[10px] text-[#636366] font-medium border-b border-[#38383a]">
                <th className="text-left py-2 px-4 sticky left-0 bg-[#1c1c1e] z-10">Quarter</th>
                <th className="text-right py-2 px-3">Ind. AUM (L Cr)</th>
                {(companyTab !== "cams") && (<>
                  <th className="text-right py-2 px-3 text-[#0a84ff]">KFin MF</th>
                  <th className="text-right py-2 px-3 text-[#0a84ff]">KFin Issuer</th>
                  <th className="text-right py-2 px-3 text-[#0a84ff]">KFin Other</th>
                  <th className="text-right py-2 px-3 text-[#0a84ff] font-semibold">KFin Total</th>
                  <th className="text-right py-2 px-3 text-[#0a84ff]">KFin PAT</th>
                  <th className="text-right py-2 px-3 text-[#0a84ff]">KFin PAT YoY</th>
                </>)}
                {(companyTab !== "kfin") && (<>
                  <th className="text-right py-2 px-3 text-[#30d158]">CAMS MF</th>
                  <th className="text-right py-2 px-3 text-[#30d158]">CAMS Issuer</th>
                  <th className="text-right py-2 px-3 text-[#30d158]">CAMS Other</th>
                  <th className="text-right py-2 px-3 text-[#30d158] font-semibold">CAMS Total</th>
                  <th className="text-right py-2 px-3 text-[#30d158]">CAMS PAT</th>
                  <th className="text-right py-2 px-3 text-[#30d158]">CAMS PAT YoY</th>
                </>)}
              </tr>
            </thead>
            <tbody>
              {displayTimeline.map((q) => {
                const statusColor = q.status === "actual" ? "text-[#30d158]" : q.status === "estimate" ? "text-[#ff9f0a]" : "text-[#0a84ff]";
                const statusLabel = q.status === "actual" ? "A" : q.status === "estimate" ? "E" : "F";
                const rowBg = q.status === "forecast" ? "bg-[#0a84ff]/5" : q.status === "estimate" ? "bg-[#ff9f0a]/5" : "";
                const stickyBg = q.status === "forecast" ? "bg-[#0a84ff]/5" : q.status === "estimate" ? "bg-[#ff9f0a]/5" : "bg-[#1c1c1e]";
                // YoY: find same quarter from prior year (4 quarters back)
                const match = q.label.match(/Q(\d) FY(\d{2})/);
                const yoyLabel = match ? `Q${match[1]} FY${(parseInt(match[2]) - 1).toString().padStart(2, "0")}` : "";
                const yoyQ = fullTimeline.find((r) => r.label === yoyLabel);
                const kfinPatYoY = yoyQ ? pctChange(q.kfin_pat, yoyQ.kfin_pat) : null;
                const camsPatYoY = yoyQ ? pctChange(q.cams_pat, yoyQ.cams_pat) : null;
                const yoyColor = (v: number | null) => v == null ? "text-[#636366]" : v >= 0 ? "text-[#30d158]" : "text-[#ff453a]";
                const fmtYoY = (v: number | null) => v == null ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`;
                return (
                  <tr key={q.label} className={`border-b border-[#2c2c2e] last:border-0 ${rowBg} hover:bg-[#2c2c2e]/40 transition-colors`}>
                    <td className={`py-2.5 px-4 font-medium sticky left-0 z-10 ${stickyBg}`}>
                      <span className="text-[#f5f5f7]">{q.label}</span>
                      {" "}<span className={`text-[9px] font-bold ${statusColor}`}>{statusLabel}</span>
                      {q.status === "estimate" && q.actualMonths != null && (
                        <span className="text-[9px] text-[#636366] ml-1">({q.actualMonths}/3 mo)</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-[#98989d]">{(q.industryAumCr / 100000).toFixed(1)}</td>
                    {(companyTab !== "cams") && (<>
                      <td className="py-2.5 px-3 text-right font-mono text-[#d1d1d6]">{fmt(q.kfin_rev_mf)}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-[#d1d1d6]">{fmt(q.kfin_rev_issuer)}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-[#d1d1d6]">{fmt(q.kfin_rev_other)}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-[#f5f5f7]">{fmt(q.kfin_rev_total)}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-[#0a84ff]">{fmt(q.kfin_pat)}</td>
                      <td className={`py-2.5 px-3 text-right font-mono text-[11px] ${yoyColor(kfinPatYoY)}`}>{fmtYoY(kfinPatYoY)}</td>
                    </>)}
                    {(companyTab !== "kfin") && (<>
                      <td className="py-2.5 px-3 text-right font-mono text-[#d1d1d6]">{fmt(q.cams_rev_mf)}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-[#d1d1d6]">{fmt(q.cams_rev_issuer)}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-[#d1d1d6]">{fmt(q.cams_rev_other)}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-[#f5f5f7]">{fmt(q.cams_rev_total)}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-[#30d158]">{fmt(q.cams_pat)}</td>
                      <td className={`py-2.5 px-3 text-right font-mono text-[11px] ${yoyColor(camsPatYoY)}`}>{fmtYoY(camsPatYoY)}</td>
                    </>)}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* ═══ Charts ═══ */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-6">
        <div className="card p-4 md:p-6">
          <h2 className="text-[15px] font-semibold text-[#f5f5f7] mb-1">Total Revenue Trend</h2>
          <p className="text-[12px] text-[#636366] mb-4">Actual vs Forecast · ₹ Cr quarterly</p>
          <div className="h-[280px] md:h-[340px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={revenueChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e2" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#686b72" }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10, fill: "#686b72" }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                {companyTab !== "cams" && <Line type="monotone" dataKey="KFin Revenue" stroke="#0a84ff" strokeWidth={2} dot={false} activeDot={{ r: 3 }} connectNulls />}
                {companyTab !== "kfin" && <Line type="monotone" dataKey="CAMS Revenue" stroke="#30d158" strokeWidth={2} dot={false} activeDot={{ r: 3 }} connectNulls />}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card p-4 md:p-6">
          <h2 className="text-[15px] font-semibold text-[#f5f5f7] mb-1">
            Segment Breakdown — {companyTab === "cams" ? "CAMS" : "KFin"}
          </h2>
          <p className="text-[12px] text-[#636366] mb-4">Stacked revenue by segment · ₹ Cr</p>
          <div className="h-[280px] md:h-[340px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={segmentChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e2" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#686b72" }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10, fill: "#686b72" }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                <Bar dataKey="MF Solutions" stackId="a" fill="#0a84ff" />
                <Bar dataKey="Issuer Solutions" stackId="a" fill="#ff9f0a" />
                <Bar dataKey="Other" stackId="a" fill="#bf5af2" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* AUM vs MF Revenue */}
      <div className="card p-4 md:p-6 mb-6">
        <h2 className="text-[15px] font-semibold text-[#f5f5f7] mb-1">Industry AUM vs MF Segment Revenue</h2>
        <p className="text-[12px] text-[#636366] mb-4">Left: AUM (₹L Cr) · Right: MF Revenue (₹ Cr)</p>
        <div className="h-[280px] md:h-[380px]">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={aumVsRevData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e2" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#686b72" }} axisLine={false} tickLine={false} />
              <YAxis yAxisId="left" tick={{ fontSize: 10, fill: "#686b72" }} axisLine={false} tickLine={false} />
              <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 10, fill: "#686b72" }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: "11px" }} />
              <Area yAxisId="left" type="monotone" dataKey="Industry AUM (L Cr)" fill="#48484a" stroke="#636366" fillOpacity={0.3} />
              {companyTab !== "cams" && <Line yAxisId="right" type="monotone" dataKey="KFin MF Rev" stroke="#0a84ff" strokeWidth={2} dot={false} />}
              {companyTab !== "kfin" && <Line yAxisId="right" type="monotone" dataKey="CAMS MF Rev" stroke="#30d158" strokeWidth={2} dot={false} />}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* PAT Comparison */}
      <div className="card p-4 md:p-6">
        <h2 className="text-[15px] font-semibold text-[#f5f5f7] mb-1">PAT Trend</h2>
        <p className="text-[12px] text-[#636366] mb-4">Quarterly Profit After Tax · ₹ Cr</p>
        <div className="h-[240px] md:h-[300px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={revenueChartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e2" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#686b72" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 10, fill: "#686b72" }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: "11px" }} />
              {companyTab !== "cams" && <Bar dataKey="KFin PAT" fill="#0a84ff" radius={[4, 4, 0, 0]} />}
              {companyTab !== "kfin" && <Bar dataKey="CAMS PAT" fill="#30d158" radius={[4, 4, 0, 0]} />}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
