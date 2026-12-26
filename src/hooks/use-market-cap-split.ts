import useSWR from "swr";
import { useActiveGoldSilverBlendAmcIds, useGoldSilverBlend } from "@/components/layout/gold-silver-blend-context";
import type { MarketCapSplitResult } from "@/lib/aum/market-cap-split";
import { POLL_INTERVAL_MS } from "@/lib/utils/constants";

async function fetcher(url: string): Promise<MarketCapSplitResult> {
  const res = await fetch(url);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Request failed with status ${res.status}`);
  }
  return res.json();
}

/** `period` undefined = live prices, which poll like the Overview; a past month-end never changes. */
export function useMarketCapSplit(period: string | undefined) {
  const { selectionResolved } = useGoldSilverBlend();
  const blendIds = useActiveGoldSilverBlendAmcIds();
  const params = new URLSearchParams();
  if (period) params.set("period", period);
  if (blendIds.length > 0) params.set("blendGoldSilverAmcIds", blendIds.join(","));
  const qs = params.toString();
  // Held back until the header toggle's saved selection is known, so the
  // figures never paint without Gold/Silver and then jump.
  const { data, error } = useSWR<MarketCapSplitResult, Error>(
    selectionResolved ? `/api/market-cap-split${qs ? `?${qs}` : ""}` : null,
    fetcher,
    { refreshInterval: period ? 0 : POLL_INTERVAL_MS, revalidateOnFocus: !period }
  );
  return { data, error, includesGoldSilver: blendIds.length > 0 };
}
