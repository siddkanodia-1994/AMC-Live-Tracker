// The AUM Summary's manually entered financial-year row (FY 2028 by
// default): one shared year label for every AMC, and each AMC's typed
// daily-average AUM for that year. Values are kept per year, so switching
// the label to FY 2029 and back leaves the FY 2028 figures in place. Pure:
// the shape, parsing and edits, shared by the API route and the browser.

export const MANUAL_FY_DEFAULT = 2028;
export const MANUAL_FY_MIN = 2028;
export const MANUAL_FY_MAX = 2035;

export interface ManualFyRow {
  /** The year shown (2028 = FY 2028). */
  fiscalYear: number;
  /** fiscal year → AMC slug → ₹ Cr daily-average AUM. */
  values: Record<string, Record<string, number>>;
}

export const EMPTY_MANUAL_FY_ROW: ManualFyRow = { fiscalYear: MANUAL_FY_DEFAULT, values: {} };

export function isManualFy(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= MANUAL_FY_MIN && v <= MANUAL_FY_MAX;
}

export const isSlug = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9-]{1,80}$/.test(v);

/** Reads whatever was stored, dropping anything malformed. */
export function parseManualFyRow(raw: string | null | undefined): ManualFyRow {
  if (!raw) return EMPTY_MANUAL_FY_ROW;
  try {
    const x = JSON.parse(raw);
    const values: ManualFyRow["values"] = {};
    if (x?.values && typeof x.values === "object") {
      for (const [fy, bySlug] of Object.entries(x.values as Record<string, unknown>)) {
        if (!isManualFy(Number(fy)) || !bySlug || typeof bySlug !== "object") continue;
        const clean: Record<string, number> = {};
        for (const [slug, v] of Object.entries(bySlug as Record<string, unknown>)) {
          if (isSlug(slug) && typeof v === "number" && Number.isFinite(v)) clean[slug] = v;
        }
        if (Object.keys(clean).length) values[fy] = clean;
      }
    }
    return { fiscalYear: isManualFy(x?.fiscalYear) ? x.fiscalYear : MANUAL_FY_DEFAULT, values };
  } catch {
    return EMPTY_MANUAL_FY_ROW;
  }
}

/** Sets (or, with null, clears) one AMC's AUM for a year. */
export function withManualFyValue(row: ManualFyRow, fiscalYear: number, slug: string, value: number | null): ManualFyRow {
  const k = String(fiscalYear);
  const year = { ...(row.values[k] ?? {}) };
  if (value === null) delete year[slug];
  else year[slug] = value;
  const values = { ...row.values };
  if (Object.keys(year).length) values[k] = year;
  else delete values[k];
  return { ...row, values };
}

export function manualFyValue(row: ManualFyRow, fiscalYear: number, slug: string): number | null {
  return row.values[String(fiscalYear)]?.[slug] ?? null;
}
