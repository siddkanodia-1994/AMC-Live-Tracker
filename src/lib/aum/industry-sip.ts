import type { MonthlyFlowPoint } from "./industry-flows";

// AMFI's monthly industry SIP, as AMC Analytics' Industry SIP tab and the
// SIP & Score cards need it: plain month keys ("2026-09"), fiscal-quarter
// sums (Indian FY, Q1 = Apr–Jun) and the period ledger. Pure, so it runs
// on the client from /api/industry-monthly-flows.

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export type SipByMonth = Map<string, number>;

/** "2026-09-30" → "2026-09" */
export function monthKey(monthEndDate: string): string {
  return monthEndDate.slice(0, 7);
}

export function sipByMonth(points: readonly MonthlyFlowPoint[]): SipByMonth {
  return new Map(points.map((p) => [monthKey(p.monthEndDate), p.sipContributionsCr]));
}

export function shiftMonth(key: string, n: number): string {
  const [y, m] = key.split("-").map(Number);
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
}

export function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

/** "2026-09" → "Sep 26" */
export function monthShortLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return `${MONTH_NAMES[m - 1].slice(0, 3)} ${String(y).slice(-2)}`;
}

export interface FiscalQuarter {
  fy: number;
  q: number;
}

export function fiscalQuarterOf(key: string): FiscalQuarter {
  const [y, m] = key.split("-").map(Number);
  return { fy: m >= 4 ? y + 1 : y, q: m >= 4 ? Math.ceil((m - 3) / 3) : 4 };
}

export function shiftQuarter({ fy, q }: FiscalQuarter, n: number): FiscalQuarter {
  const idx = fy * 4 + (q - 1) + n;
  return { fy: Math.floor(idx / 4), q: (idx % 4) + 1 };
}

export function quarterLabel({ fy, q }: FiscalQuarter): string {
  return `Q${q}FY${String(fy).slice(-2)}`;
}

function quarterMonths({ fy, q }: FiscalQuarter): string[] {
  const first = q === 4 ? `${fy}-01` : `${fy - 1}-${String(q * 3 + 1).padStart(2, "0")}`;
  return [first, shiftMonth(first, 1), shiftMonth(first, 2)];
}

/**
 * A fiscal quarter's SIP: the sum of its reported months, null when none
 * are in — the same rule as the Fortnightly industry quarterly card.
 */
export function quarterSip(byMonth: SipByMonth, quarter: FiscalQuarter): number | null {
  const real = quarterMonths(quarter)
    .map((k) => byMonth.get(k))
    .filter((v): v is number => v !== undefined);
  return real.length === 0 ? null : real.reduce((a, b) => a + b, 0);
}

function sumMonths(byMonth: SipByMonth, from: string, to: string): number | null {
  let sum = 0;
  let any = false;
  for (let k = from; k <= to; k = shiftMonth(k, 1)) {
    const v = byMonth.get(k);
    if (v !== undefined) {
      sum += v;
      any = true;
    }
  }
  return any ? sum : null;
}

/**
 * What the SIP cards' third row (two periods before the anchor) compares
 * against: the period before it and the same period a year earlier, from
 * AMFI. Quarterly: anchor Q2FY27 → row Q4FY26 vs Q3FY26 and Q4FY25.
 * Monthly: anchor September 2026 → row July 2026 vs June 2026 and July 2025.
 */
export function thirdRowQuarterBases(byMonth: SipByMonth, anchor: FiscalQuarter) {
  const row = shiftQuarter(anchor, -2);
  return { prev: quarterSip(byMonth, shiftQuarter(row, -1)), yoy: quarterSip(byMonth, shiftQuarter(row, -4)) };
}

export function thirdRowMonthBases(byMonth: SipByMonth, anchorYear: number, anchorMonth: number) {
  const row = shiftMonth(`${anchorYear}-${String(anchorMonth).padStart(2, "0")}`, -2);
  return { prev: byMonth.get(shiftMonth(row, -1)) ?? null, yoy: byMonth.get(shiftMonth(row, -12)) ?? null };
}

