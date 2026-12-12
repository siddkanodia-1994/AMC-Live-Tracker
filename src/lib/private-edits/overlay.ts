// A visitor's own AMC Analytics edits, laid over the owner's shared values.
// Pure (no browser APIs), so the merge rules are unit-tested. The store that
// keeps these in localStorage is ./store.ts.

import type { AmcAnalyticsInputs, AmcAnalyticsNumberField } from "@/lib/aum/amc-analytics-inputs";
import type { SipQuarterValue } from "@/lib/aum/sip-quarterly-matrix";
import type { PeOverrides, PeScenario } from "@/lib/valuation/pe-overrides";
import { snapshotFieldFor, type EstimateKind } from "@/lib/valuation/target-year";
import { isManualFy, isManualQ4Base, withManualFyValue, withManualQ4Base, type ManualFyRow, type ManualQ4Base } from "@/lib/aum/manual-fy-row";
import { isDebtRate } from "@/lib/aum/industry-amfi-series";

/** Every key present is an edit (null = the visitor cleared the cell); an absent key = the owner's value. */
export interface PrivateEdits {
  v: 1;
  /** amcId → field → value (the Valuation / SIP number cells, and FY26–FY28 PAT / revenue). */
  inputs: Record<string, Partial<Record<AmcAnalyticsNumberField, number | null>>>;
  /** amcId → fiscal year → PAT / revenue past FY28. */
  estimates: Record<string, Record<string, { patCr?: number | null; revenueCr?: number | null }>>;
  /** slug → scenario → PE override. */
  pe: Record<string, Partial<Record<PeScenario, number | null>>>;
  /** The Valuation Model's target year. */
  targetFy?: number;
  /** amcId → quarter key ("2026-3") → SIP / Eq AUM % (fraction). */
  sipPct: Record<string, Record<string, number | null>>;
  /** The AUM Summary's manual FY row: fiscal year → slug → AUM (₹ Cr). */
  manualFy?: Record<string, Record<string, number | null>>;
  /** The row above it, that year's Q4: fiscal year → slug → AUM (₹ Cr). */
  manualQ4?: Record<string, Record<string, number | null>>;
  /** The Q4 row's YoY base (vs FY (proj.) or Q4 (proj.)). */
  manualQ4Base?: ManualQ4Base;
  /** The manual FY row's year label (2029 = FY 2029). */
  manualFyYear?: number;
  /** The AUM Summary Industry tab's debt growth rate (fraction). */
  industryDebtRate?: number;
}

export const EMPTY_PRIVATE_EDITS: PrivateEdits = { v: 1, inputs: {}, estimates: {}, pe: {}, sipPct: {} };

const has = (o: object | undefined, k: string) => !!o && Object.prototype.hasOwnProperty.call(o, k);

/** Reads whatever was stored, dropping anything malformed. */
export function parsePrivateEdits(raw: string | null): PrivateEdits {
  if (!raw) return EMPTY_PRIVATE_EDITS;
  try {
    const x = JSON.parse(raw);
    if (!x || x.v !== 1) return EMPTY_PRIVATE_EDITS;
    const obj = (o: unknown) => (o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, never>) : {});
    return {
      v: 1,
      inputs: obj(x.inputs),
      estimates: obj(x.estimates),
      pe: obj(x.pe),
      sipPct: obj(x.sipPct),
      ...(typeof x.targetFy === "number" && Number.isInteger(x.targetFy) ? { targetFy: x.targetFy } : {}),
      ...(x.manualFy && typeof x.manualFy === "object" && !Array.isArray(x.manualFy) ? { manualFy: obj(x.manualFy) } : {}),
      ...(x.manualQ4 && typeof x.manualQ4 === "object" && !Array.isArray(x.manualQ4) ? { manualQ4: obj(x.manualQ4) } : {}),
      ...(isManualQ4Base(x.manualQ4Base) ? { manualQ4Base: x.manualQ4Base } : {}),
      ...(isManualFy(x.manualFyYear) ? { manualFyYear: x.manualFyYear } : {}),
      ...(isDebtRate(x.industryDebtRate) ? { industryDebtRate: x.industryDebtRate } : {}),
    };
  } catch {
    return EMPTY_PRIVATE_EDITS;
  }
}

