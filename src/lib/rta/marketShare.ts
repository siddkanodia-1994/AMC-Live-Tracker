// RTA market share and TTM revenue, saved for everyone in Supabase (app_settings "market_share").
// CAMS share is typed; KFintech is 100 − CAMS. Used by the AUM Predictor for the blended yield.
export interface MarketShare {
  camsShare: number; // % of industry AUM serviced by CAMS
  rev: { CAMS: number; KFINTECH: number }; // TTM MF revenue, Rs Cr (CAMS asset-based MF; KFintech MF Solutions)
  opexQ: { CAMS: number; KFINTECH: number }; // average quarterly opex excl. depreciation, Rs Cr
}
export interface SavedMarketShare extends MarketShare {
  savedAt: string | null;
}

export const DEFAULT_MARKET_SHARE: MarketShare = { camsShare: 67, rev: { CAMS: 1171, KFINTECH: 892.3 }, opexQ: { CAMS: 224, KFINTECH: 241 } }; // Sep-26 quarter run rates

const n = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : null);

/** Strictly validate an untrusted value; null if anything is off. */
export function parseMarketShare(v: unknown): MarketShare | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const r = (o.rev ?? {}) as Record<string, unknown>;
  const camsShare = n(o.camsShare, 0, 100), cams = n(r.CAMS, 0, 1e6), kfin = n(r.KFINTECH, 0, 1e6);
  if (camsShare == null || cams == null || kfin == null) return null;
  // opex added later: values saved before it fall back to the defaults
  const ox = (o.opexQ ?? DEFAULT_MARKET_SHARE.opexQ) as Record<string, unknown>;
  const oc = n(ox.CAMS, 0, 1e5), ok = n(ox.KFINTECH, 0, 1e5);
  if (oc == null || ok == null) return null;
  return { camsShare, rev: { CAMS: cams, KFINTECH: kfin }, opexQ: { CAMS: oc, KFINTECH: ok } };
}

export const shareOf = (m: MarketShare, company: string) => (company === "CAMS" ? m.camsShare : 100 - m.camsShare) / 100;
