import "server-only";
import { NextResponse } from "next/server";
import { dropRtaCache } from "./payload-cache";

// AMC Analytics → RTA Saves. Saket's choice (Slack, 2026-12-04): no secret key leaves
// his project, so our server forwards each Save to his site's own endpoint, which
// validates it and writes the same app_settings row (the last save wins on either site).
// We validate first with the same ported parsers, so only well-formed inputs go out.
export const RTA_SITE = "https://rta-live-aum-tracker.vercel.app";
export type RtaSaveRoute = "default-view" | "valuation" | "market-share" | "forecast" | "debt-rate";

// His endpoints ask callers to wait ~2s between saves (5s for the debt rate).
const GAP_MS: Record<RtaSaveRoute, number> = { "default-view": 2000, valuation: 2000, "market-share": 2000, forecast: 2000, "debt-rate": 5000 };
const lastSave: Partial<Record<RtaSaveRoute, number>> = {};

export async function forwardRtaSave(route: RtaSaveRoute, req: Request, valid: (body: unknown) => boolean): Promise<NextResponse> {
  const body: unknown = await req.json().catch(() => null);
  if (!valid(body)) return NextResponse.json({ error: "Invalid inputs" }, { status: 400 });
  if (Date.now() - (lastSave[route] ?? 0) < GAP_MS[route]) return NextResponse.json({ error: "Please wait a moment before saving again" }, { status: 429 });
  lastSave[route] = Date.now();
  try {
    const res = await fetch(`${RTA_SITE}/api/${route}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      // The debt-rate save rebuilds his modelled AUM; give it room.
      signal: AbortSignal.timeout(route === "debt-rate" ? 55_000 : 15_000),
    });
    const json: unknown = await res.json().catch(() => ({ error: `RTA site answered ${res.status}` }));
    if (res.ok) dropRtaCache();
    return NextResponse.json(json, { status: res.status });
  } catch (e) {
    console.error("[rta save]", route, e);
    return NextResponse.json({ error: "The RTA site could not be reached; nothing was saved" }, { status: 502 });
  }
}
