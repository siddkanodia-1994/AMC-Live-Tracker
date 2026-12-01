// Shared trailing-date-range selector logic used by AumTrendChart and the
// Stock Correlation table -- kept in one place so "2 years" resolves to the
// exact same cutoff date wherever it's selected, rather than two components
// each rolling their own slightly-different definition.
// 3M was dropped and 4Y added on 2026-11-30 (the user's call, every tab).
export type PresetRange = "6m" | "1y" | "2y" | "3y" | "4y" | "all";
/**
 * A period from a chosen start date to the latest data (the "From date"
 * button, added 2026-12-01): "from:2023-01-02". Series that start later
 * (an AMC listed after that date) simply start at their own first day.
 */
export type FromRange = `from:${string}`;
export type RangeOption = PresetRange | FromRange;

export const RANGE_OPTIONS: { value: PresetRange; label: string; months: number | null }[] = [
  { value: "6m", label: "6M", months: 6 },
  { value: "1y", label: "1Y", months: 12 },
  { value: "2y", label: "2Y", months: 24 },
  { value: "3y", label: "3Y", months: 36 },
  { value: "4y", label: "4Y", months: 48 },
  { value: "all", label: "All", months: null },
];

const FROM_RE = /^from:(\d{4}-\d{2}-\d{2})$/;
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A real calendar date written YYYY-MM-DD (rejects 2023-02-30). */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

export function fromRange(date: string): FromRange {
  return `from:${date}`;
}

/** The start date of a "From date" period, else null. */
export function fromRangeDate(range: RangeOption): string | null {
  const m = FROM_RE.exec(range);
  return m && isIsoDate(m[1]) ? m[1] : null;
}

export function isFromRange(range: RangeOption): range is FromRange {
  return fromRangeDate(range) !== null;
}

/** A preset (6M … All) or a "From date" period with a real date (saved settings, API bodies). */
export function isRangeOption(value: unknown): value is RangeOption {
  if (typeof value !== "string") return false;
  return RANGE_OPTIONS.some((o) => o.value === value) || fromRangeDate(value as RangeOption) !== null;
}

/** "2 Jan 2023". */
export function formatLongDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${d} ${MONTH_NAMES[m - 1]} ${y}`;
}

/** Years between two YYYY-MM-DD dates (days ÷ 365.25), as the All button counts them. */
export function yearsBetween(from: string, to: string): number {
  return (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 / 365.25;
}

/** "3Y", "All", or "From 2 Jan 2023". */
export function rangeLabel(range: RangeOption): string {
  const from = fromRangeDate(range);
  if (from) return `From ${formatLongDate(from)}`;
  return RANGE_OPTIONS.find((o) => o.value === range)?.label ?? range;
}

/** A preset's length in months; null for All and for a "From date" period. */
export function rangeMonths(range: RangeOption): number | null {
  return RANGE_OPTIONS.find((o) => o.value === range)?.months ?? null;
}

// Pure year/month arithmetic, not JS Date month-rollover (`setUTCMonth`
// silently overflows into the next month when the source day doesn't exist
// in the target month -- e.g. Oct 31 minus 1 month landed back on Oct 1
// instead of Sep 30). Clamps the day to the target month's real last day.
export function subtractMonths(dateStr: string, months: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const totalMonths = y * 12 + (m - 1) - months;
  const newY = Math.floor(totalMonths / 12);
  const newM0 = ((totalMonths % 12) + 12) % 12;
  const lastDayOfNewMonth = new Date(Date.UTC(newY, newM0 + 1, 0)).getUTCDate();
  const newD = Math.min(d, lastDayOfNewMonth);
  return `${newY}-${String(newM0 + 1).padStart(2, "0")}-${String(newD).padStart(2, "0")}`;
}

// The cutoff date `filterByRange` would use for this exact series, measured
// back from ITS OWN latest date -- exposed separately so a caller with two
// (or more) related series that don't necessarily share the same latest
// date (e.g. an AMC's AUM history vs. its share-price history, which can be
// a day or two out of sync) can derive ONE canonical cutoff from whichever
// series they treat as the reference, then apply it to all of them via
// filterByCutoff -- otherwise each series would independently pick a
// slightly different start date and produce subtly different stats for
// what's supposed to be "the same 3-year window". Returns null for "all"
// (no cutoff) or an empty series. A "From date" period's cutoff is its date
// (a series that starts later keeps all of its own days).
export function computeRangeCutoffDate(points: { date: string }[], range: RangeOption): string | null {
  if (points.length === 0) return null;
  const from = fromRangeDate(range);
  if (from) return from;
  const option = RANGE_OPTIONS.find((o) => o.value === range);
  if (!option || option.months === null) return null;
  return subtractMonths(points[points.length - 1].date, option.months);
}

// Trims `points` to the trailing window implied by `range`, measured back
// from the series' OWN latest date (not `new Date()`) so behavior stays
// deterministic. "all" is a no-op. Use filterByCutoff instead when multiple
// series need to share exactly one cutoff rather than each deriving its own.
export function filterByRange<T extends { date: string }>(points: T[], range: RangeOption): T[] {
  return filterByCutoff(points, computeRangeCutoffDate(points, range));
}

export function filterByCutoff<T extends { date: string }>(points: T[], cutoffDate: string | null): T[] {
  return cutoffDate ? points.filter((p) => p.date >= cutoffDate) : points;
}

/**
 * A range's cutoff when it may not reach back past `allFrom` (AMC Analytics:
 * the start of the Ratio / Regression history). All, and any period longer
 * than that history, start at `allFrom` (`capped`); otherwise the range's own
 * cutoff from the series' latest date. Without `allFrom` it is the plain
 * cutoff. The PE / Mcap-Sales charts and the Target Price bands share it.
 */
export function cappedRangeCutoff(points: { date: string }[], range: RangeOption, allFrom: string | null | undefined): { cutoff: string | null; capped: boolean } {
  const own = range === "all" ? null : computeRangeCutoffDate(points, range);
  const capped = allFrom != null && (own === null || own < allFrom);
  return { cutoff: capped ? (allFrom as string) : own, capped };
}
