import useSWR from "swr";
import type { IndustryAmfiAumResponse } from "@/lib/aum/industry-amfi-aum";

async function fetcher(url: string): Promise<IndustryAmfiAumResponse> {
  const res = await fetch(url);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Request failed with status ${res.status}`);
  }
  return res.json();
}

// The AUM Summary Industry tab's series. Today's point moves with the live
// NIFTY 500, so it refreshes every 5 minutes while the page is open.
export function useIndustryAmfiAum(enabled = true) {
  return useSWR<IndustryAmfiAumResponse>(enabled ? "/api/industry-amfi-aum" : null, fetcher, {
    revalidateOnFocus: false,
    refreshInterval: 5 * 60 * 1000,
  });
}