/** How many cells / choices the visitor has changed. */
export function countPrivateEdits(e: PrivateEdits): number {
  const nested = (m: Record<string, object>) => Object.values(m).reduce((n, o) => n + Object.keys(o).length, 0);
  const estimates = Object.values(e.estimates).reduce((n, years) => n + Object.values(years).reduce((k, y) => k + Object.keys(y).length, 0), 0);
  return (
    nested(e.inputs) +
    estimates +
    nested(e.pe) +
    nested(e.sipPct) +
    nested(e.manualFy ?? {}) +
    nested(e.manualQ4 ?? {}) +
    (e.targetFy !== undefined ? 1 : 0) +
    (e.manualFyYear !== undefined ? 1 : 0) +
    (e.manualQ4Base !== undefined ? 1 : 0) +
    (e.industryDebtRate !== undefined ? 1 : 0)
  );
}

// ── Merges ──

export function overlayInputs(inputs: AmcAnalyticsInputs, e: PrivateEdits): AmcAnalyticsInputs {
  const mine = e.inputs[String(inputs.amcId)];
  const years = e.estimates[String(inputs.amcId)];
  if (!mine && !years) return inputs;
  const estimates = { ...inputs.estimates };
  for (const [fy, v] of Object.entries(years ?? {})) {
    const base = estimates[Number(fy)] ?? { patCr: null, revenueCr: null };
    estimates[Number(fy)] = {
      patCr: has(v, "patCr") ? (v.patCr ?? null) : base.patCr,
      revenueCr: has(v, "revenueCr") ? (v.revenueCr ?? null) : base.revenueCr,
    };
  }
  return { ...inputs, manual: { ...inputs.manual, ...(mine ?? {}) }, estimates };
}

export function overlayPeOverrides(overrides: PeOverrides, e: PrivateEdits): PeOverrides {
  const slugs = Object.keys(e.pe);
  if (!slugs.length) return overrides;
  const out: PeOverrides = { ...overrides };
  for (const slug of slugs) {
    out[slug] = { ...(overrides[slug] ?? { bear: null, base: null, bull: null }), ...e.pe[slug] };
  }
  return out;
}

export function overlayTargetFy(fiscalYear: number, e: PrivateEdits): number {
  return e.targetFy ?? fiscalYear;
}

export function overlaySipPct<T extends { amcId: number; quarters: Record<string, SipQuarterValue> }>(amcs: T[], e: PrivateEdits): T[] {
  if (!Object.keys(e.sipPct).length) return amcs;
  return amcs.map((a) => {
    const mine = e.sipPct[String(a.amcId)];
    if (!mine) return a;
    const quarters = { ...a.quarters };
    for (const [k, v] of Object.entries(mine)) quarters[k] = { sipCr: quarters[k]?.sipCr ?? null, sipEqAumPct: v };
    return { ...a, quarters };
  });
}

export function overlayManualFy(row: ManualFyRow, e: PrivateEdits): ManualFyRow {
  if (e.manualFyYear === undefined && !e.manualFy && !e.manualQ4 && e.manualQ4Base === undefined) return row;
  let out: ManualFyRow = { ...row, fiscalYear: e.manualFyYear ?? row.fiscalYear };
  if (e.manualQ4Base !== undefined) out = withManualQ4Base(out, e.manualQ4Base);
  for (const [fy, bySlug] of Object.entries(e.manualFy ?? {})) {
    for (const [slug, v] of Object.entries(bySlug)) {
      if (v === null || (typeof v === "number" && Number.isFinite(v))) out = withManualFyValue(out, Number(fy), slug, v);
    }
  }
  for (const [fy, bySlug] of Object.entries(e.manualQ4 ?? {})) {
    for (const [slug, v] of Object.entries(bySlug)) {
      if (v === null || (typeof v === "number" && Number.isFinite(v))) out = withManualFyValue(out, Number(fy), slug, v, "q4");
    }
  }
  return out;
}

