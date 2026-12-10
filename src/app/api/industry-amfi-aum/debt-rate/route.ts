import { NextResponse } from "next/server";
import { withErrorHandling } from "@/lib/api/with-error-handling";
import { withOwnerAuth } from "@/lib/api/with-owner-auth";
import { DEBT_RATE_MAX, DEBT_RATE_MIN, isDebtRate } from "@/lib/aum/industry-amfi-series";
import { setIndustryDebtRate } from "@/lib/aum/industry-amfi-store";

// The Industry tab's debt growth rate: POST { rate } (a fraction, 0.08 = 8%)
// saves it for everyone and the cron's stored daily table. Owner-only;
// visitors' changes stay in their browser.
export const POST = withOwnerAuth(withErrorHandling(async (request: Request) => {
  const body = await request.json().catch(() => null);
  const rate = body?.rate;
  if (!isDebtRate(rate)) {
    return NextResponse.json({ error: `rate must be a fraction from ${DEBT_RATE_MIN} to ${DEBT_RATE_MAX}` }, { status: 400 });
  }
  await setIndustryDebtRate(rate);
  return NextResponse.json({ rate });
}));
