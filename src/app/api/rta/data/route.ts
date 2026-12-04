import { NextResponse } from "next/server";
import { RtaNotConfigured } from "@/lib/rta/load";
import { cachedRtaPayload } from "@/lib/rta/server/payload-cache";

// AMC Analytics → RTA: the RTA Live AUM Tracker's data, read from its own
// Supabase with the publishable (read-only) key. Called only once RTA is opened.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await cachedRtaPayload());
  } catch (err) {
    if (err instanceof RtaNotConfigured) return NextResponse.json({ error: "not-configured" }, { status: 503 });
    console.error(err);
    return NextResponse.json({ error: "Failed to load RTA data" }, { status: 500 });
  }
}
