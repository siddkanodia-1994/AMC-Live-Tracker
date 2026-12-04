import { NextResponse } from "next/server";
import { rtaLiveQuotes, type LivePayload } from "@/lib/rta/server/dhan-live";

// AMC Analytics → RTA: today's CAMS / KFintech / NIFTY quotes from this app's
// DHAN feed (no DHAN call of its own; see dhan-live.ts). Same payload shape as
// the old site's Yahoo /api/live, so the ported sections read it unchanged.
export const dynamic = "force-dynamic";

// One Neon read per ~15s per server instance, shared by every viewer.
let cache: { at: number; body: LivePayload | { ok: false; error: string } } | null = null;
const TTL = 15_000;

export async function GET() {
  if (cache && Date.now() - cache.at < TTL) return respond(cache.body);
  let body: LivePayload | { ok: false; error: string };
  try {
    body = await rtaLiveQuotes();
  } catch (e) {
    console.error(e);
    body = { ok: false, error: "Live prices unavailable" };
  }
  cache = { at: Date.now(), body };
  return respond(body);
}

function respond(body: unknown) {
  return NextResponse.json(body, { headers: { "Cache-Control": "public, s-maxage=15, stale-while-revalidate=15" } });
}
