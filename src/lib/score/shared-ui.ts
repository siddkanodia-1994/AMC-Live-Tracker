// Ported verbatim from tusk-amc-dashboard @ 8eb55f9 (src/lib/shared-ui.ts) -- AMC Score.
// Keep it identical to the source (except tooltipStyle): the figures must match the old site.

import type React from "react";
import type { SnapshotSource } from "./types";

// Restyled (the one change from the source): the AMC Analytics ledger look --
// white, square, hairline border -- instead of the old site's dark tooltip.
export const tooltipStyle: React.CSSProperties = {
  background: "#ffffff",
  border: "1px solid #d9d9d4",
  borderRadius: "0px",
  fontSize: "12px",
  boxShadow: "0 2px 8px rgba(0,0,0,0.12)",
  color: "#16181d",
};

export const CAT_COLORS: Record<string, string> = {
  equity: "#0a84ff",
  debt: "#30d158",
  hybrid: "#ff9f0a",
  solution: "#bf5af2",
  other: "#636366",
};

export function fmt(v: number | null | undefined, decimals = 2): string {
  return v != null ? v.toFixed(decimals) : "—";
}

export function fmtCr(v: number | null | undefined): string {
  if (v == null) return "—";
  const sign = v >= 0 ? "" : "-";
  return `${sign}₹${Math.abs(v).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

export function fmtNum(v: number | null | undefined, decimals = 0): string {
  if (v == null) return "—";
  return v.toLocaleString("en-IN", { maximumFractionDigits: decimals });
}

export function fmtPctSigned(v: number | null | undefined): string {
  if (v == null || !isFinite(v)) return "—";
  const pct = v * 100;
  return `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`;
}

// Snapshot label conventions:
//   weekly_frozen → "❄ 2 May 26"  (pinned Friday — protected from MTD overwrite)
//   monthly       → "Apr 26"       (day=01, finalised whole month)
//   mtd / unknown → "9 May 26 MTD" (current calendar month) OR "9 Apr 26" (past mid-month, edge case)
//
// `source` and `isFrozen` are optional so callers that only have a date string still get a
// reasonable label (back-compat with pages that haven't migrated to the new RPC shape yet).
export function formatSnapshotLabel(
  d: string,
  opts?: { source?: SnapshotSource; isFrozen?: boolean }
): string {
  const dt = new Date(d + "T00:00:00");
  const day = dt.getDate();
  const base = dt.toLocaleDateString("en-IN", { month: "short", year: "2-digit" });
  const frozen = opts?.isFrozen || opts?.source === "weekly_frozen";
  const prefix = frozen ? "❄ " : "";

  // Frozen Fridays always show day; finalised months never show day.
  if (frozen) return `${prefix}${day} ${base}`;
  if (day === 1) return base;

  const now = new Date();
  const isCurrentMonth =
    dt.getFullYear() === now.getFullYear() && dt.getMonth() === now.getMonth();
  return isCurrentMonth ? `${day} ${base} MTD` : `${day} ${base}`;
}
