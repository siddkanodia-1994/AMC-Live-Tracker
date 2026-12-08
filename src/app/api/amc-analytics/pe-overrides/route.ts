import { NextResponse } from "next/server";
import { withErrorHandling } from "@/lib/api/with-error-handling";
import { withOwnerAuth } from "@/lib/api/with-owner-auth";
import { isPeMultiple, isPeScenario, MAX_PE_MULTIPLE } from "@/lib/valuation/pe-overrides";
import { getPeOverrides, LISTED_AMC_SLUGS, setPeOverride } from "@/lib/valuation/pe-overrides-store";

// AMC Analytics' own PE multiples (the Target Price PE row's overrides of the
// PE band): GET { overrides }, POST { slug, scenario, value } with value a
// multiple or null to go back to the band. Shared by everyone; saving is
// owner-only, like the other AMC Analytics saves. The Fortnightly tab's PEs are not touched.
export const GET = withErrorHandling(async () => {
  return NextResponse.json({ overrides: await getPeOverrides() });
});

export const POST = withOwnerAuth(withErrorHandling(async (request: Request) => {
  const body = await request.json().catch(() => null);
  const slug = typeof body?.slug === "string" ? body.slug : null;
  if (slug === null || !LISTED_AMC_SLUGS.has(slug)) return NextResponse.json({ error: "slug must be a listed AMC" }, { status: 400 });
  if (!isPeScenario(body?.scenario)) return NextResponse.json({ error: "scenario must be bear, base or bull" }, { status: 400 });
  const value = body?.value ?? null;
  if (value !== null && !isPeMultiple(value)) {
    return NextResponse.json({ error: `value must be a PE above 0 and at most ${MAX_PE_MULTIPLE}, or null` }, { status: 400 });
  }
  return NextResponse.json({ overrides: await setPeOverride(slug, body.scenario, value) });
}));