// ── Edits ──

export function withInput(e: PrivateEdits, amcId: number, field: AmcAnalyticsNumberField, value: number | null): PrivateEdits {
  const k = String(amcId);
  return { ...e, inputs: { ...e.inputs, [k]: { ...e.inputs[k], [field]: value } } };
}

/** PAT / revenue for a year: FY26–FY28 live on the inputs (as on the server), later years in estimates. */
export function withEstimate(e: PrivateEdits, amcId: number, fy: number, kind: EstimateKind, value: number | null): PrivateEdits {
  const field = snapshotFieldFor(kind, fy);
  if (field) return withInput(e, amcId, field, value);
  const k = String(amcId);
  const col = kind === "pat" ? "patCr" : "revenueCr";
  const years = e.estimates[k] ?? {};
  return { ...e, estimates: { ...e.estimates, [k]: { ...years, [String(fy)]: { ...years[String(fy)], [col]: value } } } };
}

export function withPe(e: PrivateEdits, slug: string, scenario: PeScenario, value: number | null): PrivateEdits {
  return { ...e, pe: { ...e.pe, [slug]: { ...e.pe[slug], [scenario]: value } } };
}

export function withTargetFy(e: PrivateEdits, fy: number): PrivateEdits {
  return { ...e, targetFy: fy };
}

export function withManualFy(e: PrivateEdits, fiscalYear: number, slug: string, value: number | null): PrivateEdits {
  const k = String(fiscalYear);
  const all = e.manualFy ?? {};
  return { ...e, manualFy: { ...all, [k]: { ...all[k], [slug]: value } } };
}

export function withManualQ4(e: PrivateEdits, fiscalYear: number, slug: string, value: number | null): PrivateEdits {
  const k = String(fiscalYear);
  const all = e.manualQ4 ?? {};
  return { ...e, manualQ4: { ...all, [k]: { ...all[k], [slug]: value } } };
}

export function withManualQ4BaseEdit(e: PrivateEdits, base: ManualQ4Base): PrivateEdits {
  return { ...e, manualQ4Base: base };
}

export function withManualFyYear(e: PrivateEdits, fiscalYear: number): PrivateEdits {
  return { ...e, manualFyYear: fiscalYear };
}

export function withIndustryDebtRate(e: PrivateEdits, rate: number): PrivateEdits {
  return { ...e, industryDebtRate: rate };
}

export function overlayIndustryDebtRate(rate: number, e: PrivateEdits): number {
  return e.industryDebtRate ?? rate;
}

export function withSipPct(e: PrivateEdits, amcId: number, quarterKey: string, value: number | null): PrivateEdits {
  const k = String(amcId);
  return { ...e, sipPct: { ...e.sipPct, [k]: { ...e.sipPct[k], [quarterKey]: value } } };
}

// ── Lookups and per-cell reset ──

export type PrivateCell =
  | { kind: "input"; amcId: number; field: AmcAnalyticsNumberField }
  | { kind: "estimate"; amcId: number; fy: number; estimate: EstimateKind }
  | { kind: "pe"; slug: string; scenario: PeScenario }
  | { kind: "sipPct"; amcId: number; quarterKey: string }
  | { kind: "targetFy" }
  | { kind: "manualFy"; fiscalYear: number; slug: string }
  | { kind: "manualQ4"; fiscalYear: number; slug: string }
  | { kind: "manualFyYear" }
  | { kind: "manualQ4Base" }
  | { kind: "industryDebtRate" };

