// Ported verbatim from tusk-amc-dashboard @ 8eb55f9 (src/lib/rta-historical.ts) -- AMC Score.
// Keep it identical to the source: the figures must match the old site.

// Historical quarterly segment data from public filings & Tusk RTA Tool
// KFin: actual reported quarterly figures (INR Cr)
// CAMS: derived from monthly AUM/folio data × yield assumptions

export interface HistoricalQuarter {
  label: string;         // e.g. "Q1 FY24"
  fy: number;            // 2024
  q: number;             // 1
  // Revenues in ₹ Cr
  kfin_rev_mf: number;
  kfin_rev_issuer: number;
  kfin_rev_other: number;   // Intl + GBS combined
  kfin_rev_total: number;
  kfin_pat: number;
  // Industry AUM (₹ Lakh Cr) — quarter-end
  industry_aum_lakh_cr: number;
  // CAMS monthly folio data (industry total, in Cr) — quarter-end
  industry_folios_cr: number;
}

// Source: KFin Tech quarterly filings (20250319_KFintech vF.xlsx → "Quarterly" sheet)
// Industry AUM from AMFI monthly data (Data sheet)
// Folios from CAMS Data sheet (industry total)
export const KFIN_HISTORICAL: HistoricalQuarter[] = [
  {
    label: "Q1 FY24", fy: 2024, q: 1,
    kfin_rev_mf: 130.5, kfin_rev_issuer: 23.8, kfin_rev_other: 27.1, // Intl 17.5 + GBS 9.7
    kfin_rev_total: 181.5, kfin_pat: 43,
    industry_aum_lakh_cr: 44.4, industry_folios_cr: 15.2,
  },
  {
    label: "Q2 FY24", fy: 2024, q: 2,
    kfin_rev_mf: 143.0, kfin_rev_issuer: 34.6, kfin_rev_other: 31.4, // Intl 22.5 + GBS 8.9
    kfin_rev_total: 209.0, kfin_pat: 61,
    industry_aum_lakh_cr: 47.0, industry_folios_cr: 16.0,
  },
  {
    label: "Q3 FY24", fy: 2024, q: 3,
    kfin_rev_mf: 151.5, kfin_rev_issuer: 37.5, kfin_rev_other: 29.7, // Intl 21.6 + GBS 8.1
    kfin_rev_total: 218.7, kfin_pat: 67,
    industry_aum_lakh_cr: 50.8, industry_folios_cr: 16.8,
  },
  {
    label: "Q4 FY24", fy: 2024, q: 4,
    kfin_rev_mf: 161.4, kfin_rev_issuer: 31.5, kfin_rev_other: 35.4, // Intl 27.2 + GBS 8.2
    kfin_rev_total: 228.3, kfin_pat: 74,
    industry_aum_lakh_cr: 53.4, industry_folios_cr: 17.5,
  },
  {
    label: "Q1 FY25", fy: 2025, q: 1,
    kfin_rev_mf: 174.3, kfin_rev_issuer: 26.7, kfin_rev_other: 36.5, // Intl 27.3 + GBS 9.2
    kfin_rev_total: 237.6, kfin_pat: 68,
    industry_aum_lakh_cr: 61.2, industry_folios_cr: 19.1,
  },
  {
    label: "Q2 FY25", fy: 2025, q: 2,
    kfin_rev_mf: 198.3, kfin_rev_issuer: 41.8, kfin_rev_other: 40.3, // Intl 32.4 + GBS 8.0
    kfin_rev_total: 280.5, kfin_pat: 89,
    industry_aum_lakh_cr: 68.0, industry_folios_cr: 21.1,
  },
  {
    label: "Q3 FY25", fy: 2025, q: 3,
    kfin_rev_mf: 208.2, kfin_rev_issuer: 43.9, kfin_rev_other: 37.9, // Intl 32.9 + GBS 5.0
    kfin_rev_total: 290.0, kfin_pat: 90,
    industry_aum_lakh_cr: 67.9, industry_folios_cr: 22.6,
  },
  {
    label: "Q4 FY25", fy: 2025, q: 4,
    kfin_rev_mf: 199.1, kfin_rev_issuer: 42.4, kfin_rev_other: 46.9, // Intl 41.2 + GBS 5.7
    kfin_rev_total: 282.7, kfin_pat: 85,
    industry_aum_lakh_cr: 66.7, industry_folios_cr: 23.5,
  },
  {
    label: "Q1 FY26", fy: 2026, q: 1,
    kfin_rev_mf: 204.4, kfin_rev_issuer: 33.0, kfin_rev_other: 43.7, // Intl 36.6 + GBS 7.1
    kfin_rev_total: 274.1, kfin_pat: 77,
    industry_aum_lakh_cr: 74.4, industry_folios_cr: 23.8,
  },
];

// CAMS: we derive quarterly revenue from AUM × yield assumptions
// These are the CAMS-specific parameters from filings (20250319_CAMS vF.xlsx)
export const CAMS_PARAMS = {
  mf_market_share: 0.66,           // 66% of industry AUM serviced
  mf_yield_per_lakh_cr_quarterly: 0.000347 / 4,  // Annual yield / 4 → quarterly
  issuer_market_share: 0.34,       // 34% of total folios
  issuer_yield_per_folio: 11,      // ₹11 per folio per quarter
  other_rev_contribution: 0.20,    // ~20% of total rev from other segments
  pat_margin: 0.32,                // 32% PAT margin
};

// For CAMS historical quarters, we derive from KFin historical AUM/folio data
// combined with CAMS yield parameters
export function deriveCamsQuarter(h: HistoricalQuarter): {
  cams_rev_mf: number; cams_rev_issuer: number; cams_rev_other: number;
  cams_rev_total: number; cams_pat: number;
} {
  const p = CAMS_PARAMS;
  // MF revenue: AUM × market share × yield (₹ Cr)
  const cams_aum = h.industry_aum_lakh_cr * p.mf_market_share;
  const cams_rev_mf = cams_aum * 100000 * p.mf_yield_per_lakh_cr_quarterly; // AUM in Cr × yield
  // Issuer: folios × share × yield → ₹ Cr
  const cams_folios = h.industry_folios_cr * p.issuer_market_share;
  const cams_rev_issuer = (cams_folios * 1e7 * p.issuer_yield_per_folio) / 1e7; // back to Cr
  // Other: derive from MF + Issuer using contribution ratios
  const mfAndIssuer = cams_rev_mf + cams_rev_issuer;
  const mfAndIssuerShare = 1 - p.other_rev_contribution;
  const cams_rev_total = mfAndIssuer / mfAndIssuerShare;
  const cams_rev_other = cams_rev_total - mfAndIssuer;
  const cams_pat = cams_rev_total * p.pat_margin;
  return { cams_rev_mf, cams_rev_issuer, cams_rev_other, cams_rev_total, cams_pat };
}
