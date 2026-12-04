import "server-only";
import { loadRtaPayload, type RtaPayload } from "../load-all";

// One Supabase round per ~5 minutes per server instance, like the old page's
// `revalidate = 300`. A Save here drops it, as the old routes' revalidatePath did.
let cache: { at: number; body: RtaPayload } | null = null;
const TTL = 300_000;

export async function cachedRtaPayload(): Promise<RtaPayload> {
  if (!cache || Date.now() - cache.at > TTL) cache = { at: Date.now(), body: await loadRtaPayload() };
  return cache.body;
}

export function dropRtaCache() {
  cache = null;
}
