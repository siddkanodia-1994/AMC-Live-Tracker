import { useMemo } from "react";
import useSWR, { mutate as globalMutate } from "swr";
import { toast } from "sonner";
import type { AmcAnalyticsField, AmcAnalyticsInputs } from "@/lib/aum/amc-analytics-inputs";
import type { AmcScoreCard } from "@/lib/aum/amc-score";
import type { PeOverrides, PeScenario } from "@/lib/valuation/pe-overrides";
import { EMPTY_MANUAL_FY_ROW, type ManualFyRow, type ManualQ4Base } from "@/lib/aum/manual-fy-row";
import {
  overlayInputs,
  overlayManualFy,
  overlayPeOverrides,
  overlayTargetFy,
  withEstimate,
  withInput,
  withManualFy,
  withManualFyYear,
  withManualQ4,
  withManualQ4BaseEdit,
  withPe,
  withTargetFy,
} from "@/lib/private-edits/overlay";
import { updatePrivateEdits, usePrivateEdits } from "@/lib/private-edits/store";
import { markSignedOut, resolveOwner, useOwnerSession } from "./use-owner-session";

// AMC Analytics' shared values. The owner's saves go to the database for
// everyone; anyone else's saves stay in their own browser (private edits),
// laid over the shared values by the hooks below. A visitor never writes
// the shared values: the routes reject it too (withOwnerAuth).

