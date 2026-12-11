import { eq } from "drizzle-orm";
import { db } from "../db/client";
import { appSettings } from "../db/schema";
import { readIndustrySipViewSettings, type IndustrySipViewSettings } from "./industry-sip-view-settings";

const SETTINGS_KEY = "industry_sip_view_defaults";

/** The Industry SIP tab's saved trend controls, or the view's defaults if none were saved. */
export async function getIndustrySipViewSettings(): Promise<{ settings: IndustrySipViewSettings; savedAt: string | null }> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, SETTINGS_KEY));
  if (!row) return { settings: readIndustrySipViewSettings(null), savedAt: null };
  let stored: unknown = null;
  try {
    stored = JSON.parse(row.value);
  } catch {
    // Malformed row: fall back to the defaults.
  }
  return { settings: readIndustrySipViewSettings(stored), savedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null };
}

export async function setIndustrySipViewSettings(settings: IndustrySipViewSettings): Promise<void> {
  const value = JSON.stringify(settings);
  await db
    .insert(appSettings)
    .values({ key: SETTINGS_KEY, value })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } });
}
