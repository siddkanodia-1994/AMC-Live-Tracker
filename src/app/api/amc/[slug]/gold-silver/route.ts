import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import type { GoldSilverPoint } from "@/lib/aum/gold-silver-blend";
import { db } from "@/lib/db/client";
import { amcs } from "@/lib/db/schema";
import { getEtfDailyAumByAmcIds } from "@/lib/etf/average-aum";
import { getIstDateString } from "@/lib/utils/date";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// One AMC's combined Gold+Silver daily AUM from ?from= to today, for its
// detail page. Empty for an AMC with no Gold/Silver scheme.
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const from = new URL(request.url).searchParams.get("from");
  if (!from || !DATE_RE.test(from)) {
    return NextResponse.json({ error: "from is required, as YYYY-MM-DD" }, { status: 400 });
  }

  try {
    const [amc] = await db.select({ id: amcs.id }).from(amcs).where(eq(amcs.slug, slug));
    if (!amc) {
      return NextResponse.json({ error: `No AMC found with slug "${slug}"` }, { status: 404 });
    }
    const byDate = (await getEtfDailyAumByAmcIds([amc.id], from, getIstDateString())).get(amc.id);
    const series: GoldSilverPoint[] = [...(byDate ?? [])]
      .map(([date, aumCr]) => ({ date, aumCr }))
      .sort((a, b) => a.date.localeCompare(b.date));
    return NextResponse.json({ series });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Failed to load Gold/Silver AUM" }, { status: 500 });
  }
}