function change(current: number | null, base: number | null): number | null {
  return current !== null && base !== null && base !== 0 ? current / base - 1 : null;
}

export interface IndustrySipRow {
  key: string;
  label: string;
  value: number | null;
  /** QoQ / MoM; undefined where the block has no such column. */
  step?: number | null;
  yoy?: number | null;
  /** A muted reference row (FY to date's same period last year). */
  muted?: boolean;
}

export interface IndustrySipLedger {
  latestMonth: string;
  financialYear: IndustrySipRow[];
  quarter: IndustrySipRow[];
  month: IndustrySipRow[];
}

const LEDGER_FULL_YEARS = 4;
const LEDGER_QUARTERS = 6;
const MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * The Industry SIP tab's period ledger (sums, not averages): FY to date
 * against the same months a year earlier, then full years with YoY; the
 * last 6 quarters with QoQ / YoY; the last `months` months with MoM / YoY.
 */
export function buildIndustrySipLedger(points: readonly MonthlyFlowPoint[], months: number): IndustrySipLedger | null {
  if (points.length === 0) return null;
  const byMonth = sipByMonth(points);
  const keys = [...byMonth.keys()].sort();
  const latest = keys[keys.length - 1];
  const first = keys[0];
  const { fy: latestFy } = fiscalQuarterOf(latest);

  const fyStart = (fy: number) => `${fy - 1}-04`;
  const fyLabel = (fy: number) => `FY${String(fy).slice(-2)}`;
  const ytd = sumMonths(byMonth, fyStart(latestFy), latest);
  const ytdPrev = sumMonths(byMonth, fyStart(latestFy - 1), shiftMonth(latest, -12));
  const fullYear = (fy: number) => (fyStart(fy) < first ? null : sumMonths(byMonth, fyStart(fy), `${fy}-03`));

  const financialYear: IndustrySipRow[] = [];
  const latestMonthNum = Number(latest.slice(5));
  if (latestMonthNum === 3) {
    // The year is complete: no "to date" row.
    financialYear.push({ key: `fy-${latestFy}`, label: fyLabel(latestFy), value: ytd, yoy: change(ytd, ytdPrev) });
  } else {
    financialYear.push({
      key: `fy-${latestFy}-ytd`,
      label: `${fyLabel(latestFy)} YTD (Apr–${MONTH_ABBR[latestMonthNum - 1]})`,
      value: ytd,
      yoy: change(ytd, ytdPrev),
    });
    financialYear.push({ key: `fy-${latestFy - 1}-same`, label: `${fyLabel(latestFy - 1)} same period`, value: ytdPrev, muted: true });
  }
  for (let fy = latestFy - 1; fy >= latestFy - LEDGER_FULL_YEARS; fy--) {
    const v = fullYear(fy);
    if (v === null) break;
    financialYear.push({ key: `fy-${fy}`, label: fyLabel(fy), value: v, yoy: change(v, fullYear(fy - 1)) });
  }

  const quarter: IndustrySipRow[] = [];
  const latestQ = fiscalQuarterOf(latest);
  for (let i = 0; i < LEDGER_QUARTERS; i++) {
    const qq = shiftQuarter(latestQ, -i);
    const v = quarterSip(byMonth, qq);
    if (v === null) break;
    quarter.push({
      key: quarterLabel(qq),
      label: quarterLabel(qq),
      value: v,
      step: change(v, quarterSip(byMonth, shiftQuarter(qq, -1))),
      yoy: change(v, quarterSip(byMonth, shiftQuarter(qq, -4))),
    });
  }

  const month: IndustrySipRow[] = [];
  for (let i = 0; i < Math.min(months, keys.length); i++) {
    const k = shiftMonth(latest, -i);
    const v = byMonth.get(k) ?? null;
    month.push({
      key: k,
      label: monthLabel(k),
      value: v,
      step: change(v, byMonth.get(shiftMonth(k, -1)) ?? null),
      yoy: change(v, byMonth.get(shiftMonth(k, -12)) ?? null),
    });
  }

  return { latestMonth: latest, financialYear, quarter, month };
}

