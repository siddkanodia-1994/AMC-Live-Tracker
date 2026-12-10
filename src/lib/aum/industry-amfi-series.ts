// Browser-safe half of the AUM Summary Industry tab: the API's shape, the
// debt growth rate's bounds and the series build (no xlsx / DB imports).

import type { AmfiMonthAum } from "./industry-amfi-aum";
import { buildAumDaily, type AumAnchor, type IndexClose } from "./industry-amfi-model";

/** /api/industry-amfi-aum: the model's inputs; the browser builds the daily series (so a debt-rate change shows at once). */
export interface IndustryAmfiAumResponse {
  anchors: AumAnchor[];
  /** NIFTY 500 levels, every stored trading day (today's moves with the live poll). */
  closes: IndexClose[];
  /** The owner's saved debt growth rate (fraction). */
  debtRate: number;
}

/** One day of the modelled series, as the Industry tab reads it. */
export interface IndustryAmfiAumPoint {
  date: string;
  equityCr: number;
  totalCr: number;
  provisional: boolean;
}

/** Stored AMFI months → the model's anchor shape. */
export function toModelAnchors(rows: readonly AmfiMonthAum[]): AumAnchor[] {
  return rows.map((a) => ({
    month: a.reportMonth,
    ex_debt: a.equityCr + a.hybridCr + a.solutionOrientedCr + a.othersCr,
    debt: a.debtCr,
    equity: a.equityCr,
    hybrid: a.hybridCr,
    solution_oriented: a.solutionOrientedCr,
  }));
}

/** The Industry tab's daily series at a debt growth rate. */
export function industryPoints(inputs: Pick<IndustryAmfiAumResponse, "anchors" | "closes">, debtRate: number): IndustryAmfiAumPoint[] {
  return buildAumDaily(inputs.anchors, inputs.closes, debtRate).rows.map((r) => ({
    date: r.d,
    equityCr: r.equity,
    totalCr: r.total,
    provisional: r.is_provisional,
  }));
}

/**
 * Debt-oriented AUM's yearly growth between month-ends and after the latest
 * AMFI month (all debt incl. liquid / overnight). 8% = the RTA tracker's live
 * setting (its live numbers only reproduce at 8%; its code default is 7%).
 * The owner can change it on the Industry tab (app_settings
 * industry_debt_growth_rate); a visitor's change stays in their browser.
 */
export const INDUSTRY_DEBT_GROWTH_RATE = 0.08;
export const DEBT_RATE_MIN = 0;
export const DEBT_RATE_MAX = 0.3;
export const isDebtRate = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= DEBT_RATE_MIN && v <= DEBT_RATE_MAX;
