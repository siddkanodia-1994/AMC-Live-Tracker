import type { ComponentType } from "react";
import { ArrowUpDown, BarChart3, Building2, Calculator, GitCompare, LayoutDashboard, TrendingUp, Trophy } from "lucide-react";
import type { ScoreRoute } from "./score-nav";

// Kept apart from score-section.tsx so the AMC Analytics sidebar can list the
// Score pages without loading the Supabase client before SCORE is opened.
// ── Sidebar (old site's Navigation.tsx: same pages, groups, labels, icons) ──
export type ScoreNavItem = { path: string; label: string; icon: ComponentType<{ className?: string; strokeWidth?: number }>; match: ScoreRoute["page"][] };
export const SCORE_NAV_GROUPS: { heading: string; items: ScoreNavItem[] }[] = [
  {
    heading: "Benchmarking",
    items: [
      { path: "/dashboard", label: "Dashboard", icon: LayoutDashboard, match: ["dashboard"] },
      { path: "/rankings", label: "Scores", icon: Trophy, match: ["rankings"] },
      { path: "/amc", label: "Funds", icon: Building2, match: ["amc", "amc-detail", "category"] },
      { path: "/compare", label: "Compare", icon: GitCompare, match: ["compare"] },
      { path: "/flows", label: "Flows", icon: ArrowUpDown, match: ["flows"] },
    ],
  },
  {
    heading: "Predictors",
    items: [
      { path: "/pat", label: "AMC PAT Predictor", icon: Calculator, match: ["pat"] },
      { path: "/rta", label: "RTA PAT Predictor", icon: TrendingUp, match: ["rta"] },
    ],
  },
  { heading: "Valuations", items: [{ path: "/valuations", label: "PEG Ratio", icon: BarChart3, match: ["valuations"] }] },
];
