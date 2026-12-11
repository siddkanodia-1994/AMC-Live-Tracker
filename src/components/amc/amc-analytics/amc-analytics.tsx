"use client";

import "./amc-analytics.css";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import useSWR from "swr";
import { useFlowEstimateDisplay } from "@/components/layout/flow-estimate-context";
import { flowGapStartDate } from "@/lib/aum/flow-estimate";
import { lastDayOfReportMonth } from "@/lib/aum/report-period";
import type { AmcLiveAum } from "@/lib/aum/types";
import dynamic from "next/dynamic";
import { IBM_Plex_Sans, IBM_Plex_Sans_Condensed } from "next/font/google";
import { Skeleton } from "@/components/ui/skeleton";
import { useAmcStockCorrelations } from "@/hooks/use-amc-stock-correlations";
import { useAmcAnalyticsInputs } from "@/hooks/use-amc-analytics-inputs";
import { useAmcLivePrices, useLiveCorrelationEntries } from "@/hooks/use-amc-live-prices";
import { aumHistoryWindow, currentPriceOf } from "@/lib/amc-stock/fit-section-inputs";
import { LISTED_AMC_TABS } from "@/lib/amc-stock/listed-amc-tabs";
import { previousClose } from "@/lib/amc-stock/live-point";
import { formatLedgerPct } from "@/lib/aum/period-ledger";
import { useActiveGoldSilverBlendAmcIds } from "@/components/layout/gold-silver-blend-context";
import { ACCORD_CODES } from "@/lib/valuation/parse-valuation-workbook";
import { buildPeriodLedger, LEDGER_WEEKDAYS, type LedgerWeekday, type PeriodLedger } from "@/lib/aum/period-ledger";
import { toLedgerPoints } from "@/lib/aum/period-ledger-rows";
import type { LiveAumSnapshot } from "@/lib/aum/types";
import type { AmcStockCorrelationEntry } from "@/lib/amc-stock/correlation-summary";
import { AumSummaryLedger, type LedgerSelectKey, type LedgerSelections } from "./aum-summary-ledger";
import { AumPredictorSection, LivePredictorSection, PatEstimatesSection, RatioSection, RegressionSection, SavedNumberInput, useFitControls, ValuationModelSection } from "./sections";
import { TakeRateSection } from "./take-rate-section";
import { SipScoreSection } from "./sip-score-section";
import { PrivateEditsBar, usePrivateMark } from "./private-edits-ui";
import { IndustrySipView } from "./industry-sip-view";
import { useIndustryMonthlyFlows } from "@/hooks/use-industry-monthly-flows";
import { saveIndustryDebtRate, useIndustryAmfiAum } from "@/hooks/use-industry-amfi-aum";
import { DEBT_RATE_MAX, INDUSTRY_DEBT_GROWTH_RATE, isDebtRate, type IndustryAmfiAumPoint } from "@/lib/aum/industry-amfi-series";
import { parseScorePath, SCORE_HOME, SCORE_PARAM, scoreHref, ScoreNavProvider } from "@/components/amc/score/score-nav";
import { SCORE_NAV_GROUPS } from "@/components/amc/score/score-nav-items";
import type { ScoreCmpPrices } from "@/components/amc/score/pages/valuations";
import { monthKey, monthLabel } from "@/lib/aum/industry-sip";

// The ledger design system's typefaces, loaded for this tab only (the
// variables are read by amc-analytics.css's --pl-font-* tokens).
const plexSans = IBM_Plex_Sans({ variable: "--font-ibm-plex-sans", weight: ["400", "500", "600", "700"], subsets: ["latin"] });
const plexCondensed = IBM_Plex_Sans_Condensed({
  variable: "--font-ibm-plex-condensed",
  weight: ["400", "500", "600", "700"],
  subsets: ["latin"],
});

const AMC_TABS = LISTED_AMC_TABS;
// AUM Summary's Industry tab, left of the AMC tabs (2026-12-10): AMFI-anchored
// daily industry AUM -- equity schemes on the left, Grand Total on the right.
// Only on AUM Summary; every other section keeps the AMC it was on.
const INDUSTRY_SLUG = "industry";

