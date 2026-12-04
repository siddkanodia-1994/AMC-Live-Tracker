// KFintech core SOTP (MF RTA + Issuer; international valued at zero), from the user's valuation workbook
// ("KFin SOTP FY28-29" tab of https://claude.ai/artifact/KbLJEq17HbjcBr831dL4C1).
// Read by NAMED RANGE through the Claude Docs connector and stored in Supabase app_settings "kfin_sotp";
// the deployed dashboard cannot reach the workbook itself, so the values are as of the last sync (revision + time shown).
export const SOTP_NAMES = [
  "KFin_CorePAT_FY28",
  "KFin_CorePAT_FY29",
  "KFin_CoreEPS_FY28",
  "KFin_CoreEPS_FY29",
  "KFin_CoreEBITDAMargin_FY28",
  "KFin_FV_FY28_Low",
  "KFin_FV_FY28_High",
  "KFin_FV_FY29_Low",
  "KFin_FV_FY29_High",
  "KFin_Price",
  "KFin_ImpliedPE_FY28",
  "KFin_ImpliedPE_FY29",
] as const;
export type SotpName = (typeof SOTP_NAMES)[number];

export interface KfinSotp {
  values: Record<SotpName, number>;
  inputs: {
    marketCapCr: number;
    sharesMn: number;
    netCashCr: number;
    peLow: number;
    peHigh: number;
    taxRate: number;
    mfShare: number;
    costOfEquity: number;
    ttmRevenueCr: number;
    ttmCostsCr: number;
    ttmDaCr: number;
    ttmCorePatCr: number;
    revGrowth: number[];
    opexGrowth: number[];
    da: number[];
  } | null;
  source: { artifact: string; sheet: string; revision: number | null };
  syncedAt: string | null;
}

const fin = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Validate the stored value; null if any named range is missing. */
export function parseSotp(v: unknown): KfinSotp | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const vals = (o.values ?? {}) as Record<string, unknown>;
  const values = {} as Record<SotpName, number>;
  for (const n of SOTP_NAMES) {
    const x = fin(vals[n]);
    if (x == null) return null;
    values[n] = x;
  }
  const s = (o.source ?? {}) as Record<string, unknown>;
  const i = o.inputs as KfinSotp["inputs"] | undefined;
  return {
    values,
    inputs: i && typeof i === "object" ? i : null,
    source: {
      artifact: typeof s.artifact === "string" ? s.artifact : "",
      sheet: typeof s.sheet === "string" ? s.sheet : "KFin SOTP FY28-29",
      revision: fin(s.revision),
    },
    syncedAt: typeof o.syncedAt === "string" ? o.syncedAt : null,
  };
}
