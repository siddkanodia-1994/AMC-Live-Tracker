import type { NextConfig } from "next";
import { checkAnonKey } from "./src/lib/score/anon-key";

// NEXT_PUBLIC_* values are inlined into every visitor's JavaScript, so a
// service-role key pasted into the AMC Score variable would leak even though
// the client refuses to use it. Fail the build instead. Unset is fine: SCORE
// then shows a "not connected" notice and nothing else changes.
const scoreKey = process.env.NEXT_PUBLIC_AMC_SCORE_SUPABASE_ANON_KEY;
if (scoreKey) {
  const check = checkAnonKey(scoreKey);
  if (!check.ok) throw new Error(`NEXT_PUBLIC_AMC_SCORE_SUPABASE_ANON_KEY must be the AMC Score anon key (${check.reason}); refusing to build.`);
}

const nextConfig: NextConfig = {
  // Loaded from node_modules at runtime rather than bundled: the AMFI cron
  // step reads PDF text through it exactly as it was verified under Node.
  serverExternalPackages: ["unpdf"],
};

export default nextConfig;
