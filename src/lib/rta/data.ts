/**
 * tot = total incl. debt (excl. debt on NIFTY 500 + debt incl. liquid & overnight on the growth rate)  — default
 * ehs = equity + hybrid + solution-oriented (NIFTY 500 method)
 * eq  = equity only (NIFTY 500 method)
 */
export type Basis = "tot" | "ehs" | "eq";
/**
 * The basis chosen on screen. "amc" = this RTA's own equity AUM, AMC-wise (sum of the AMCs it services, from the
 * AMC tracker's history; see lib/amcHistory.ts). Only the price-vs-AUM sections (Ratio, Regression, Valuation's
 * Ratio / Best fit, Industry SIP's Ratio) use it; the industry-share sections keep the last Total / Equity choice.
 */
export type ViewBasis = Basis | "amc";
export const BASES: ViewBasis[] = ["tot", "eq", "amc"]; // toggle choices (Eq + Hybrid + Sol stays in the data and AUM Summary)
export const industryBasis = (b: ViewBasis): Basis => (b === "amc" ? "eq" : b);

export interface PriceRow {
  d: string;
  c: number;
  mcap: number;
  pe: number | null;
  ps: number | null;
  nifty: number;
}

export interface AumRow {
  d: string;
  tot: number;
  exd: number; // excl. debt (equity + hybrid + solution + others)
  ehs: number; // equity + hybrid + solution-oriented
  eq: number; // equity only
  debt: number; // debt incl. liquid & overnight funds
  n500: number; // NIFTY 500 close that day
  rep: boolean; // month-end anchor day (actual), otherwise modelled
  prov: boolean; // after the last month-end anchor
}

export interface Dataset {
  company: { key: string; ticker: string; name: string };
  asOf: string;
  prices: PriceRow[];
  aum: AumRow[];
  debtRate: number; // annual debt growth rate used by the model
}

export const BASIS_LABEL: Record<ViewBasis, string> = { tot: "Total", ehs: "Eq + Hybrid + Sol", eq: "Equity", amc: "AMC-wise" };
export const BASIS_UNIT: Record<Basis, string> = { tot: "total AUM", ehs: "equity + hybrid + solution AUM", eq: "equity AUM" };
export const BASIS_TITLE: Record<Basis, string> = {
  tot: "Industry Total AUM (incl. debt)",
  ehs: "Industry Equity + Hybrid + Solution-oriented AUM",
  eq: "Industry Equity AUM",
};

/** Joined daily rows: share price + industry AUM on the same session. */
export interface Joined {
  d: string;
  price: number;
  aum: number;
}

/** Price joined to any daily AUM series (e.g. an RTA's AMC-wise equity AUM). */
export function joinedSeries(ds: Dataset, pts: { d: string; v: number }[]): Joined[] {
  const px = new Map(ds.prices.map((p) => [p.d, p.c]));
  return pts.filter((a) => px.has(a.d)).map((a) => ({ d: a.d, price: px.get(a.d)!, aum: a.v }));
}

export function joined(ds: Dataset, basis: Basis): Joined[] {
  const px = new Map(ds.prices.map((p) => [p.d, p.c]));
  return ds.aum
    .filter((a) => px.has(a.d))
    .map((a) => ({ d: a.d, price: px.get(a.d)!, aum: a[basis] }));
}
