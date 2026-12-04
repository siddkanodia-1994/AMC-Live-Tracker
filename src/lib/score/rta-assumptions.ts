// Ported verbatim from tusk-amc-dashboard @ 8eb55f9 (src/lib/rta-assumptions.ts) -- AMC Score.
// Keep it identical to the source: the figures must match the old site.

// RTA Predictor — Assumptions Schema & Defaults
// All rates in bps unless noted. Revenue in ₹ Cr.

export interface RTAAssumptions {
  // === KFin ===
  kfin_mf_share: number;           // % (e.g. 31 = 31%)
  kfin_mf_take_rate_bps: number;   // bps on AUM
  kfin_folios_cr: number;          // Total folios (Cr) — latest baseline
  kfin_yield_per_folio: number;    // INR per folio per quarter
  kfin_other_rev_cr: number;       // ₹ Cr per quarter (international + GBS + other)
  kfin_pat_margin: number;         // %

  // === CAMS ===
  cams_mf_share: number;           // %
  cams_mf_take_rate_bps: number;   // bps
  cams_folios_cr: number;          // Total folios (Cr) — latest baseline
  cams_yield_per_folio: number;    // INR per folio per quarter
  cams_other_rev_cr: number;       // ₹ Cr per quarter (AIF/PMS/other)
  cams_pat_margin: number;         // %

  // === QoQ Growth Assumptions (all in %) ===
  aum_growth_qoq_pct: number;     // Industry AUM QoQ growth
  kfin_issuer_folios_growth_qoq_pct: number;  // KFin folios QoQ growth
  kfin_other_rev_growth_qoq_pct: number;      // KFin other revenue QoQ growth
  cams_issuer_folios_growth_qoq_pct: number;  // CAMS folios QoQ growth
  cams_other_rev_growth_qoq_pct: number;      // CAMS other revenue QoQ growth

  // === Forecast ===
  forecast_quarters: number;       // # quarters to forecast (default 8)
}

// Defaults calibrated from public filings & analyst estimates
export const DEFAULT_ASSUMPTIONS: RTAAssumptions = {
  // KFin — ~31% MF market share, lower take rate
  kfin_mf_share: 31,
  kfin_mf_take_rate_bps: 2.8,
  kfin_folios_cr: 8.1,            // ~34% of 23.8 Cr industry folios
  kfin_yield_per_folio: 9.5,
  kfin_other_rev_cr: 43.7,        // Latest Q1 FY26: Intl 36.6 + GBS 7.1
  kfin_pat_margin: 27,

  // CAMS — ~69% MF market share, slightly higher take rate
  cams_mf_share: 69,
  cams_mf_take_rate_bps: 3.2,
  cams_folios_cr: 8.1,            // ~34% of 23.8 Cr industry folios (CAMS share)
  cams_yield_per_folio: 11,
  cams_other_rev_cr: 15,
  cams_pat_margin: 32,

  // QoQ Growth
  aum_growth_qoq_pct: 4.5,
  kfin_issuer_folios_growth_qoq_pct: 2.5,
  kfin_other_rev_growth_qoq_pct: 3.0,
  cams_issuer_folios_growth_qoq_pct: 2.5,
  cams_other_rev_growth_qoq_pct: 3.0,

  // Forecast
  forecast_quarters: 8,
};

// Indian FY quarters: Q1=Apr-Jun, Q2=Jul-Sep, Q3=Oct-Dec, Q4=Jan-Mar
export type Quarter = { label: string; fy: number; q: number; months: string[] };

// startFY/endFY are full years: 2023 = FY23 (Apr 2022 – Mar 2023)
export function generateFYQuarterTimeline(startFY: number, endFY: number): Quarter[] {
  const quarters: Quarter[] = [];
  for (let fy = startFY; fy <= endFY; fy++) {
    const cy = fy - 1;
    const fyLabel = (fy % 100).toString().padStart(2, "0");
    quarters.push(
      { label: `Q1 FY${fyLabel}`, fy, q: 1, months: [`${cy}-04-01`, `${cy}-05-01`, `${cy}-06-01`] },
      { label: `Q2 FY${fyLabel}`, fy, q: 2, months: [`${cy}-07-01`, `${cy}-08-01`, `${cy}-09-01`] },
      { label: `Q3 FY${fyLabel}`, fy, q: 3, months: [`${cy}-10-01`, `${cy}-11-01`, `${cy}-12-01`] },
      { label: `Q4 FY${fyLabel}`, fy, q: 4, months: [`${fy}-01-01`, `${fy}-02-01`, `${fy}-03-01`] },
    );
  }
  return quarters;
}

// bps to decimal: 3 bps on ₹1L Cr AUM → multiply AUM by (bps / 10000) then by (1/4) for quarterly
export function bpsToQuarterlyDecimal(bps: number): number {
  return (bps / 10000) / 4;
}

// Compute quarterly revenue from AUM (in Cr) and take rate
export function computeMFRevenue(aumCr: number, takeRateBps: number): number {
  return aumCr * bpsToQuarterlyDecimal(takeRateBps);
}

// Compute issuer revenue from total folios (in Cr) × yield per folio (INR)
export function computeIssuerRevenue(foliosCr: number, yieldPerFolio: number): number {
  return (foliosCr * 1e7 * yieldPerFolio) / 1e7; // folios × yield → Cr
}

export interface QuarterlyOutput {
  label: string;
  status: "actual" | "estimate" | "forecast";
  industryAumCr: number;
  // KFin
  kfin_aum_cr: number;
  kfin_rev_mf: number;
  kfin_rev_issuer: number;
  kfin_rev_other: number;
  kfin_rev_total: number;
  kfin_pat: number;
  // CAMS
  cams_aum_cr: number;
  cams_rev_mf: number;
  cams_rev_issuer: number;
  cams_rev_other: number;
  cams_rev_total: number;
  cams_pat: number;
  // How many actual months in this quarter (for real-time)
  actualMonths?: number;
}
