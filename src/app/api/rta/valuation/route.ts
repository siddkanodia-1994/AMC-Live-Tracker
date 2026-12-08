import { forwardRtaSave } from "@/lib/rta/server/save-proxy";
import { parseSd, parseValuation, parseWeightsDefault } from "@/lib/rta/valuation";

export const dynamic = "force-dynamic";

// Valuation Model Save (and the optional shared sdDefault / weightsDefault) → the RTA site's /api/valuation (see save-proxy.ts).
const COMPANIES = ["CAMS", "KFINTECH"];

export async function POST(req: Request) {
  return forwardRtaSave("valuation", req, (b) => {
    const body = b as { company?: unknown; config?: unknown; sdDefault?: unknown; weightsDefault?: unknown } | null;
    return (
      typeof body?.company === "string" &&
      COMPANIES.includes(body.company) &&
      parseValuation(body.config) !== null &&
      (body.sdDefault === undefined || parseSd(body.sdDefault) !== null) &&
      (body.weightsDefault === undefined || parseWeightsDefault(body.weightsDefault) !== null)
    );
  });
}