async function fetcher<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Request failed with status ${res.status}`);
  }
  return res.json();
}

export const amcAnalyticsInputsKey = (amcId: number) => `/api/amc-analytics/inputs?amcId=${amcId}`;
export const amcAnalyticsScoreKey = (amcId: number) => `/api/amc-analytics/amc-score?amcId=${amcId}`;

/**
 * Settings that change figures the server builds (the SIP cards' period
 * labels, the AMC Score anchor), so they can't be kept privately: owner only.
 */
export const OWNER_ONLY_FIELDS: ReadonlySet<AmcAnalyticsField> = new Set(["sipAmcLatestFy", "sipAmcLatestQuarter", "amcScoreAnchorDate"]);

/** AMC Analytics' valuation and SIP inputs for one AMC (its latest stored row), with this browser's private edits on top for a visitor. */
export function useAmcAnalyticsInputs(amcId: number | null) {
  const swr = useSWR<AmcAnalyticsInputs>(amcId !== null ? amcAnalyticsInputsKey(amcId) : null, fetcher, {
    revalidateOnFocus: false,
    keepPreviousData: true,
  });
  const { owner } = useOwnerSession();
  const edits = usePrivateEdits();
  const raw = swr.data;
  const data = useMemo(() => (raw && !owner ? overlayInputs(raw, edits) : raw), [raw, owner, edits]);
  return { data, error: swr.error, isLoading: swr.isLoading, mutate: swr.mutate };
}

export function useAmcAnalyticsScore(amcId: number | null) {
  return useSWR<{ card: AmcScoreCard | null; availableDates: string[] }>(amcId !== null ? amcAnalyticsScoreKey(amcId) : null, fetcher, {
    revalidateOnFocus: false,
  });
}

/** Refresh every view of these figures: AMC Analytics' and the cross-AMC SIP table. */
export function revalidateAmcInputs() {
  return Promise.all([
    globalMutate((key) => typeof key === "string" && key.startsWith("/api/amc-analytics/"), undefined, { revalidate: true }),
    globalMutate("/api/sip-quarterly"),
    globalMutate((key) => typeof key === "string" && key.startsWith("/api/fortnightly-update?"), undefined, { revalidate: true }),
  ]);
}

async function postJson(url: string, body: unknown): Promise<Response> {
  return fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

/**
 * The owner saves to the database; anyone else (or an owner whose sign-in
 * just ran out) saves privately. Returns true when the save was shared.
 */
export async function saveSharedOrPrivate(shared: () => Promise<Response>, privately: () => void): Promise<boolean> {
  if (await resolveOwner()) {
    const res = await shared();
    if (res.ok) return true;
    if (res.status !== 403) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error ?? "Failed to save");
    }
    await markSignedOut();
    toast.info("Your owner sign-in has ended, so this edit was kept in this browser only.");
  }
  privately();
  return false;
}

/** Save one cell (owner: to the AMC's latest stored row; visitor: this browser), then refresh. */
export async function saveAmcInput(amcId: number, field: AmcAnalyticsField, value: number | string | null): Promise<void> {
  const shared = await saveSharedOrPrivate(
    () => postJson("/api/amc-analytics/inputs", { amcId, field, value }),
    () => {
      if (OWNER_ONLY_FIELDS.has(field)) throw new Error("Only the owner can change this setting");
      updatePrivateEdits((e) => withInput(e, amcId, field as Exclude<AmcAnalyticsField, "amcScoreAnchorDate">, value as number | null));
    }
  );
  if (shared) await revalidateAmcInputs();
}

export const valuationTargetFyKey = "/api/amc-analytics/target-year";

/** The Valuation Model's target year (2029 = FY29E): the owner's, or this browser's own pick for a visitor. */
export function useValuationTargetFy() {
  const swr = useSWR<{ fiscalYear: number }>(valuationTargetFyKey, fetcher, { revalidateOnFocus: false });
  const { owner } = useOwnerSession();
  const edits = usePrivateEdits();
  const raw = swr.data;
  const data = useMemo(() => (raw && !owner ? { fiscalYear: overlayTargetFy(raw.fiscalYear, edits) } : raw), [raw, owner, edits]);
  return { data, error: swr.error, isLoading: swr.isLoading, mutate: swr.mutate };
}

/** Returns true when it was saved for everyone (owner), false when kept in this browser. */
export async function saveValuationTargetFy(fiscalYear: number): Promise<boolean> {
  return saveSharedOrPrivate(
    () => postJson(valuationTargetFyKey, { fiscalYear }),
    () => updatePrivateEdits((e) => withTargetFy(e, fiscalYear))
  );
}

/** Save one year's PAT or revenue (FY26–FY28 onto the Fortnightly row, later years their own table), then refresh. */
export async function saveValuationEstimate(amcId: number, fiscalYear: number, kind: "pat" | "revenue", value: number | null): Promise<void> {
  const shared = await saveSharedOrPrivate(
    () => postJson("/api/amc-analytics/estimate", { amcId, fiscalYear, kind, value }),
    () => updatePrivateEdits((e) => withEstimate(e, amcId, fiscalYear, kind, value))
  );
  if (shared) await revalidateAmcInputs();
}

export const peOverridesKey = "/api/amc-analytics/pe-overrides";

/** AMC Analytics' own PE multiples per AMC (overrides of the PE band): the owner's, with a visitor's private ones on top. */
export function usePeOverrides() {
  const swr = useSWR<{ overrides: PeOverrides }>(peOverridesKey, fetcher, { revalidateOnFocus: false });
  const { owner } = useOwnerSession();
  const edits = usePrivateEdits();
  const raw = swr.data;
  const data = useMemo(() => (raw && !owner ? { overrides: overlayPeOverrides(raw.overrides, edits) } : raw), [raw, owner, edits]);
  return { data, error: swr.error, isLoading: swr.isLoading, mutate: swr.mutate };
}

/** Save (or clear, with null) one AMC's Bear / Base / Bull PE override, then refresh. Never touches the Fortnightly tab. */
export async function savePeOverride(slug: string, scenario: PeScenario, value: number | null): Promise<void> {
  const shared = await saveSharedOrPrivate(
    () => postJson(peOverridesKey, { slug, scenario, value }),
    () => updatePrivateEdits((e) => withPe(e, slug, scenario, value))
  );
  if (shared) await globalMutate(peOverridesKey);
}

export const manualFyKey = "/api/amc-analytics/manual-fy";

/** The AUM Summary's manual FY row (year label + each AMC's typed AUM): the owner's, with a visitor's own edits on top. */
export function useManualFyRow() {
  const swr = useSWR<ManualFyRow>(manualFyKey, fetcher, { revalidateOnFocus: false });
  const { owner } = useOwnerSession();
  const edits = usePrivateEdits();
  const raw = swr.data;
  const data = useMemo(() => {
    const base = raw ?? EMPTY_MANUAL_FY_ROW;
    return owner ? base : overlayManualFy(base, edits);
  }, [raw, owner, edits]);
  return { data, loaded: raw !== undefined, error: swr.error };
}

/** One AMC's AUM for the manual year: owner for everyone, visitor in this browser. */
export async function saveManualFyValue(fiscalYear: number, slug: string, value: number | null): Promise<void> {
  const shared = await saveSharedOrPrivate(
    () => postJson(manualFyKey, { fiscalYear, slug, value }),
    () => updatePrivateEdits((e) => withManualFy(e, fiscalYear, slug, value))
  );
  if (shared) await globalMutate(manualFyKey);
}

/** One AMC's Q4 AUM for the manual year (Q4 FY 2028): owner for everyone, visitor in this browser. */
export async function saveManualQ4Value(fiscalYear: number, slug: string, value: number | null): Promise<void> {
  const shared = await saveSharedOrPrivate(
    () => postJson(manualFyKey, { fiscalYear, slug, value, part: "q4" }),
    () => updatePrivateEdits((e) => withManualQ4(e, fiscalYear, slug, value))
  );
  if (shared) await globalMutate(manualFyKey);
}

/** What the Q4 row's YoY is measured against (FY (proj.) or Q4 (proj.)), for every AMC. */
export async function saveManualQ4Base(base: ManualQ4Base): Promise<void> {
  const shared = await saveSharedOrPrivate(
    () => postJson(manualFyKey, { q4Base: base }),
    () => updatePrivateEdits((e) => withManualQ4BaseEdit(e, base))
  );
  if (shared) await globalMutate(manualFyKey);
}

/** The manual row's year (FY 2028 → FY 2029), for every AMC. */
export async function saveManualFyYear(fiscalYear: number): Promise<void> {
  const shared = await saveSharedOrPrivate(
    () => postJson(manualFyKey, { fiscalYear }),
    () => updatePrivateEdits((e) => withManualFyYear(e, fiscalYear))
  );
  if (shared) await globalMutate(manualFyKey);
}
