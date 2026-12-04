"use client";

import "./score.css";
import { Component, useEffect, useRef, useState, type ErrorInfo, type ReactNode } from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import { createSupabaseBrowser, scoreConfig } from "@/lib/score/client";
import { safeQuery } from "@/lib/score/supabase-query";
import type { ScoreCmpPrices } from "./pages/valuations";
import type { ScoreRoute } from "./score-nav";
import { ScoreChartThemeIcon, useScoreChartTheme } from "./score-chart-theme";

// ── Pages: each loads only when opened, so AMC Analytics' own sections never fetch Score data ──
const loading = () => <p className="aa-note">Loading…</p>;
const DashboardPage = dynamic(() => import("./pages/dashboard"), { loading });
const RankingsPage = dynamic(() => import("./pages/rankings"), { loading });
const AmcListPage = dynamic(() => import("./pages/amc"), { loading });
const AmcDetailPage = dynamic(() => import("./pages/amc-detail"), { loading });
const CategoryPage = dynamic(() => import("./pages/category"), { loading });
const ComparePage = dynamic(() => import("./pages/compare"), { loading });
const FlowsPage = dynamic(() => import("./pages/flows"), { loading });
const PatPage = dynamic(() => import("./pages/pat"), { loading });
const RtaPage = dynamic(() => import("./pages/rta"), { loading });
const ValuationsPage = dynamic(() => import("./pages/valuations"), { loading });

class ScoreErrorBoundary extends Component<{ resetKey: string; children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[amc-score]", error, info.componentStack);
  }
  componentDidUpdate(prev: { resetKey: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }
  render() {
    if (this.state.error) return <p className="aa-note">This AMC Score page could not load: {this.state.error.message}</p>;
    return this.props.children;
  }
}

export function ScorePage({ route, routeKey, cmp }: { route: ScoreRoute; routeKey: string; cmp: { prices?: ScoreCmpPrices; source: string | null } }) {
  const cfg = scoreConfig();
  if (!cfg.ok) {
    return (
      <p className="aa-note">
        AMC Score is not connected in this deployment ({cfg.reason}). The old site, tusk-amc-dashboard.vercel.app, still works.
      </p>
    );
  }
  let page: ReactNode;
  switch (route.page) {
    case "rankings": page = <RankingsPage />; break;
    case "amc": page = <AmcListPage />; break;
    case "amc-detail": page = <AmcDetailPage key={route.slug} slug={route.slug} />; break;
    case "category": page = <CategoryPage key={route.name} name={route.name} />; break;
    case "compare": page = <ComparePage />; break;
    case "flows": page = <FlowsPage />; break;
    case "pat": page = <PatPage />; break;
    case "rta": page = <RtaPage />; break;
    case "valuations": page = <ValuationsPage prices={cmp.prices} priceSourceLabel={cmp.source} />; break;
    default: page = <DashboardPage />;
  }
  return (
    <ScoreErrorBoundary resetKey={routeKey}>
      <ScoreFrame>{page}</ScoreFrame>
    </ScoreErrorBoundary>
  );
}

// The .sc wrapper carries the SCORE charts' own Dark / Light choice (score.css
// keys the chart colours off data-charts), switched by a small sun / moon icon
// put in the corner of every chart card, without touching the page files.
function ScoreFrame({ children }: { children: ReactNode }) {
  const theme = useScoreChartTheme();
  const ref = useRef<HTMLDivElement>(null);
  const [cards, setCards] = useState<HTMLElement[]>([]);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const scan = () => {
      const found = [...root.querySelectorAll<HTMLElement>(".recharts-responsive-container")]
        .map((c) => c.closest<HTMLElement>(".card, .glass"))
        .filter((c, i, a): c is HTMLElement => !!c && a.indexOf(c) === i);
      setCards((prev) => (prev.length === found.length && prev.every((c, i) => c === found[i]) ? prev : found));
    };
    scan();
    const mo = new MutationObserver(scan);
    mo.observe(root, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, []);
  return (
    <div className="sc" data-charts={theme} ref={ref}>
      {children}
      {cards.map((c, i) => createPortal(<ScoreChartThemeIcon />, c, `theme-icon-${i}`))}
    </div>
  );
}

