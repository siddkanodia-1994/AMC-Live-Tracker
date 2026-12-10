// AMFI month-end net AUM by category, the anchors of the AUM Summary
// Industry tab's daily industry AUM (industry_amfi_month_aum). The parser is
// a port of the RTA tracker's scripts/build_amfi_anchors.py (Saket's, run on
// every AMFI Monthly Report since Apr 2022): per month, from the "Net Assets
// Under Management as on <month-end>" column (₹ Cr), open + close-ended +
// interval schemes:
//   debt      = Income/Debt oriented schemes, incl. liquid and overnight funds
//   equity    = Growth/Equity oriented schemes (incl. closed-end ELSS)
//   hybrid    = Hybrid schemes
//   solution  = Solution oriented + Life cycle funds
//   others    = Index funds, ETFs (incl. gold / silver), fund of funds investing overseas
//   total     = AMFI Grand Total (domestic fund of funds are excluded, as AMFI does)
// The five categories must add up to the Grand Total (to ₹1 Cr) or the
// month is refused. Pure apart from runIndustryAmfiAumIngestion's injected
// fetch / store calls, so it's testable without a DB.

import { monthlyReportUrl, readReportRows, shiftTarget, type TargetMonth } from "./amfi-monthly-flows";

/** /api/industry-amfi-aum: the modelled daily series (₹ Cr). */
export interface IndustryAmfiAumPoint {
  date: string;
  equityCr: number;
  totalCr: number;
  provisional: boolean;
}

export interface IndustryAmfiAumResponse {
  points: IndustryAmfiAumPoint[];
  /** "YYYY-MM": the latest AMFI month stored. */
  lastAmfiMonth: string | null;
  provisionalFrom: string | null;
}

/** Debt-oriented AUM's growth between month-ends (all debt incl. liquid / overnight), as the RTA tracker's default. */
export const INDUSTRY_DEBT_GROWTH_RATE = 0.07;

export const FIRST_AMFI_MONTH = "2022-04"; // the daily series starts after the Apr-22 month-end

const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

export interface AmfiMonthAum {
  /** "YYYY-MM" */
  reportMonth: string;
  equityCr: number;
  hybridCr: number;
  solutionOrientedCr: number;
  othersCr: number;
  debtCr: number;
  liquidCr: number;
  overnightCr: number;
  grandTotalCr: number;
  sourceUrl: string;
}

type Cat = "equity" | "hybrid" | "solution_oriented" | "others" | "debt";

function catOf(label: string): Cat | null {
  const l = label.toLowerCase();
  if (l.includes("debt") || l.includes("income")) return "debt";
  if (l.includes("equity") || l.includes("growth")) return "equity";
  if (l.includes("hybrid")) return "hybrid";
  if (l.includes("solution") || l.includes("life cycle")) return "solution_oriented";
  if (l.includes("other") || l.includes("index") || l.includes("exchange traded") || l.includes("fund of funds")) return "others";
  return null;
}

function num(v: unknown): number | null {
  if (v == null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) && String(v).trim() !== "" ? n : null;
}

const ROMAN_UP = /^(I|II|III|IV|V|VI|VII|VIII|IX|X)$/;
const NET_AUM_HEADER = "Net Assets Under Management as on";

export const monthKey = ({ year, month }: TargetMonth) => `${year}-${String(month).padStart(2, "0")}`;

/** The month's category totals from the Monthly Report sheet (SheetJS header:1 rows). Throws when they don't add up. */
export function parseMonthlyReportCategoryAum(rows: unknown[][], target: TargetMonth, sourceUrl = monthlyReportUrl(target)): AmfiMonthAum {
  const str = (c: unknown) => (c == null ? "" : String(c).trim());
  const hdr = rows.find((r) => r.some((c) => typeof c === "string" && c.includes(NET_AUM_HEADER)));
  if (!hdr) throw new Error(`Monthly Report: "${NET_AUM_HEADER}" column not found`);
  const col = hdr.findIndex((c) => typeof c === "string" && c.trim().startsWith(NET_AUM_HEADER));
  // The header names the month-end; refuse another month's file.
  const named = MONTH_NAMES.findIndex((m) => str(hdr[col]).toLowerCase().includes(m));
  if (named >= 0 && named + 1 !== target.month) {
    throw new Error(`Monthly Report: net AUM column is "${str(hdr[col])}", expected ${MONTH_NAMES[target.month - 1]} ${target.year}`);
  }

  const agg = { equity: 0, hybrid: 0, solution_oriented: 0, others: 0, debt: 0, liquid: 0, overnight: 0 };
  let cat: Cat | null = null;
  let grand: number | null = null;
  let section = "";
  for (const r of rows) {
    const tag = str(r[0]);
    const label = str(r[1]);
    const v = r.length > col ? num(r[col]) : null;
    if (label.toLowerCase().includes("grand total")) {
      grand = v;
      break;
    }
    if (label.toLowerCase().includes("total") || tag.toLowerCase().includes("total")) continue;
    if (tag === "A" || tag === "B" || tag === "C") {
      section = tag;
      cat = null;
      continue;
    }
    if (section === "C" && v != null) {
      // interval schemes: one row per type, labelled by the type itself
      const c = catOf(label);
      if (c) agg[c] += v;
      continue;
    }
    if (ROMAN_UP.test(tag)) {
      cat = catOf(label);
      if (v != null && cat) agg[cat] += v; // interval-scheme rows carry their own figure
      continue;
    }
    // a scheme row: any non-total row with a figure under a category header (AMFI's serial column has typos)
    if (label && v != null && cat) {
      agg[cat] += v;
      if (cat === "debt" && label.toLowerCase().startsWith("liquid")) agg.liquid += v;
      if (cat === "debt" && label.toLowerCase().startsWith("overnight")) agg.overnight += v;
    }
  }
  const parts = agg.equity + agg.hybrid + agg.solution_oriented + agg.others + agg.debt;
  if (grand == null || Math.abs(parts - grand) > 1) {
    throw new Error(`Monthly Report ${monthKey(target)}: categories add to ${parts.toFixed(0)}, Grand Total ${grand ?? "missing"}`);
  }
  const r2 = (x: number) => Math.round(x * 100) / 100;
  return {
    reportMonth: monthKey(target),
    equityCr: r2(agg.equity),
    hybridCr: r2(agg.hybrid),
    solutionOrientedCr: r2(agg.solution_oriented),
    othersCr: r2(agg.others),
    debtCr: r2(agg.debt),
    liquidCr: r2(agg.liquid),
    overnightCr: r2(agg.overnight),
    grandTotalCr: r2(grand),
    sourceUrl,
  };
}

