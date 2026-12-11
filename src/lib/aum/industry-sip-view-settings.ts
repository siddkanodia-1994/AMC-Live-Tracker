import { isRangeOption, type RangeOption } from "./date-range";
import { clampAvgMonths, DEFAULT_AVG_MONTHS, DEFAULT_BULK_FLOW_AVG_MONTHS, DEFAULT_NET_FLOW_AVG_MONTHS } from "./industry-sip";
import { MAX_SIP_SHIFT_MONTHS } from "./industry-sip-overlay";
import { clampAvgDays, DEFAULT_AVG_DAYS } from "./rolling-yoy";

// The Industry SIP tab's trend controls (Chart, Avg days / months, Range,
// Absolute / YoY %, Industry Equity / Total, Compare lines, 30D avg / Daily,
// Monthly / Daily, lead / lag) as the owner saved them (2026-12-11, the
// user's ask): the tab opens on these for every viewer. Pure, so the route
// and the view share one check; the database read and write are in
// industry-sip-view-store.ts.

/** The monthly flow charts on the trend's Chart dropdown. */
export type SipFlowKey = "sip" | "netflow" | "bulk";
/** What the trend chart draws: industry SIP, the AMC's AUM, the industry's AUM, or a flow. */
export type SipTrendBasis = "sip" | "aum" | "ind" | SipFlowKey;

const BASES: readonly SipTrendBasis[] = ["sip", "aum", "ind", "netflow", "bulk"];

export interface IndustrySipViewSettings {
  basis: SipTrendBasis;
  indKind: "equity" | "total";
  mode: "abs" | "yoy";
  /** null: follow the Ratio / Regression period, as before anything was saved. */
  range: RangeOption | null;
  avgDays: number;
  avgMonths: Record<SipFlowKey, number>;
  shown: { ratio: boolean; regression: boolean; pe: boolean };
  gpeOn: boolean;
  lineView: "monthly" | "daily";
  aumLineView: "avg" | "daily";
  sipShift: number;
}

/** The view's own opening state, used until the owner saves one. */
export const DEFAULT_INDUSTRY_SIP_VIEW_SETTINGS: IndustrySipViewSettings = {
  basis: "sip",
  indKind: "equity",
  mode: "yoy",
  range: null,
  avgDays: DEFAULT_AVG_DAYS,
  avgMonths: { sip: DEFAULT_AVG_MONTHS, netflow: DEFAULT_NET_FLOW_AVG_MONTHS, bulk: DEFAULT_BULK_FLOW_AVG_MONTHS },
  shown: { ratio: false, regression: false, pe: true },
  gpeOn: true,
  lineView: "monthly",
  aumLineView: "avg",
  sipShift: 0,
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const oneOf = <T extends string>(v: unknown, opts: readonly T[]): v is T => typeof v === "string" && (opts as readonly string[]).includes(v);
const wholeIn = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;

/**
 * A request body checked field by field: the settings, or the first problem.
 * Every field is required, so a bad save is refused rather than half-applied.
 */
export function parseIndustrySipViewSettings(body: unknown): { ok: true; value: IndustrySipViewSettings } | { ok: false; error: string } {
  if (!isObj(body)) return { ok: false, error: "body must be a JSON object" };
  const { basis, indKind, mode, range, avgDays, avgMonths, shown, gpeOn, lineView, aumLineView, sipShift } = body;
  if (!oneOf(basis, BASES)) return { ok: false, error: `basis must be one of ${BASES.join(", ")}` };
  if (!oneOf(indKind, ["equity", "total"] as const)) return { ok: false, error: 'indKind must be "equity" or "total"' };
  if (!oneOf(mode, ["abs", "yoy"] as const)) return { ok: false, error: 'mode must be "abs" or "yoy"' };
  if (range !== null && !isRangeOption(range)) return { ok: false, error: "range must be null, a range option or from:YYYY-MM-DD" };
  if (!wholeIn(avgDays, 1, 365) || clampAvgDays(avgDays) !== avgDays) return { ok: false, error: "avgDays must be a whole number of days from 1 to 365" };
  if (!isObj(avgMonths) || !(["sip", "netflow", "bulk"] as const).every((k) => wholeIn(avgMonths[k], 1, 12) && clampAvgMonths(avgMonths[k] as number) === avgMonths[k]))
    return { ok: false, error: "avgMonths must give sip, netflow and bulk each a whole number of months from 1 to 12" };
  if (!isObj(shown) || !(["ratio", "regression", "pe"] as const).every((k) => typeof shown[k] === "boolean"))
    return { ok: false, error: "shown must give ratio, regression and pe each true or false" };
  if (typeof gpeOn !== "boolean") return { ok: false, error: "gpeOn must be true or false" };
  if (!oneOf(lineView, ["monthly", "daily"] as const)) return { ok: false, error: 'lineView must be "monthly" or "daily"' };
  if (!oneOf(aumLineView, ["avg", "daily"] as const)) return { ok: false, error: 'aumLineView must be "avg" or "daily"' };
  if (!wholeIn(sipShift, -MAX_SIP_SHIFT_MONTHS, MAX_SIP_SHIFT_MONTHS))
    return { ok: false, error: `sipShift must be a whole number of months from -${MAX_SIP_SHIFT_MONTHS} to ${MAX_SIP_SHIFT_MONTHS}` };
  return {
    ok: true,
    value: {
      basis,
      indKind,
      mode,
      range: range as RangeOption | null,
      avgDays,
      avgMonths: { sip: avgMonths.sip as number, netflow: avgMonths.netflow as number, bulk: avgMonths.bulk as number },
      shown: { ratio: shown.ratio as boolean, regression: shown.regression as boolean, pe: shown.pe as boolean },
      gpeOn,
      lineView,
      aumLineView,
      sipShift,
    },
  };
}

/** A stored row read back: the saved settings, or the defaults when it's missing or stale. */
export function readIndustrySipViewSettings(stored: unknown): IndustrySipViewSettings {
  const parsed = parseIndustrySipViewSettings(stored);
  return parsed.ok ? parsed.value : DEFAULT_INDUSTRY_SIP_VIEW_SETTINGS;
}
