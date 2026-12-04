"use client";

import { createContext, useContext, type AnchorHTMLAttributes, type MouseEvent, type ReactNode } from "react";

// AMC Score inside AMC Analytics. The old site's pages are separate routes
// (/dashboard, /amc/hdfc, /category/flexi-cap ...); here they live inside one
// tab, so a "Score path" keeps the old route as state and in the address bar
// (?score=/amc/hdfc), so links can be shared and Back works.

export const SCORE_PARAM = "score";
export const SCORE_HOME = "/dashboard";

export type ScoreRoute =
  | { page: "dashboard" | "rankings" | "amc" | "compare" | "flows" | "pat" | "rta" | "valuations" }
  | { page: "amc-detail"; slug: string }
  | { page: "category"; name: string };

const TOP = new Set(["dashboard", "rankings", "amc", "compare", "flows", "pat", "rta", "valuations"]);

// Old-site path -> route. Anything unknown falls back to the Dashboard, the
// old site's landing page.
export function parseScorePath(path: string | null | undefined): ScoreRoute {
  const parts = (path ?? "").split("?")[0].split("/").filter(Boolean);
  if (parts[0] === "amc" && parts[1]) return { page: "amc-detail", slug: decodeURIComponent(parts[1]) };
  if (parts[0] === "category" && parts[1]) return { page: "category", name: decodeURIComponent(parts[1]) };
  if (parts.length === 1 && TOP.has(parts[0])) return { page: parts[0] as "dashboard" };
  return { page: "dashboard" };
}

export function scoreHref(path: string): string {
  return `?${SCORE_PARAM}=${encodeURIComponent(path)}`;
}

type ScoreNav = { path: string; go: (path: string) => void };

const ScoreNavContext = createContext<ScoreNav | null>(null);

export function ScoreNavProvider({ value, children }: { value: ScoreNav; children: ReactNode }) {
  return <ScoreNavContext.Provider value={value}>{children}</ScoreNavContext.Provider>;
}

export function useScoreNav(): ScoreNav {
  const nav = useContext(ScoreNavContext);
  if (!nav) throw new Error("useScoreNav outside ScoreNavProvider");
  return nav;
}

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & { href: string; children?: ReactNode };

// Drop-in for next/link in the ported pages: same href strings as the old
// site, followed inside the tab. A modified click (new tab/window) keeps the
// browser's own behaviour on the real ?score= URL.
export default function ScoreLink({ href, onClick, children, ...rest }: LinkProps) {
  const { go } = useScoreNav();
  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    go(href);
  };
  return (
    <a href={scoreHref(href)} onClick={handle} {...rest}>
      {children}
    </a>
  );
}
