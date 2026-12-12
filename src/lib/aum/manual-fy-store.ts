import { eq } from "drizzle-orm";
import { db } from "../db/client";
import { appSettings } from "../db/schema";
import { parseManualFyRow, withManualFyValue, withManualQ4Base, type ManualFyPart, type ManualFyRow, type ManualQ4Base } from "./manual-fy-row";

// The owner's shared manual FY row, one JSON value in app_settings.

const KEY = "aum_summary_manual_fy";

export async function getManualFyRow(): Promise<ManualFyRow> {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, KEY));
  return parseManualFyRow(row?.value);
}

async function put(row: ManualFyRow): Promise<void> {
  const value = JSON.stringify(row);
  await db
    .insert(appSettings)
    .values({ key: KEY, value })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } });
}

export async function setManualFyYear(fiscalYear: number): Promise<ManualFyRow> {
  const next = { ...(await getManualFyRow()), fiscalYear };
  await put(next);
  return next;
}

export async function setManualFyValue(
  fiscalYear: number,
  slug: string,
  value: number | null,
  part: ManualFyPart = "fy"
): Promise<ManualFyRow> {
  const next = withManualFyValue(await getManualFyRow(), fiscalYear, slug, value, part);
  await put(next);
  return next;
}

export async function setManualQ4Base(base: ManualQ4Base): Promise<ManualFyRow> {
  const next = withManualQ4Base(await getManualFyRow(), base);
  await put(next);
  return next;
}
