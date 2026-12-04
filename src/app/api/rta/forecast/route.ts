import { parseForecast } from "@/lib/rta/forecast";
import { forwardRtaSave } from "@/lib/rta/server/save-proxy";

export const dynamic = "force-dynamic";

// Quarter Predictor / Yields Save → the RTA site's /api/forecast (see save-proxy.ts).
export async function POST(req: Request) {
  return forwardRtaSave("forecast", req, (b) => parseForecast(b) !== null);
}