function normalise(cell: PrivateCell): PrivateCell {
  if (cell.kind !== "estimate") return cell;
  const field = snapshotFieldFor(cell.estimate, cell.fy);
  return field ? { kind: "input", amcId: cell.amcId, field } : cell;
}

export function isPrivateCell(e: PrivateEdits, cell: PrivateCell): boolean {
  const c = normalise(cell);
  switch (c.kind) {
    case "input":
      return has(e.inputs[String(c.amcId)], c.field);
    case "estimate":
      return has(e.estimates[String(c.amcId)]?.[String(c.fy)], c.estimate === "pat" ? "patCr" : "revenueCr");
    case "pe":
      return has(e.pe[c.slug], c.scenario);
    case "sipPct":
      return has(e.sipPct[String(c.amcId)], c.quarterKey);
    case "targetFy":
      return e.targetFy !== undefined;
    case "manualFy":
      return has(e.manualFy?.[String(c.fiscalYear)], c.slug);
    case "manualQ4":
      return has(e.manualQ4?.[String(c.fiscalYear)], c.slug);
    case "manualFyYear":
      return e.manualFyYear !== undefined;
    case "manualQ4Base":
      return e.manualQ4Base !== undefined;
    case "industryDebtRate":
      return e.industryDebtRate !== undefined;
  }
}

function without<T extends object>(o: T | undefined, k: string): T | undefined {
  if (!o) return o;
  const rest = { ...o } as Record<string, unknown>;
  delete rest[k];
  return Object.keys(rest).length ? (rest as T) : undefined;
}

function setOrDrop<T>(m: Record<string, T>, k: string, v: T | undefined): Record<string, T> {
  const out = { ...m };
  if (v === undefined) delete out[k];
  else out[k] = v;
  return out;
}

/** Drops one edit, so that cell shows the owner's value again. */
export function withoutCell(e: PrivateEdits, cell: PrivateCell): PrivateEdits {
  const c = normalise(cell);
  switch (c.kind) {
    case "input":
      return { ...e, inputs: setOrDrop(e.inputs, String(c.amcId), without(e.inputs[String(c.amcId)], c.field)) };
    case "estimate": {
      const k = String(c.amcId);
      const fy = String(c.fy);
      const years = { ...(e.estimates[k] ?? {}) };
      const year = without(years[fy], c.estimate === "pat" ? "patCr" : "revenueCr");
      if (year) years[fy] = year;
      else delete years[fy];
      return { ...e, estimates: setOrDrop(e.estimates, k, Object.keys(years).length ? years : undefined) };
    }
    case "pe":
      return { ...e, pe: setOrDrop(e.pe, c.slug, without(e.pe[c.slug], c.scenario)) };
    case "sipPct":
      return { ...e, sipPct: setOrDrop(e.sipPct, String(c.amcId), without(e.sipPct[String(c.amcId)], c.quarterKey)) };
    case "targetFy": {
      const rest = { ...e };
      delete rest.targetFy;
      return rest;
    }
    case "manualFy": {
      const all = setOrDrop(e.manualFy ?? {}, String(c.fiscalYear), without(e.manualFy?.[String(c.fiscalYear)], c.slug));
      const rest = { ...e };
      if (Object.keys(all).length) rest.manualFy = all;
      else delete rest.manualFy;
      return rest;
    }
    case "manualQ4": {
      const all = setOrDrop(e.manualQ4 ?? {}, String(c.fiscalYear), without(e.manualQ4?.[String(c.fiscalYear)], c.slug));
      const rest = { ...e };
      if (Object.keys(all).length) rest.manualQ4 = all;
      else delete rest.manualQ4;
      return rest;
    }
    case "manualFyYear": {
      const rest = { ...e };
      delete rest.manualFyYear;
      return rest;
    }
    case "manualQ4Base": {
      const rest = { ...e };
      delete rest.manualQ4Base;
      return rest;
    }
    case "industryDebtRate": {
      const rest = { ...e };
      delete rest.industryDebtRate;
      return rest;
    }
  }
}
