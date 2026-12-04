// Ported verbatim from tusk-amc-dashboard @ 8eb55f9 (src/lib/constants.ts) -- AMC Score.
// Keep it identical to the source: the figures must match the old site.

// Default AMCs to show across all pages
export const DEFAULT_AMC_NAMES = ["Aditya", "Canara", "ICICI", "HDFC", "SBI", "Nippon"];

// Every loaded cut is a finalised, fully-scored snapshot at its true NAV date
// (fortnightly cadence). There is no partial "month-to-date" data, so nothing is
// badged MTD and every cut is immediately visible.
export function isMtdDate(d: string): boolean {
  void d;
  return false;
}

// All snapshots are stable, finalised points — always show the newest cut.
export function isVisibleSnapshot(d: string, frozenDates?: Set<string> | null): boolean {
  void frozenDates;
  return Boolean(d && d.length >= 10);
}

export function getCurrentFYAndQ(): { fy: number; q: number } {
  const now = new Date();
  const m = now.getMonth(); // 0-indexed: Jan=0, Apr=3
  const y = now.getFullYear();
  if (m >= 3 && m <= 5) return { fy: y + 1, q: 1 }; // Apr–Jun
  if (m >= 6 && m <= 8) return { fy: y + 1, q: 2 }; // Jul–Sep
  if (m >= 9 && m <= 11) return { fy: y + 1, q: 3 }; // Oct–Dec
  return { fy: y, q: 4 };                              // Jan–Mar
}

// ── Fortnightly-cadence helpers ──────────────────────────────────────────────
// Data has ~2 scored cuts per month (mid-month + month-end), each at its true NAV
// date, so "last N snapshots" no longer equals "last N months". These window by
// CALENDAR time instead.

// Cutoff (exclusive) N calendar months before `anchor` (yyyy-mm-dd).
export function monthsBefore(anchor: string, months: number): string {
  const d = new Date(anchor + "T00:00:00");
  d.setMonth(d.getMonth() - months);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Subset of sorted-ascending `datesAsc` within the last `months` calendar months
// of the latest date (a true rolling window, cadence-independent).
export function windowedDates(datesAsc: string[], months: number): string[] {
  if (datesAsc.length === 0) return [];
  const cutoff = monthsBefore(datesAsc[datesAsc.length - 1], months);
  return datesAsc.filter((d) => d > cutoff);
}

// Same window but anchored at a specific `asOf` date (for per-point rolling averages).
export function windowedDatesAsOf(datesAsc: string[], asOf: string, months: number): string[] {
  const cutoff = monthsBefore(asOf, months);
  return datesAsc.filter((d) => d > cutoff && d <= asOf);
}

// Compact day-aware label so the two cuts in a month are distinguishable, e.g. "30 Jun 26".
export function fmtDayLabel(d: string): string {
  if (!d || d.length < 10) return d;
  const dt = new Date(d + "T00:00:00");
  return `${dt.getDate()} ${dt.toLocaleDateString("en-IN", { month: "short", year: "2-digit" })}`;
}

export const DEFAULT_AMC_IDS = [
  "bc2de259-505d-4611-ad75-c568c7cc4b4c", // Aditya Birla Sun Life
  "1cddc7b7-958d-473d-bfac-f8d9841192da", // Canara Robeco
  "ab6e2830-898a-4c2b-8af9-0269d0748264", // ICICI Prudential
  "c569d8de-cb98-4828-b5d6-f19fe841636e", // HDFC Mutual Fund
  "edfea58f-42bc-4f93-b9a7-2dd61b5254a3", // SBI Mutual Fund
  "d4b1f28d-d2a1-4d98-94d5-4e9f6aac4c86", // Nippon India
];
