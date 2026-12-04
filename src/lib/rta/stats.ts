// Pure maths + formatting helpers shared by every analytics section.

export type Range = "3M" | "6M" | "1Y" | "2Y" | "3Y" | "Jan-23" | "All";
export const RANGES: Range[] = ["3M", "6M", "1Y", "2Y", "3Y", "Jan-23", "All"];
export const RANGE_LABEL: Record<Range, string> = { "3M": "3M", "6M": "6M", "1Y": "1Y", "2Y": "2Y", "3Y": "3Y", "Jan-23": "Since Jan-23", All: "All" };
const RANGE_MONTHS: Record<Range, number | null> = { "3M": 3, "6M": 6, "1Y": 12, "2Y": 24, "3Y": 36, "Jan-23": null, All: null };
// "Jan-23": a fixed start (KFintech listed 29 Dec 2022), so CAMS and KFintech cover the same window
const RANGE_FROM: Partial<Record<Range, string>> = { "Jan-23": "2023-01-01" };

export function rangeStart(last: string, range: Range): string | null {
  if (RANGE_FROM[range]) return RANGE_FROM[range]!;
  const m = RANGE_MONTHS[range];
  if (m == null) return null;
  const d = new Date(last + "T00:00:00Z");
  d.setUTCMonth(d.getUTCMonth() - m);
  return d.toISOString().slice(0, 10);
}

export function mean(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

export function sd(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
}

/** Trailing moving average; entries before the window fills are null. */
export function movingAvg(xs: number[], n: number): (number | null)[] {
  const out: (number | null)[] = [];
  let sum = 0;
  for (let i = 0; i < xs.length; i++) {
    sum += xs[i];
    if (i >= n) sum -= xs[i - n];
    out.push(i >= n - 1 ? sum / n : null);
  }
  return out;
}

export function corr(x: number[], y: number[]): number {
  const mx = mean(x), my = mean(y);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < x.length; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
  }
  return sxy / Math.sqrt(sxx * syy);
}

export function pctChanges(xs: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < xs.length; i++) out.push(xs[i] / xs[i - 1] - 1);
  return out;
}

export interface Ols {
  a: number; // intercept
  b: number; // slope
  resid: number[];
  r: number;
  r2: number;
}

export function ols(x: number[], y: number[]): Ols {
  const mx = mean(x), my = mean(y);
  let sxy = 0, sxx = 0;
  for (let i = 0; i < x.length; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
  }
  const b = sxy / sxx;
  const a = my - b * mx;
  const resid = y.map((yi, i) => yi - (a + b * x[i]));
  const r = corr(x, y);
  return { a, b, resid, r, r2: r * r };
}

/** Newey–West HAC t-stat of the OLS slope (Bartlett kernel). */
export function neweyWestT(x: number[], fit: Ols, lags: number): number {
  const n = x.length;
  const mx = mean(x);
  const xd = x.map((v) => v - mx);
  const sxx = xd.reduce((a, v) => a + v * v, 0);
  const u = xd.map((v, i) => v * fit.resid[i]);
  let s = u.reduce((a, v) => a + v * v, 0);
  for (let l = 1; l <= lags; l++) {
    const w = 1 - l / (lags + 1);
    let g = 0;
    for (let t = l; t < n; t++) g += u[t] * u[t - l];
    s += 2 * w * g;
  }
  const se = Math.sqrt(s) / sxx;
  return fit.b / se;
}

export function nwLags(n: number): number {
  return Math.floor(4 * Math.pow(n / 100, 2 / 9));
}

export function durbinWatson(resid: number[]): number {
  let num = 0, den = 0;
  for (let i = 0; i < resid.length; i++) {
    den += resid[i] ** 2;
    if (i > 0) num += (resid[i] - resid[i - 1]) ** 2;
  }
  return num / den;
}

// ---------- formatting ----------

export function inr(x: number | null | undefined, dp = 0): string {
  if (x == null || !isFinite(x)) return "—";
  return x.toLocaleString("en-IN", { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

export function pct(x: number | null | undefined, dp = 1): string {
  if (x == null || !isFinite(x)) return "—";
  return `${(x * 100).toFixed(dp)}%`;
}

export function signed(x: number, dp = 2): string {
  const s = x.toFixed(dp);
  return x < 0 ? s.replace("-", "−") : s;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec"];
const MONTHS_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function parseD(d: string): Date {
  return new Date(d + "T00:00:00Z");
}

/** "17 Nov 2026" */
export function fmtLong(d: string): string {
  const x = parseD(d);
  return `${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]} ${x.getUTCFullYear()}`;
}

/** "Tue, 17 Nov, 2026" */
export function fmtDow(d: string): string {
  const x = parseD(d);
  return `${DOW[x.getUTCDay()]}, ${x.getUTCDate()} ${MONTHS[x.getUTCMonth()].slice(0, 3)}, ${x.getUTCFullYear()}`;
}

/** "17-Nov-23" */
export function fmtShort(d: string): string {
  const x = parseD(d);
  return `${String(x.getUTCDate()).padStart(2, "0")}-${MONTHS[x.getUTCMonth()].slice(0, 3)}-${String(x.getUTCFullYear()).slice(2)}`;
}

/** Axis tick "Jan-24" */
export function fmtMonYY(d: string): string {
  const x = parseD(d);
  return `${MONTHS[x.getUTCMonth()].slice(0, 3)}-${String(x.getUTCFullYear()).slice(2)}`;
}

export function monthFull(m: number): string {
  return MONTHS_FULL[m];
}

/** Indian fiscal year number: Apr 2026–Mar 2027 → 2027 */
export function fy(d: string): number {
  const x = parseD(d);
  return x.getUTCMonth() >= 3 ? x.getUTCFullYear() + 1 : x.getUTCFullYear();
}

/** Fiscal quarter 1..4 */
export function fq(d: string): number {
  const m = parseD(d).getUTCMonth();
  return Math.floor(((m + 9) % 12) / 3) + 1;
}

export function dow(d: string): number {
  return parseD(d).getUTCDay();
}
