import { NextResponse } from "next/server";
import { withErrorHandling } from "@/lib/api/with-error-handling";
import { withOwnerAuth } from "@/lib/api/with-owner-auth";
import { parseIndustrySipViewSettings } from "@/lib/aum/industry-sip-view-settings";
import { getIndustrySipViewSettings, setIndustrySipViewSettings } from "@/lib/aum/industry-sip-view-store";

// The Industry SIP tab's trend controls as the owner saved them: every
// viewer's tab opens on these. Reads are open; saving is owner-only, like
// AMC Analytics' other shared values.

export const GET = withErrorHandling(async () => {
  return NextResponse.json(await getIndustrySipViewSettings());
});

// POST: the full IndustrySipViewSettings (see industry-sip-view-settings.ts).
export const POST = withOwnerAuth(
  withErrorHandling(async (request: Request) => {
    const body = await request.json().catch(() => null);
    const parsed = parseIndustrySipViewSettings(body);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    await setIndustrySipViewSettings(parsed.value);
    return NextResponse.json({ settings: parsed.value, savedAt: new Date().toISOString() });
  })
);