/** A month whose equity or Grand Total moves more than this from the month before is treated as a parse error. */
export const MONTH_SANITY_BAND = 0.25;

export function checkAgainstPrevious(row: AmfiMonthAum, prev: AmfiMonthAum | undefined): void {
  if (!prev) return;
  for (const [name, a, b] of [
    ["equity", row.equityCr, prev.equityCr],
    ["Grand Total", row.grandTotalCr, prev.grandTotalCr],
  ] as const) {
    if (!(b > 0) || Math.abs(a / b - 1) > MONTH_SANITY_BAND) {
      throw new Error(`${row.reportMonth}: ${name} ${a} is more than ${MONTH_SANITY_BAND * 100}% from ${prev.reportMonth}'s ${b}`);
    }
  }
}

/** Every month from FIRST_AMFI_MONTH to `last` (inclusive) not in `have`, oldest first. */
export function missingMonths(have: ReadonlySet<string>, last: TargetMonth): TargetMonth[] {
  const out: TargetMonth[] = [];
  const [fy, fm] = FIRST_AMFI_MONTH.split("-").map(Number);
  for (let t: TargetMonth = { year: fy, month: fm }; monthKey(t) <= monthKey(last); t = shiftTarget(t, 1)) {
    if (!have.has(monthKey(t))) out.push(t);
  }
  return out;
}

/** At most this many AMFI files per cron run (the history is seeded; this only covers gaps). */
export const MAX_MONTHS_PER_RUN = 3;

export interface IndustryAmfiAumIngestionResult {
  status: "written" | "up-to-date" | "not-published";
  summary: string;
  written: string[];
}

interface Deps {
  /** The latest month AMFI could have published (the calendar month before today, IST). */
  target: TargetMonth;
  existing: () => Promise<AmfiMonthAum[]>;
  upsert: (row: AmfiMonthAum) => Promise<void>;
  fetchImpl?: typeof fetch;
  readRows?: (buffer: ArrayBuffer) => unknown[][];
  dryRun?: boolean;
}

const UA = { "User-Agent": "Mozilla/5.0 (compatible; amc-live-aum-tracker/1.0)" };

/**
 * Daily (cron): fetch any stored-month gap up to the target month, oldest
 * first, from AMFI's Monthly Report XLS. A month AMFI hasn't published yet
 * (404) ends the run quietly; a parse or sanity failure throws so the cron
 * step shows as failed in the ops ledger, and nothing is written for it.
 */
export async function runIndustryAmfiAumIngestion(deps: Deps): Promise<IndustryAmfiAumIngestionResult> {
  const doFetch = deps.fetchImpl ?? fetch;
  const existing = await deps.existing();
  const byMonth = new Map(existing.map((r) => [r.reportMonth, r]));
  const todo = missingMonths(new Set(byMonth.keys()), deps.target).slice(0, MAX_MONTHS_PER_RUN);
  if (!todo.length) return { status: "up-to-date", summary: `AMFI month-end AUM stored through ${monthKey(deps.target)}`, written: [] };

  const written: string[] = [];
  for (const t of todo) {
    const url = monthlyReportUrl(t);
    const res = await doFetch(url, { headers: UA, cache: "no-store" });
    if (res.status === 404) {
      const summary = written.length
        ? `${written.join(", ")} written; ${monthKey(t)} Monthly Report not out yet`
        : `${monthKey(t)} Monthly Report not out yet`;
      return { status: written.length ? "written" : "not-published", summary, written };
    }
    if (!res.ok) throw new Error(`Monthly Report ${monthKey(t)} fetch failed: HTTP ${res.status}`);
    const row = parseMonthlyReportCategoryAum((deps.readRows ?? readReportRows)(await res.arrayBuffer()), t, url);
    checkAgainstPrevious(row, byMonth.get(monthKey(shiftTarget(t, -1))));
    if (!deps.dryRun) await deps.upsert(row);
    byMonth.set(row.reportMonth, row);
    written.push(row.reportMonth);
  }
  const last = byMonth.get(written[written.length - 1])!;
  return {
    status: "written",
    summary: `${deps.dryRun ? "[dry run] " : ""}AMFI month-end AUM ${written.join(", ")}: equity ${last.equityCr}, Grand Total ${last.grandTotalCr}`,
    written,
  };
}
