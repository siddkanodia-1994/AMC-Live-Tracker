import useSWR from "swr";
import { useActiveGoldSilverBlendAmcIds } from "@/components/layout/gold-silver-blend-context";
import type { GoldSilverPoint } from "@/lib/aum/gold-silver-blend";

async function fetcher(url: string): Promise<{ series: GoldSilverPoint[] }> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Request failed with status ${res.status}`);
  return res.json();
}

/**
 * This AMC's Gold+Silver daily AUM, fetched only while the header's "Incl.
 * Gold/Silver AUM" toggle is on with this AMC ticked. `series` is undefined
 * when it isn't, or until the data arrives. NAVs are published once a day,
 * so there is nothing to poll for.
 */
export function useAmcGoldSilver(slug: string, amcId: number | undefined, from: string | undefined) {
  const activeIds = useActiveGoldSilverBlendAmcIds();
  const active = amcId !== undefined && from !== undefined && activeIds.includes(amcId);
  const { data, error } = useSWR(active ? `/api/amc/${slug}/gold-silver?from=${from}` : null, fetcher, {
    revalidateOnFocus: false,
  });
  return {
    series: active ? data?.series : undefined,
    isLoading: active && !data && !error,
    failed: active && !data && error !== undefined,
  };
}
