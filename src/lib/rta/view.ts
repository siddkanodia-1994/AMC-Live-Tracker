// The dashboard's shared default view (stored in Supabase app_settings.default_view).
// Used by the browser (initial state, Save) and the server (validation before storing).
import { BASES, type ViewBasis } from "./data";
import { CORR_MODES, DEFAULT_FIT, type FitSettings } from "./fit";
import { RANGES } from "./stats";

export const SECTIONS = ["summary", "sip", "predictor", "share", "yields", "ratio", "regression", "valuation", "quarters", "amcs", "amcaum", "notes"] as const;
export const COMPANIES = ["CAMS", "KFINTECH"] as const;
export type CompanyKey = (typeof COMPANIES)[number];
export type Section = (typeof SECTIONS)[number];

export interface DashboardView {
  company: CompanyKey;
  basis: ViewBasis;
  section: Section;
  fit: FitSettings;
}

export interface SavedView extends DashboardView {
  savedAt: string | null; // ISO time of the last Save, null = built-in default
}

export const BUILTIN_VIEW: DashboardView = { company: "CAMS", basis: "tot", section: "summary", fit: DEFAULT_FIT };

/** Strictly validate an untrusted view (from the database or a Save request); null if anything is off. */
export function parseView(v: unknown): DashboardView | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const f = (o.fit ?? {}) as Record<string, unknown>;
  const ma = Number(f.ma);
  const company = o.company === undefined ? "CAMS" : o.company; // views saved before KFin default to CAMS
  if (!COMPANIES.includes(company as CompanyKey)) return null;
  if (!BASES.includes(o.basis as ViewBasis)) return null;
  if (!SECTIONS.includes(o.section as Section)) return null;
  if (!RANGES.includes(f.range as FitSettings["range"])) return null;
  if (!Number.isInteger(ma) || ma < 1 || ma > 250) return null;
  if (typeof f.aumOnly !== "boolean") return null;
  if (!CORR_MODES.some((m) => m.v === f.corr)) return null;
  return {
    company: company as CompanyKey,
    basis: o.basis as ViewBasis,
    section: o.section as Section,
    fit: { range: f.range as FitSettings["range"], ma, aumOnly: f.aumOnly, corr: f.corr as FitSettings["corr"] },
  };
}

export const sameView = (a: DashboardView, b: DashboardView) => JSON.stringify(parseView(a)) === JSON.stringify(parseView(b));

export function describeView(v: DashboardView) {
  const basis = { tot: "Total", ehs: "Eq + Hybrid + Sol", eq: "Equity", amc: "AMC-wise equity" }[v.basis];
  const corr = v.fit.corr === "daily" ? "daily % chg" : "levels";
  return `${v.company} · ${basis} · ${v.fit.range} · ${v.fit.ma}D · ${corr}${v.fit.aumOnly ? "" : " · price avg"}`;
}