// AMC Score loads only when SCORE is opened: its Supabase client, pages and
// styles stay out of this tab until then.
const ScorePage = dynamic(() => import("@/components/amc/score/score-section").then((m) => m.ScorePage));
const ScoreStrip = dynamic(() => import("@/components/amc/score/score-section").then((m) => m.ScoreStrip));
// RTA (the RTA Live AUM Tracker) loads only when opened: no RTA code, styles or /api/rta reads before.
const RtaSection = dynamic(() => import("@/components/amc/rta/rta-section").then((m) => m.RtaSection));
// INDICES (Index Summary) loads only when opened: no /api/indices reads before.
const IndicesSection = dynamic(() => import("@/components/amc/indices/indices-section").then((m) => m.IndicesSection));

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Request failed with status ${res.status}`);
  return res.json();
}

const COMPANY_BY_SLUG =new Map(Object.values(ACCORD_CODES).map((v) => [v.slug, v.company]));

export type AmcAnalyticsSection = "summary" | "sip-score" | "industry-sip" | "aum-predictor" | "ratio" | "regression" | "valuation";

const SECTIONS: { key: AmcAnalyticsSection; label: string; icon: ReactNode }[] = [
  {
    key: "summary",
    label: "AUM Summary",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="3" y="4" width="18" height="16" />
        <path d="M3 9h18M3 14h18M9 4v16" />
      </svg>
    ),
  },
  {
    key: "sip-score",
    label: "SIP & Score",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 20V14M10 20V9M16 20V12M22 20H2" />
        <path d="M4 10l6-5 6 4 5-4" />
      </svg>
    ),
  },
  {
    key: "industry-sip",
    label: "Industry SIP",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M3 20h18M5 20V10M10 20V6M15 20v-8M20 20V4" />
      </svg>
    ),
  },
  {
    key: "aum-predictor",
    label: "AUM Predictor",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M2 12h4l3-7 4 14 3-7h6" />
      </svg>
    ),
  },
  {
    key: "ratio",
    label: "Ratio",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M19 5L5 19" />
        <circle cx="7" cy="7" r="2.5" />
        <circle cx="17" cy="17" r="2.5" />
      </svg>
    ),
  },
  {
    key: "regression",
    label: "Regression",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M3 17l6-6 4 4 8-8M15 7h6v6" />
      </svg>
    ),
  },
  {
    key: "valuation",
    label: "Valuation Model",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 2l9 5v10l-9 5-9-5V7z" />
      </svg>
    ),
  },
];

// AMC | SCORE | RTA | INDICES: the sidebar's groups, side by side like the exchanges
// dashboard's EXCHANGES | BROKERS | MTF. SCORE is AMC Score (tusk-amc-dashboard)
// brought in whole; RTA is the RTA Live AUM Tracker, brought in whole too.
// INDICES is the Index Summary page (2026-12-11): AUM Summary's format with
// NSE index closes in place of AUM.
type AnalyticsGroup = "amc" | "score" | "rta" | "indices";
// ?rta opens the RTA group (Back/Forward follow it), as ?score= does for SCORE; ?indices opens INDICES.
const RTA_PARAM = "rta";
const INDICES_PARAM = "indices";

// PEG Ratio's CMP keys (old site) -> this app's listed-AMC slugs, so its
// auto-fill uses our DHAN prices instead of Yahoo. The same four the old site
// auto-filled: its SBI AMC row is "not listed" there (hard-coded share count,
// no financials), so its CMP stays a blank, typed-in cell as before.
const SCORE_CMP_SLUGS: Partial<Record<keyof ScoreCmpPrices, string>> = {
  HDFC: "hdfc-mutual-fund",
  ICICI: "icici-prudential-mutual-fund",
  Nippon: "nippon-india-mutual-fund",
  Aditya: "aditya-birla-sun-life-mutual-fund",
};

function scorePathFromUrl(): string | null {
  return new URLSearchParams(window.location.search).get(SCORE_PARAM);
}

function defaultSelections(model: PeriodLedger): LedgerSelections {
  const d = model.defaults();
  const wq = {} as Record<LedgerWeekday, string[]>;
  for (const day of LEDGER_WEEKDAYS) wq[day] = [...d.wq];
  return { fy: [...d.fy], q: [...d.q], m: [...d.m], wq };
}

// Keep the user's picks across AMC tabs / data refreshes, but fall back to
// the defaults for any label the current data doesn't have.
function reconcileSelections(prev: LedgerSelections | null, model: PeriodLedger): LedgerSelections {
  const fresh = defaultSelections(model);
  if (!prev) return fresh;
  // One row per default, so a newly added row (e.g. the third Month row) appears.
  const keep = (list: string[], picked: string[], dflt: string[]) => dflt.map((d, i) => (picked[i] !== undefined && list.includes(picked[i]) ? picked[i] : d));
  const wq = {} as Record<LedgerWeekday, string[]>;
  for (const day of LEDGER_WEEKDAYS) wq[day] = keep(model.quarters, prev.wq[day], fresh.wq[day]);
  return {
    fy: keep(model.fys, prev.fy, fresh.fy),
    q: keep(model.quarters, prev.q, fresh.q),
    m: keep(model.months, prev.m, fresh.m),
    wq,
  };
}

function istStamp(iso: string | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const day = d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
  const time = d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
  return `${day} · ${time} IST`;
}

// The AMC tab's second line: today's price and its change on the last
// close; the last stored close when there's no price for today yet.
function TabPrice({ entry, price, date }: { entry: AmcStockCorrelationEntry | undefined; price: number | undefined; date: string | undefined }) {
  const series = entry?.stockPriceSeries ?? [];
  const today = price !== undefined && date !== undefined;
  const shown = today ? price : series.at(-1)?.priceInr;
  if (shown === undefined) return null;
  const base = previousClose(series, today ? date : (series.at(-1)?.date ?? ""));
  const chg = formatLedgerPct(base ? shown / base - 1 : null);
  return (
    <span className="pl-tab-px">
      ₹{shown.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
      {chg && <span className={`pl-tab-chg pl-tab-chg--${chg.tone}`}>{chg.text}</span>}
    </span>
  );
}

/** "₹41.28L cr": industry AUM in lakh crore. */
function lakhCr(cr: number): string {
  return `₹${(cr / 1e5).toFixed(2)}L cr`;
}

// The Industry tab's second line: the latest day's industry equity AUM and
// its change on the trading day before (today's moves with live NIFTY 500).
function IndustryTabValue({ points }: { points: IndustryAmfiAumPoint[] | undefined }) {
  const last = points?.at(-1);
  if (!last) return null;
  const prev = points!.at(-2);
  const chg = formatLedgerPct(prev ? last.equityCr / prev.equityCr - 1 : null);
  return (
    <span className="pl-tab-px">
      {lakhCr(last.equityCr)}
      {chg && <span className={`pl-tab-chg pl-tab-chg--${chg.tone}`}>{chg.text}</span>}
    </span>
  );
}

/** Where the toggle's flow for this AMC came from, for the Today's AUM chip. */
function flowSourceLabel(amc: AmcLiveAum): string {
  if (amc.gapFlowSource === "score" && amc.gapFlowScoreTo) return `Incl. flow to ${formatIsoDay(amc.gapFlowScoreTo)} (SCORE)`;
  if (amc.gapFlowSource === "manual") return "Incl. Est. Flow (manual)";
  return "Incl. Est. Flow";
}

function formatIsoDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export function AmcAnalytics({ liveAum }: { liveAum?: LiveAumSnapshot }) {
  const { data, error, isLoading } = useAmcStockCorrelations();
  const blendIds = useActiveGoldSilverBlendAmcIds();
  const [section, setSection] = useState<AmcAnalyticsSection>("summary");
  const [pickedSlug, setSlug] = useState<string>(AMC_TABS[0].slug);
  const industryOn = pickedSlug === INDUSTRY_SLUG && section === "summary";
  // The Industry pick falls back to the first AMC outside AUM Summary (and
  // comes back when AUM Summary is reopened).
  const slug = pickedSlug === INDUSTRY_SLUG && section !== "summary" ? AMC_TABS[0].slug : pickedSlug;
  const { data: industry, error: industryError } = useIndustryAmfiAum(section === "summary" || section === "industry-sip");
  const markOf = usePrivateMark();
  // AMFI's industry-wide SIP: the strip shows the latest industry SIP; the AMC
  // tabs stay (2026-12-03) and pick whose lines the Compare toggles stack under it.
  const isIndustry = section === "industry-sip";
  const { data: flows } = useIndustryMonthlyFlows();
  const latestFlow = flows?.points.length ? flows.points.reduce((a, b) => (a.monthEndDate > b.monthEndDate ? a : b)) : undefined;
  const [selections, setSelections] = useState<LedgerSelections | null>(null);
  const fitControls = useFitControls(data?.defaults);
  // Section menu folds to a slim icon rail; opens every visit (user's choice).
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [group, setGroup] = useState<AnalyticsGroup>("amc");
  const [scorePath, setScorePath] = useState(SCORE_HOME);

  // A ?score=/amc/hdfc link opens SCORE on that page, ?rta opens RTA; Back/Forward follow them.
  useEffect(() => {
    const sync = () => {
      const path = scorePathFromUrl();
      const params = new URLSearchParams(window.location.search);
      const rta = params.has(RTA_PARAM);
      const indices = params.has(INDICES_PARAM);
      setGroup(path ? "score" : rta ? "rta" : indices ? "indices" : "amc");
      if (path) setScorePath(path);
    };
    // The address bar is only readable after mount.
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  const goScore = (path: string) => {
    setGroup("score");
    setScorePath(path);
    if (scorePathFromUrl() !== path) window.history.pushState(null, "", scoreHref(path));
  };
  const goAmc = () => {
    setGroup("amc");
    const params = new URLSearchParams(window.location.search);
    if (scorePathFromUrl() !== null || params.has(RTA_PARAM) || params.has(INDICES_PARAM)) window.history.pushState(null, "", window.location.pathname);
  };
  const goRta = () => {
    setGroup("rta");
    if (!new URLSearchParams(window.location.search).has(RTA_PARAM)) window.history.pushState(null, "", `${window.location.pathname}?${RTA_PARAM}`);
  };
  const goIndices = () => {
    setGroup("indices");
    if (!new URLSearchParams(window.location.search).has(INDICES_PARAM)) window.history.pushState(null, "", `${window.location.pathname}?${INDICES_PARAM}`);
  };
  const scoreRoute = parseScorePath(scorePath);

  // Same SWR key the Gold/Silver blend context already fetches, so no extra request.
  const { data: listed } = useSWR<{ amcs: { id: number; slug: string }[] }>("/api/listed-amcs", fetchJson, { revalidateOnFocus: false });
  const amcIdBySlug = useMemo(() => new Map((listed?.amcs ?? []).map((a) => [a.slug, a.id])), [listed]);
  const amcId = amcIdBySlug.get(slug) ?? null;
  const blended = amcId !== null && blendIds.includes(amcId);
  // The valuation and SIP figures it shares with the Fortnightly tab (one AMC, one stored row).
  const { data: inputs } = useAmcAnalyticsInputs(amcId);
  // Today's live share price (and live AUM) laid over every AMC's history,
  // so all sections' charts, ratios, fits, targets and upsides follow it.
  // The header's Incl. Est. Flow toggle: when On, every AUM figure in this
  // tab (summary tables, Today's AUM, predictor, ratio, regression,
  // valuation, Industry SIP's AMC lines) includes the net-flow estimate.
  const { includeFlowEstimate } = useFlowEstimateDisplay();
  const { entries: liveEntries, points: livePoints, prices: livePrices } = useLiveCorrelationEntries(
    data?.amcs,
    liveAum,
    includeFlowEstimate
  );

  const tabs = useMemo(() => {
    const have = new Set((data?.amcs ?? []).map((a) => a.slug));
    return AMC_TABS.filter((t) => have.has(t.slug));
  }, [data]);
  const stripTabs: { slug: string; tab: string }[] = section === "summary" ? [{ slug: INDUSTRY_SLUG, tab: "Industry" }, ...tabs] : tabs;
  const shownSlug = industryOn ? INDUSTRY_SLUG : slug;

  const industryModels = useMemo(() => {
    if (!industry?.points.length) return null;
    return {
      equity: buildPeriodLedger(toLedgerPoints(industry.points.map((p) => ({ date: p.date, liveAumCr: p.equityCr })))),
      total: buildPeriodLedger(toLedgerPoints(industry.points.map((p) => ({ date: p.date, liveAumCr: p.totalCr })))),
    };
  }, [industry]);

  const model = useMemo(() => {
    if (industryOn) return industryModels?.equity ?? null;
    const entry = liveEntries?.find((a) => a.slug === slug);
    return entry ? buildPeriodLedger(toLedgerPoints(entry.aumHistory)) : null;
  }, [liveEntries, slug, industryOn, industryModels]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- re-validate the shared picks against the newly built model
    if (model) setSelections((prev) => reconcileSelections(prev, model));
  }, [model]);

  const onSelect = (key: LedgerSelectKey, label: string) => {
    setSelections((prev) => {
      if (!prev) return prev;
      if (key.kind === "wq") {
        const rows = [...prev.wq[key.day]];
        rows[key.row] = label;
        return { ...prev, wq: { ...prev.wq, [key.day]: rows } };
      }
      const rows = [...prev[key.kind]];
      rows[key.row] = label;
      return { ...prev, [key.kind]: rows };
    });
  };

  const entry = liveEntries?.find((a) => a.slug === slug);
  // CMP: today's live price when there is one (after 15:30, the session's
  // last price), else the last stored close the Overview prices come from.
  const livePoint = livePoints.get(slug);
  const cmpInr = currentPriceOf(data?.amcs.find((a) => a.slug === slug), livePoint?.priceInr);
  const cmpIsLive = livePoint !== undefined && Boolean(livePrices?.marketOpen);
  const amcOptions = tabs.map((t) => ({ slug: t.slug, label: COMPANY_BY_SLUG.get(t.slug) ?? t.tab }));
  const live = liveAum?.amcs.find((a) => a.slug === slug);
  const flowOn = includeFlowEstimate && live?.flowAdjustedLiveAumCr != null;
  const liveAumShownCr = live ? (flowOn ? live.flowAdjustedLiveAumCr! : live.liveAumCr) : null;
  const tabLabel = tabs.find((t) => t.slug === slug)?.tab ?? "";
  const company = COMPANY_BY_SLUG.get(slug) ?? data?.amcs.find((a) => a.slug === slug)?.overviewName ?? "";
  const aumKind = blended ? "Equity + Gold/Silver AUM" : "Equity AUM";
  const aumKindInline = blended ? "equity + gold/silver AUM" : "equity AUM";
  const tradingSymbol = data?.amcs.find((a) => a.slug === slug)?.tradingSymbol;
  const lastDate = model?.months.length ? data?.amcs.find((a) => a.slug === slug)?.aumHistory.at(-1)?.date : undefined;
  const active = SECTIONS.find((s) => s.key === section)!;
  // PEG Ratio's CMP: today's DHAN price when there is one, else the last stored
  // close. Offered only once today's prices have answered (or failed), so the
  // page fills once from one consistent snapshot with a matching label.
  const { data: livePriceData, error: livePriceError } = useAmcLivePrices();
  const livePricesSettled = livePriceData !== undefined || livePriceError !== undefined;
  const scoreCmp = useMemo(() => {
    if (!data || !livePricesSettled) return { prices: undefined, source: null };
    const prices: ScoreCmpPrices = {};
    let anyToday = false;
    for (const [k, slug] of Object.entries(SCORE_CMP_SLUGS) as [keyof ScoreCmpPrices, string][]) {
      const todays = livePoints.get(slug)?.priceInr;
      if (todays !== undefined) anyToday = true;
      prices[k] = currentPriceOf(data.amcs.find((a) => a.slug === slug), todays);
    }
    const source = anyToday ? (livePrices?.marketOpen ? "DHAN (live)" : "DHAN (today's close)") : "DHAN (last close)";
    return { prices, source };
  }, [data, livePricesSettled, livePoints, livePrices?.marketOpen]);

  const groupRow = (
    <div className="aa-groups" role="group" aria-label="Analytics group">
      <button type="button" className="aa-group" aria-pressed={group === "amc"} onClick={goAmc} title="AUM">
        AUM
      </button>
      <button type="button" className="aa-group" aria-pressed={group === "score"} onClick={() => goScore(group === "score" ? scorePath : SCORE_HOME)} title="Score">
        SCORE
      </button>
      <button type="button" className="aa-group" aria-pressed={group === "rta"} onClick={goRta} title="RTA">
        RTA
      </button>
      <button type="button" className="aa-group" aria-pressed={group === "indices"} onClick={goIndices} title="Indices">
        INDICES
      </button>
    </div>
  );

  return (
    <>
    {group === "rta" && <RtaSection groups={groupRow} shellClass={`${plexSans.variable} ${plexCondensed.variable}`} />}
    {/* Hidden, not unmounted, while RTA is open: AUM and SCORE keep their state. */}
    <div className={`aa ${plexSans.variable} ${plexCondensed.variable}${navCollapsed ? " is-nav-rail" : ""}`} style={group === "rta" ? { display: "none" } : undefined}>
      <aside className="aa-side" id="aa-side">
        <div className="aa-brand">
          <span className="aa-brand-mark" aria-hidden="true">
            A
          </span>
          <div className="aa-brand-text">
            <span className="aa-brand-title">AMC ANALYTICS</span>
            <span className="aa-brand-sub">{group === "score" ? "AMC SCORE · BENCHMARKING" : group === "indices" ? "NSE INDEX LEVELS" : "EQUITY AUM INTELLIGENCE"}</span>
          </div>
          <button
            type="button"
            className="aa-collapse"
            aria-controls="aa-side"
            aria-expanded={!navCollapsed}
            aria-label={navCollapsed ? "Show the section menu" : "Hide the section menu"}
            title={navCollapsed ? "Show menu" : "Hide menu"}
            onClick={() => setNavCollapsed((v) => !v)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={navCollapsed ? "M9 6l6 6-6 6" : "M15 6l-6 6 6 6"} />
            </svg>
          </button>
        </div>
        {groupRow}
        {group === "amc" ? (
        <nav aria-label="AMC Analytics sections">
          <ul className="aa-nav">
            {SECTIONS.map((s) => (
              <li key={s.key}>
                <button
                  type="button"
                  className="aa-nav-btn"
                  aria-current={s.key === section ? "page" : undefined}
                  title={navCollapsed ? s.label : undefined}
                  onClick={() => setSection(s.key)}
                >
                  {s.icon}
                  <span className="aa-nav-label">{s.label}</span>
                </button>
              </li>
            ))}
          </ul>
        </nav>
        ) : group === "indices" ? (
          <nav aria-label="Indices sections">
            <ul className="aa-nav">
              <li>
                <button type="button" className="aa-nav-btn" aria-current="page" title={navCollapsed ? "Index Summary" : undefined}>
                  {SECTIONS[0].icon}
                  <span className="aa-nav-label">Index Summary</span>
                </button>
              </li>
            </ul>
          </nav>
        ) : (
          <nav aria-label="AMC Score pages">
            <ul className="aa-nav">
              {SCORE_NAV_GROUPS.map((g) => (
                <li key={g.heading} className="aa-nav-group">
                  <span className="aa-nav-heading">{g.heading}</span>
                  <ul>
                    {g.items.map((it) => (
                      <li key={it.path}>
                        <button
                          type="button"
                          className="aa-nav-btn"
                          aria-current={it.match.includes(scoreRoute.page) ? "page" : undefined}
                          title={navCollapsed ? it.label : undefined}
                          onClick={() => goScore(it.path)}
                        >
                          <it.icon strokeWidth={1.6} />
                          <span className="aa-nav-label">{it.label}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </aside>

      <div className="aa-main">
        {group === "indices" && <IndicesSection />}
        <div className="aa-strip" style={group === "indices" ? { display: "none" } : undefined}>
          {group === "score" ? (
            <ScoreStrip />
          ) : isIndustry ? (
            <>
              <span className="aa-strip-label">Latest industry SIP</span>
              {latestFlow && (
                <span className="aa-chip">
                  <span className="aa-chip-key">AMFI</span>
                  <span className="aa-chip-val">₹{Math.round(latestFlow.sipContributionsCr).toLocaleString("en-IN")} Cr</span>
                  <span className="aa-chip-note">{monthLabel(monthKey(latestFlow.monthEndDate))}</span>
                </span>
              )}
            </>
          ) : industryOn ? (
            <>
              <span className="aa-strip-label">Today&apos;s industry AUM</span>
              {industry?.points.length ? (
                <>
                  <span className="aa-chip">
                    <span className="aa-chip-key">EQUITY</span>
                    <span className="aa-chip-val">₹{Math.round(industry.points.at(-1)!.equityCr).toLocaleString("en-IN")} Cr</span>
                    <span className="aa-chip-note">{formatIsoDay(industry.points.at(-1)!.date)}</span>
                  </span>
                  <span className="aa-chip">
                    <span className="aa-chip-key">TOTAL</span>
                    <span className="aa-chip-val">₹{Math.round(industry.points.at(-1)!.totalCr).toLocaleString("en-IN")} Cr</span>
                    <span className="aa-chip-note">{industry.points.at(-1)!.provisional ? "provisional" : "AMFI month-end"}</span>
                  </span>
                </>
              ) : null}
            </>
          ) : (
            <>
              <span className="aa-strip-label">Today&apos;s {aumKindInline}</span>
              {live && (
                <span className="aa-chip">
                  <span className="aa-chip-key">{tabLabel.toUpperCase()}</span>
                  <span className="aa-chip-val">₹{Math.round(liveAumShownCr ?? live.liveAumCr).toLocaleString("en-IN")} Cr</span>
                  <span className="aa-chip-note">
                    {istStamp(liveAum?.computedAt)}
                    {flowOn ? ` · ${flowSourceLabel(live!)}` : ""}
                  </span>
                </span>
              )}
              {cmpInr != null && (
                <span className="aa-chip">
                  <span className="aa-chip-key">{tradingSymbol}</span>
                  <span className="aa-chip-val">₹{cmpInr.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  {cmpIsLive ? <span className="aa-live">LIVE</span> : <span className="aa-chip-note">{livePoint ? "close" : "last close"}</span>}
                </span>
              )}
            </>
          )}
        </div>
        {group === "score" && (
          <div className="aa-body">
            <ScoreNavProvider value={{ path: scorePath, go: goScore }}>
              <ScorePage route={scoreRoute} routeKey={scorePath} cmp={scoreCmp} />
            </ScoreNavProvider>
          </div>
        )}
        {/* Hidden, not unmounted, while SCORE is open: the AMC sections keep
            whatever was typed or toggled in them. */}
        <div hidden={group === "score" || group === "indices"}>
        <h2 className="aa-title">{active.label}</h2>
        <PrivateEditsBar />
        <div className="aa-body">
          {error ? (
            <p className="aa-note">Could not load the AUM history: {error.message}</p>
          ) : isLoading && !data ? (
            <Skeleton className="h-96 w-full" />
          ) : (
            <div className="pl-ledger">
              <div className="pl-tabs" role="tablist" aria-label="AMC">
                {stripTabs.map((t) => (
                  <button
                    key={t.slug}
                    type="button"
                    role="tab"
                    aria-selected={t.slug === shownSlug}
                    tabIndex={t.slug === shownSlug ? 0 : -1}
                    className={`pl-tab${t.slug === shownSlug ? " is-active" : ""}`}
                    onClick={() => setSlug(t.slug)}
                    onKeyDown={(e) => {
                      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
                      const n = stripTabs.length;
                      const i = stripTabs.findIndex((x) => x.slug === shownSlug) + (e.key === "ArrowRight" ? 1 : -1);
                      const next = stripTabs[(i + n) % n];
                      setSlug(next.slug);
                      (e.currentTarget.parentElement?.children[(i + n) % n] as HTMLElement | undefined)?.focus();
                      e.preventDefault();
                    }}
                  >
                    {t.tab}
                    {t.slug === INDUSTRY_SLUG ? (
                      <IndustryTabValue points={industry?.points} />
                    ) : (
                      <TabPrice entry={data?.amcs.find((a) => a.slug === t.slug)} price={livePoints.get(t.slug)?.priceInr} date={livePrices?.date} />
                    )}
                  </button>
                ))}
              </div>

              {isIndustry ? (
                <IndustrySipView
                  points={flows?.points}
                  followRange={fitControls.range}
                  allWindow={aumHistoryWindow(entry)}
                  amc={
                    entry && data?.defaults
                      ? {
                          slug,
                          name: tabLabel,
                          entry,
                          maDays: fitControls.maDays,
                          aumOnlyAveraging: fitControls.aumOnlyAveraging,
                          extraLagDays: data.defaults.extraLagDays,
                        }
                      : null
                  }
                  industry={industry ? { points: industry.points, lastAmfiMonth: industry.lastAmfiMonth } : null}
                />
              ) : industryOn ? (
                industryModels && model && selections ? (
                  <>
                    <AumSummaryLedger
                      model={industryModels.equity}
                      slug="industry-equity"
                      title="Industry AUM"
                      unitLine="₹ Cr · daily avg · AMFI month-end anchored"
                      caption="Total equity AUM"
                      secondary={{ model: industryModels.total, slug: "industry-total", caption: "Total industry AUM" }}
                      bandExtra={
                        <span
                          className="pl-band-toggle pl-band-rate"
                          title="Debt AUM's yearly growth between AMFI month-ends and after the latest AMFI month. Each month still lands on AMFI's own figure."
                        >
                          Debt growth
                          <SavedNumberInput
                            value={industry?.debtRate ?? null}
                            scale={100}
                            decimals={2}
                            ariaLabel="Debt growth rate (% a year)"
                            onSave={async (v) => {
                              const rate = v ?? INDUSTRY_DEBT_GROWTH_RATE;
                              if (!isDebtRate(rate)) throw new Error(`Debt growth must be 0% to ${DEBT_RATE_MAX * 100}% a year`);
                              await saveIndustryDebtRate(rate);
                            }}
                            mine={markOf({ kind: "industryDebtRate" })}
                          />
                          % / yr
                        </span>
                      }
                      selections={selections}
                      onSelect={onSelect}
                    />
                    <p className="aa-note">
                      Every figure is the average daily AUM over the window (sum of daily values ÷ trading days)
                      {industryModels.equity.lastDate ? `, data to ${industryModels.equity.lastDate}` : ""}. Each month ends on AMFI&apos;s
                      Monthly Report net AUM (equity: Growth/Equity oriented schemes; total: AMFI Grand Total, which leaves out
                      domestic fund of funds); in between, equity, hybrid + solution and other schemes move with NIFTY 500 and
                      debt grows at {Number(((industry?.debtRate ?? INDUSTRY_DEBT_GROWTH_RATE) * 100).toFixed(2))}% a year, with each month&apos;s gap to AMFI phased in
                      evenly.
                      {industry?.provisionalFrom
                        ? ` From ${formatIsoDay(industry.provisionalFrom)} (after AMFI's ${monthLabel(industry.lastAmfiMonth ?? "")} report) the figures are provisional until AMFI publishes the next month.`
                        : ""}
                    </p>
                  </>
                ) : industryError ? (
                  <p className="aa-note">Could not load the industry AUM: {industryError.message}</p>
                ) : (
                  <Skeleton className="h-96 w-full" />
                )
              ) : section === "summary" ? (
                model && selections ? (
                  <>
                    <AumSummaryLedger
                      model={model}
                      slug={slug}
                      title={`${company} ${aumKind}`}
                      unitLine={`₹ Cr · daily avg · ${aumKindInline}`}
                      selections={selections}
                      onSelect={onSelect}
                    />
                    <p className="aa-note">
                      Every figure is the average daily {aumKindInline} over the window (sum of daily values ÷ trading
                      days){lastDate ? `, data to ${lastDate}` : ""}. Before 1 Jan 2026, AUM is modelled from month-end anchors.
                      Muhurat before 2026 and DR test sessions are left out.
                      {flowOn && liveAum
                        ? ` Incl. Est. Flow is on: each day from ${formatIsoDay(flowGapStartDate(liveAum.reportPeriod))} carries this AMC's ${
                            live?.gapFlowSource === "score" && live.gapFlowScoreTo
                              ? `SCORE equity net flow (${formatIsoDay(lastDayOfReportMonth(liveAum.reportPeriod))} to ${formatIsoDay(live.gapFlowScoreTo)})`
                              : `estimated ${liveAum.reportPeriod} net flow`
                          }, so a window moves by its share of those days.`
                        : ""}
                    </p>
                  </>
                ) : (
                  <p className="aa-note">No AUM history for this AMC.</p>
                )
              ) : section === "sip-score" ? (
                <SipScoreSection slug={slug} inputs={inputs} />
              ) : section === "aum-predictor" ? (
                // The what-if, then today's live AUM through the same line.
                <div className="aa-stack">
                  <PatEstimatesSection slug={slug} inputs={inputs} />
                  <TakeRateSection slug={slug} />
                  <AumPredictorSection entry={entry} defaults={data?.defaults} priceIsLive={cmpIsLive} />
                  <LivePredictorSection
                    entry={entry}
                    defaults={data?.defaults}
                    liveAumCr={liveAumShownCr}
                    cmpInr={cmpInr}
                    cmpIsLive={cmpIsLive}
                  />
                </div>
              ) : section === "ratio" ? (
                <RatioSection
                  entry={entry}
                  defaults={data?.defaults}
                  controls={fitControls}
                  cmpInr={cmpInr}
                  cmpIsLive={cmpIsLive}
                />
              ) : section === "regression" ? (
                <RegressionSection entry={entry} defaults={data?.defaults} controls={fitControls} cmpInr={cmpInr} cmpIsLive={cmpIsLive} />
              ) : (
                <ValuationModelSection
                  slug={slug}
                  entry={entry}
                  defaults={data?.defaults}
                  inputs={inputs}
                  cmpInr={cmpInr}
                  cmpIsLive={cmpIsLive}
                  amcOptions={amcOptions}
                  onSlugChange={setSlug}
                  fitRange={fitControls.range}
                />
              )}
            </div>
          )}
        </div>
        </div>
      </div>
    </div>
    </>
  );
}
