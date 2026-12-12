export function formatCr(valueCr: number, fractionDigits = 2): string {
  return `₹${valueCr.toLocaleString("en-IN", {
    maximumFractionDigits: fractionDigits,
    minimumFractionDigits: fractionDigits,
  })} cr`;
}

export function formatPct(value: number, opts?: { alwaysSign?: boolean }): string {
  const pct = value * 100;
  const sign = opts?.alwaysSign && pct > 0 ? "+" : "";
  return `${sign}${pct.toLocaleString("en-IN", {
    maximumFractionDigits: 2,
    minimumFractionDigits: 2,
  })}%`;
}

export function formatPriceInr(priceInr: number): string {
  return `₹${priceInr.toLocaleString("en-IN", {
    maximumFractionDigits: 2,
    minimumFractionDigits: 2,
  })}`;
}

// Overview table's Nifty 50/Nifty 500 benchmark rows -- an index level is a
// plain point value, not a currency amount, so no ₹ symbol or "cr" suffix.
export function formatIndexLevel(level: number): string {
  return level.toLocaleString("en-IN", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
}

export function formatShares(shares: number): string {
  return shares.toLocaleString("en-IN", { maximumFractionDigits: 0 });
}

export function formatDeltaCr(valueCr: number, fractionDigits = 2): string {
  const sign = valueCr > 0 ? "+" : "";
  return `${sign}${formatCr(valueCr, fractionDigits)}`;
}

export function formatReportPeriodLabel(period: string): string {
  const [year, month] = period.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString("en-IN", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatShortDate(isoDate: string): string {
  return new Date(`${isoDate}T00:00:00Z`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

// Same as formatShortDate, plus the year -- for the one chart (AumTrendChart)
// whose date range can span multiple calendar years, where "9 Jun" alone is
// ambiguous. Every other formatShortDate caller stays on the year-less form.
export function formatShortDateWithYear(isoDate: string): string {
  return new Date(`${isoDate}T00:00:00Z`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatRelativeTime(isoTimestamp: string): string {
  const diffMs = Date.now() - new Date(isoTimestamp).getTime();
  const diffSec = Math.round(diffMs / 1000);
  if (diffSec < 5) return "just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.round(diffHr / 24);
  return `${diffDay}d ago`;
}