// ── Strip: what Score is about, in place of the listed-AMC price strip (option A) ──
type Headline = { date: string; count: number; top: { name: string; score: number } | null; avg: number | null };

function fmtStripDate(d: string): string {
  const dt = new Date(d + "T00:00:00");
  return `${dt.getDate()} ${dt.toLocaleDateString("en-IN", { month: "short", year: "numeric" })}`;
}

// The Dashboard's own Overall / month figures: active AMCs scored on the
// latest cut, their average and the top one (same rule as its KPI tiles).
let headlineCache: Promise<Headline | null> | null = null;

async function loadHeadline(): Promise<Headline | null> {
  const supabase = createSupabaseBrowser();
  const latest = await safeQuery<{ snapshot_date: string }>(
    supabase.from("amc_scores").select("snapshot_date").is("parent_category", null).order("snapshot_date", { ascending: false }).limit(1),
    [],
    "strip:latest",
  );
  const date = latest[0]?.snapshot_date;
  if (!date) return null;
  const [amcs, rows] = await Promise.all([
    safeQuery<{ id: string; name: string; display_name: string | null }>(
      supabase.from("amcs").select("id, name, display_name").eq("is_active", true).order("name"),
      [],
      "strip:amcs",
    ),
    safeQuery<{ amc_id: string; amc_weighted_score: number | null }>(
      supabase.from("amc_scores").select("amc_id, amc_weighted_score").is("parent_category", null).eq("snapshot_date", date),
      [],
      "strip:scores",
    ),
  ]);
  const byId = new Map(rows.map((r) => [r.amc_id, r.amc_weighted_score]));
  const scored = amcs
    .map((a) => ({ name: a.display_name || a.name, score: byId.get(a.id) ?? null }))
    .filter((r): r is { name: string; score: number } => r.score != null);
  // First highest in name order, as the Dashboard's sorted scorecard puts it.
  const top = scored.reduce<{ name: string; score: number } | null>((b, r) => (!b || r.score > b.score ? r : b), null);
  const avg = scored.length ? scored.reduce((s, r) => s + r.score, 0) / scored.length : null;
  return { date, count: scored.length, top, avg };
}

// Once per page visit: re-opening SCORE reuses the same answer.
function useScoreHeadline(): Headline | null {
  const [headline, setHeadline] = useState<Headline | null>(null);
  useEffect(() => {
    if (!scoreConfig().ok) return;
    let cancelled = false;
    headlineCache ??= loadHeadline().catch(() => {
      headlineCache = null;
      return null;
    });
    headlineCache.then((h) => {
      if (!cancelled) setHeadline(h);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return headline;
}

export function ScoreStrip() {
  const h = useScoreHeadline();
  return (
    <>
      <span className="aa-strip-label">AMC Score · updated through</span>
      {h && (
        <>
          <span className="aa-chip">
            <span className="aa-chip-key">SCORE</span>
            <span className="aa-chip-val">{fmtStripDate(h.date)}</span>
            <span className="aa-chip-note">{h.count} AMCs · fortnightly</span>
          </span>
          {h.top && (
            <span className="aa-chip">
              <span className="aa-chip-key">TOP</span>
              <span className="aa-chip-val">
                {h.top.name} {h.top.score.toFixed(2)}
              </span>
            </span>
          )}
          {h.avg != null && (
            <span className="aa-chip">
              <span className="aa-chip-key">AVG</span>
              <span className="aa-chip-val">{h.avg.toFixed(2)}</span>
            </span>
          )}
        </>
      )}
    </>
  );
}