// ── Trend chart series (AMC Analytics' Industry SIP graph, weekly report) ──

export interface IndustrySipSeriesPoint {
  key: string;
  value: number;
  yoyPct: number | null;
}

// YoY comes from the full series (the first month of a 1Y view still needs
// the year before it); a range only trims what's shown and the bands.
export function buildIndustrySipSeries(points: readonly Pick<MonthlyFlowPoint, "monthEndDate" | "sipContributionsCr">[]): IndustrySipSeriesPoint[] {
  const byKey = new Map(points.map((p) => [monthKey(p.monthEndDate), p.sipContributionsCr]));
  return [...byKey.keys()].sort().map((key) => {
    const value = byKey.get(key)!;
    const base = byKey.get(shiftMonth(key, -12));
    return { key, value, yoyPct: base ? value / base - 1 : null };
  });
}

// ── Monthly flow trend on an N-month average (Industry SIP / equity net / bulk flows) ──

/** Bulk flows = equity net flows − SIP, worked out here (as the API does) so callers only need the two stored flows. */
export type MonthlyFlowMetric = "sipContributionsCr" | "equityNetFlowsCr" | "equityBulkFlowsCr";
export const MIN_AVG_MONTHS = 1;
export const MAX_AVG_MONTHS = 12;
export const DEFAULT_AVG_MONTHS = 1;
/** Net flows swing month to month: their chart opens on a 3-month average. */
export const DEFAULT_NET_FLOW_AVG_MONTHS = 3;
/** Bulk flows swing even more (and often go negative): also opens on 3 months. */
export const DEFAULT_BULK_FLOW_AVG_MONTHS = 3;

export function clampAvgMonths(n: number): number {
  if (!Number.isFinite(n)) return DEFAULT_AVG_MONTHS;
  return Math.min(MAX_AVG_MONTHS, Math.max(MIN_AVG_MONTHS, Math.round(n)));
}

/**
 * Month key → the average of the `n` months ending at it, only where all `n`
 * months are present (a gap never shortens the window). n = 1 returns the
 * values as they are.
 */
export function rollMonthlyAverages(byKey: ReadonlyMap<string, number>, n: number): Map<string, number> {
  const out = new Map<string, number>();
  for (const key of [...byKey.keys()].sort()) {
    let sum = 0;
    let ok = true;
    for (let i = 0; i < n; i++) {
      const v = byKey.get(shiftMonth(key, -i));
      if (v === undefined) {
        ok = false;
        break;
      }
      sum += v;
    }
    if (ok) out.set(key, sum / n);
  }
  return out;
}

/**
 * The trend chart's monthly series for one AMFI flow: each month's value is
 * the average of the last `avgMonths` months, and YoY compares it with the
 * same average a year earlier. YoY is left out (null) where the year-earlier
 * average isn't positive (net flows can be negative, where a % change means
 * nothing). avgMonths = 1 is the plain monthly series.
 */
export function buildMonthlyFlowSeries(
  points: readonly Pick<MonthlyFlowPoint, "monthEndDate" | "sipContributionsCr" | "equityNetFlowsCr">[],
  metric: MonthlyFlowMetric,
  avgMonths: number
): IndustrySipSeriesPoint[] {
  const valueOf = (p: (typeof points)[number]) =>
    metric === "equityBulkFlowsCr" ? p.equityNetFlowsCr - p.sipContributionsCr : p[metric];
  const byKey = new Map(points.map((p) => [monthKey(p.monthEndDate), valueOf(p)]));
  const avg = rollMonthlyAverages(byKey, clampAvgMonths(avgMonths));
  return [...avg.keys()].sort().map((key) => {
    const value = avg.get(key)!;
    const base = avg.get(shiftMonth(key, -12));
    return { key, value, yoyPct: base !== undefined && base > 0 ? value / base - 1 : null };
  });
}

// Population SD, as the Summary tab's chart.
export function meanSdPopulation(values: number[]): { mean: number; sd: number; n: number } | null {
  if (values.length < 2) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const sd = Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length);
  return { mean, sd, n: values.length };
}
