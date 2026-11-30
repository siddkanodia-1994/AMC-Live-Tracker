// AMC Analytics' own PE multiples (Bear / Base / Bull per AMC), shared by
// everyone. The Target Price PE row uses the PE chart's band at the Mean / SD
// setting; a multiple typed here overrides that scenario. Kept apart from the
// Fortnightly tab's typed PEs (the user's choice, 2026-11-30), which stay as
// they are -- so PE no longer syncs between the two tabs. Pure: safe for the
// client and the weekly report.

export type PeScenario = "bear" | "base" | "bull";
export const PE_SCENARIOS: PeScenario[] = ["bear", "base", "bull"];

export interface PeOverride {
  bear: number | null;
  base: number | null;
  bull: number | null;
}

/** Slug → that AMC's overrides; an AMC with none is absent. */
export type PeOverrides = Record<string, PeOverride>;

export const EMPTY_PE_OVERRIDE: PeOverride = { bear: null, base: null, bull: null };
export const MAX_PE_MULTIPLE = 500;

export function isPeScenario(value: unknown): value is PeScenario {
  return value === "bear" || value === "base" || value === "bull";
}

/** A PE multiple worth storing: finite, above 0, at most 500x. */
export function isPeMultiple(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= MAX_PE_MULTIPLE;
}

/** Keeps only well-formed entries for the given slugs (unknown slugs and bad numbers dropped). */
export function sanitizePeOverrides(value: unknown, slugs: ReadonlySet<string>): PeOverrides {
  const out: PeOverrides = {};
  if (typeof value !== "object" || value === null || Array.isArray(value)) return out;
  for (const [slug, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!slugs.has(slug) || typeof raw !== "object" || raw === null) continue;
    const r = raw as Record<string, unknown>;
    const o: PeOverride = {
      bear: isPeMultiple(r.bear) ? r.bear : null,
      base: isPeMultiple(r.base) ? r.base : null,
      bull: isPeMultiple(r.bull) ? r.bull : null,
    };
    if (o.bear !== null || o.base !== null || o.bull !== null) out[slug] = o;
  }
  return out;
}

/** The map with one scenario set (or cleared with null); an AMC left with nothing is dropped. */
export function withPeOverride(map: PeOverrides, slug: string, scenario: PeScenario, value: number | null): PeOverrides {
  const next: PeOverride = { ...(map[slug] ?? EMPTY_PE_OVERRIDE), [scenario]: value };
  const out = { ...map };
  if (next.bear === null && next.base === null && next.bull === null) delete out[slug];
  else out[slug] = next;
  return out;
}
