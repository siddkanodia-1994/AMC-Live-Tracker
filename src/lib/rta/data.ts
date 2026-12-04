/**
 * tot = total incl. debt (excl. debt on NIFTY 500 + debt core on the growth rate)  — default
 * ehs = equity + hybrid + solution-oriented (NIFTY 500 method)
 * eq  = equity only (NIFTY 500 method)
 */
export type Basis = "tot" | "ehs" | "eq";
export const BASES: Basis[] = ["tot", "eq"]; // toggle choices (Eq + Hybrid + Sol stays in the data and AUM Summary)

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
  debt: number; // debt core (excl. liquid & overnight)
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

export const BASIS_LABEL: Record<Basis, string> = { tot: "Total", ehs: "Eq + Hybrid + Sol", eq: "Equity" };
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

export function joined(ds: Dataset, basis: Basis): Joined[] {
  const px = new Map(ds.prices.map((p) => [p.d, p.c]));
  return ds.aum
    .filter((a) => px.has(a.d))
    .map((a) => ({ d: a.d, price: px.get(a.d)!, aum: a[basis] }));
}
