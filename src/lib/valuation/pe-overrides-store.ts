// Server side of AMC Analytics' PE overrides (see pe-overrides.ts): one JSON
// value in app_settings, like the shared target year. No migration.

import { eq } from "drizzle-orm";
import accordCodes from "../../../data/amc-accord-codes.json";
import { db } from "../db/client";
import { appSettings } from "../db/schema";
import { sanitizePeOverrides, withPeOverride, type PeOverrides, type PeScenario } from "./pe-overrides";

const KEY = "amc_analytics_pe_overrides";

/** The listed AMCs -- the only slugs an override can be saved for. */
export const LISTED_AMC_SLUGS: ReadonlySet<string> = new Set(Object.values(accordCodes as Record<string, { slug: string }>).map((v) => v.slug));

export async function getPeOverrides(): Promise<PeOverrides> {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, KEY));
  if (!row) return {};
  try {
    return sanitizePeOverrides(JSON.parse(row.value), LISTED_AMC_SLUGS);
  } catch {
    return {};
  }
}

/** Sets (or clears, with null) one AMC's Bear / Base / Bull override; returns the full map. */
export async function setPeOverride(slug: string, scenario: PeScenario, value: number | null): Promise<PeOverrides> {
  const next = withPeOverride(await getPeOverrides(), slug, scenario, value);
  const json = JSON.stringify(next);
  await db
    .insert(appSettings)
    .values({ key: KEY, value: json })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: json, updatedAt: new Date() } });
  return next;
}
