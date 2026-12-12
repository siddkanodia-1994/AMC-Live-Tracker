// The AUM Summary's manually entered financial-year row (FY 2028 by
// default): one shared year label for every AMC, and each AMC's typed
// daily-average AUM for that year. Values are kept per year, so switching
// the label to FY 2029 and back leaves the FY 2028 figures in place. Pure:
// the shape, parsing and edits, shared by the API route and the browser.
// Above it sits a typed Q4 of that same year (Q4 FY 2028), kept the same way
// under q4Values.

export const MANUAL_FY_DEFAULT = 2028;
export const MANUAL_FY_MIN = 2028;
export const MANUAL_FY_MAX = 2035;

export interface ManualFyRow {
  /** The year shown (2028 = FY 2028). */
  fiscalYear: number;
  /** fiscal year → AMC slug → ₹ Cr daily-average AUM. */
  values: Record<string, Record<string, number>>;
  /** fiscal year → AMC slug → ₹ Cr Q4 daily-average AUM (Q4 FY 2028). Absent when empty. */
  q4Values?: Record<string, Record<string, number>>;
  /** The Q4 row's YoY base, for every AMC. Absent = "fy" (vs FY (proj.)). */
  q4Base?: ManualQ4Base;
}

/** Which typed figure: the full year, or its Q4. */
export type ManualFyPart = "fy" | "q4";

/** What the Q4 row's YoY is measured against: the current FY's projection, or its projected Q4. */
export type ManualQ4Base = "fy" | "q4";

export const isManualQ4Base = (v: unknown): v is ManualQ4Base => v === "fy" || v === "q4";

export const EMPTY_MANUAL_FY_ROW: ManualFyRow = { fiscalYear: MANUAL_FY_DEFAULT, values: {} };

export function isManualFy(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= MANUAL_FY_MIN && v <= MANUAL_FY_MAX;
}

export const isSlug = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9-]{1,80}$/.test(v);

function cleanYears(raw: unknown): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [fy, bySlug] of Object.entries(raw as Record<string, unknown>)) {
    if (!isManualFy(Number(fy)) || !bySlug || typeof bySlug !== "object") continue;
    const clean: Record<string, number> = {};
    for (const [slug, v] of Object.entries(bySlug as Record<string, unknown>)) {
      if (isSlug(slug) && typeof v === "number" && Number.isFinite(v)) clean[slug] = v;
    }
    if (Object.keys(clean).length) out[fy] = clean;
  }
  return out;
}

/** Reads whatever was stored, dropping anything malformed. */
export function parseManualFyRow(raw: string | null | undefined): ManualFyRow {
  if (!raw) return EMPTY_MANUAL_FY_ROW;
  try {
    const x = JSON.parse(raw);
    const values = cleanYears(x?.values);
    const q4Values = cleanYears(x?.q4Values);
    return {
      fiscalYear: isManualFy(x?.fiscalYear) ? x.fiscalYear : MANUAL_FY_DEFAULT,
      values,
      ...(Object.keys(q4Values).length ? { q4Values } : {}),
      ...(x?.q4Base === "q4" ? { q4Base: "q4" as const } : {}),
    };
  } catch {
    return EMPTY_MANUAL_FY_ROW;
  }
}

/** Sets (or, with null, clears) one AMC's AUM for a year (or that year's Q4). */
export function withManualFyValue(
  row: ManualFyRow,
  fiscalYear: number,
  slug: string,
  value: number | null,
  part: ManualFyPart = "fy"
): ManualFyRow {
  const k = String(fiscalYear);
  const src = (part === "q4" ? row.q4Values : row.values) ?? {};
  const year = { ...(src[k] ?? {}) };
  if (value === null) delete year[slug];
  else year[slug] = value;
  const next = { ...src };
  if (Object.keys(year).length) next[k] = year;
  else delete next[k];
  if (part === "fy") return { ...row, values: next };
  const out: ManualFyRow = { ...row };
  if (Object.keys(next).length) out.q4Values = next;
  else delete out.q4Values;
  return out;
}

export function manualFyValue(row: ManualFyRow, fiscalYear: number, slug: string, part: ManualFyPart = "fy"): number | null {
  return (part === "q4" ? row.q4Values : row.values)?.[String(fiscalYear)]?.[slug] ?? null;
}

/** Sets the Q4 row's YoY base ("fy" is the default, so it is dropped). */
export function withManualQ4Base(row: ManualFyRow, base: ManualQ4Base): ManualFyRow {
  const out: ManualFyRow = { ...row };
  if (base === "q4") out.q4Base = "q4";
  else delete out.q4Base;
  return out;
}
