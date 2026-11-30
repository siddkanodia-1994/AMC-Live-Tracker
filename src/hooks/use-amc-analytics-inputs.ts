import useSWR, { mutate as globalMutate } from "swr";
import type { AmcAnalyticsField, AmcAnalyticsInputs } from "@/lib/aum/amc-analytics-inputs";
import type { AmcScoreCard } from "@/lib/aum/amc-score";
import type { PeOverrides, PeScenario } from "@/lib/valuation/pe-overrides";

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

/** AMC Analytics' valuation and SIP inputs for one AMC (its latest stored row). */
export function useAmcAnalyticsInputs(amcId: number | null) {
  return useSWR<AmcAnalyticsInputs>(amcId !== null ? amcAnalyticsInputsKey(amcId) : null, fetcher, {
    revalidateOnFocus: false,
    keepPreviousData: true,
  });
}

export function useAmcAnalyticsScore(amcId: number | null) {
  return useSWR<{ card: AmcScoreCard | null; availableDates: string[] }>(amcId !== null ? amcAnalyticsScoreKey(amcId) : null, fetcher, {
    revalidateOnFocus: false,
  });
}

/** Refresh every view of these figures: AMC Analytics', the cross-AMC SIP table and the Fortnightly tab's own copy. */
export function revalidateAmcInputs() {
  return Promise.all([
    globalMutate((key) => typeof key === "string" && key.startsWith("/api/amc-analytics/"), undefined, { revalidate: true }),
    globalMutate("/api/sip-quarterly"),
    globalMutate((key) => typeof key === "string" && key.startsWith("/api/fortnightly-update?"), undefined, { revalidate: true }),
  ]);
}

/** Save one cell (to the AMC's latest stored row), then refresh. */
export async function saveAmcInput(amcId: number, field: AmcAnalyticsField, value: number | string | null): Promise<void> {
  const res = await fetch("/api/amc-analytics/inputs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ amcId, field, value }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? "Failed to save");
  }
  await revalidateAmcInputs();
}

export const valuationTargetFyKey = "/api/amc-analytics/target-year";

/** The Valuation Model's shared target year (2029 = FY29E). */
export function useValuationTargetFy() {
  return useSWR<{ fiscalYear: number }>(valuationTargetFyKey, fetcher, { revalidateOnFocus: false });
}

async function postJson(url: string, body: unknown): Promise<void> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error ?? "Failed to save");
  }
}

export async function saveValuationTargetFy(fiscalYear: number): Promise<void> {
  await postJson(valuationTargetFyKey, { fiscalYear });
}

/** Save one year's PAT or revenue (FY26–FY28 onto the Fortnightly row, later years their own table), then refresh. */
export async function saveValuationEstimate(amcId: number, fiscalYear: number, kind: "pat" | "revenue", value: number | null): Promise<void> {
  await postJson("/api/amc-analytics/estimate", { amcId, fiscalYear, kind, value });
  await revalidateAmcInputs();
}

export const peOverridesKey = "/api/amc-analytics/pe-overrides";

/** AMC Analytics' own PE multiples per AMC (overrides of the PE band), shared by everyone. */
export function usePeOverrides() {
  return useSWR<{ overrides: PeOverrides }>(peOverridesKey, fetcher, { revalidateOnFocus: false });
}

/** Save (or clear, with null) one AMC's Bear / Base / Bull PE override, then refresh. Never touches the Fortnightly tab. */
export async function savePeOverride(slug: string, scenario: PeScenario, value: number | null): Promise<void> {
  await postJson(peOverridesKey, { slug, scenario, value });
  await globalMutate(peOverridesKey);
}
