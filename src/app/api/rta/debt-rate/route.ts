import { forwardRtaSave } from "@/lib/rta/server/save-proxy";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Debt growth rate → the RTA site's /api/debt-rate, which saves it and rebuilds its modelled AUM (see save-proxy.ts).
export async function POST(req: Request) {
  return forwardRtaSave("debt-rate", req, (b) => {
    const rate = Number((b as { rate?: unknown } | null)?.rate);
    // decimal, e.g. 0.07 = 7% a year; the same -20% to +30% bounds as his route
    return Number.isFinite(rate) && rate >= -0.2 && rate <= 0.3;
  });
}
