import { parseMarketShare } from "@/lib/rta/marketShare";
import { forwardRtaSave } from "@/lib/rta/server/save-proxy";

export const dynamic = "force-dynamic";

// AUM Predictor market-share Save → the RTA site's /api/market-share (see save-proxy.ts).
export async function POST(req: Request) {
  return forwardRtaSave("market-share", req, (b) => parseMarketShare(b) !== null);
}
