import { forwardRtaSave } from "@/lib/rta/server/save-proxy";
import { parseView } from "@/lib/rta/view";

export const dynamic = "force-dynamic";

// Save view → the RTA site's /api/default-view (see save-proxy.ts).
export async function POST(req: Request) {
  return forwardRtaSave("default-view", req, (b) => parseView(b) !== null);
}
