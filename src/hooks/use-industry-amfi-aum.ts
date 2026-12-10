import { useMemo } from "react";
import useSWR, { mutate as globalMutate } from "swr";
import { industryPoints, type IndustryAmfiAumPoint, type IndustryAmfiAumResponse } from "@/lib/aum/industry-amfi-series";
import { overlayIndustryDebtRate, withIndustryDebtRate } from "@/lib/private-edits/overlay";
import { updatePrivateEdits, usePrivateEdits } from "@/lib/private-edits/store";
import { saveSharedOrPrivate } from "./use-amc-analytics-inputs";
import { useOwnerSession } from "./use-owner-session";

export const industryAmfiAumKey = "/api/industry-amfi-aum";

async function fetcher(url: string): Promise<IndustryAmfiAumResponse> {
  const res = await fetch(url);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Request failed with status ${res.status}`);
  }
  return res.json();
}

export interface IndustryAmfiAumView {
  points: IndustryAmfiAumPoint[];
  /** The rate the series is built at: the owner's, or a visitor's own. */
  debtRate: number;
  /** "YYYY-MM": the latest AMFI month. */
  lastAmfiMonth: string | null;
  provisionalFrom: string | null;
}

// The AUM Summary Industry tab's series, built in the browser from the
// model's inputs so a debt-rate change recomputes at once. Today's point
// moves with the live NIFTY 500, so the inputs refresh every 5 minutes.
export function useIndustryAmfiAum(enabled = true) {
  const swr = useSWR<IndustryAmfiAumResponse>(enabled ? industryAmfiAumKey : null, fetcher, {
    revalidateOnFocus: false,
    refreshInterval: 5 * 60 * 1000,
  });
  const { owner } = useOwnerSession();
  const edits = usePrivateEdits();
  const raw = swr.data;
  const debtRate = raw ? (owner ? raw.debtRate : overlayIndustryDebtRate(raw.debtRate, edits)) : null;
  const data = useMemo<IndustryAmfiAumView | undefined>(() => {
    if (!raw || debtRate === null) return undefined;
    const points = industryPoints(raw, debtRate);
    return {
      points,
      debtRate,
      lastAmfiMonth: raw.anchors.at(-1)?.month ?? null,
      provisionalFrom: points.find((p) => p.provisional)?.date ?? null,
    };
  }, [raw, debtRate]);
  return { data, error: swr.error as Error | undefined };
}

/** Owner: saves for everyone (and the cron's stored table); visitor: this browser only. */
export async function saveIndustryDebtRate(rate: number): Promise<void> {
  const shared = await saveSharedOrPrivate(
    () =>
      fetch(`${industryAmfiAumKey}/debt-rate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rate }),
      }),
    () => updatePrivateEdits((e) => withIndustryDebtRate(e, rate))
  );
  if (shared) {
    // Show it at once, then confirm from the server.
    await globalMutate(industryAmfiAumKey, (d: IndustryAmfiAumResponse | undefined) => (d ? { ...d, debtRate: rate } : d), { revalidate: true });
  }
}
