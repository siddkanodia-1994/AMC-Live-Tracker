// Which RTA services each AMC's mutual fund schemes, keyed by the AMC Live AUM Tracker's slug.
// Source: AMFI member pages ("Name(s) of Registrar and Transfer Agent"), checked 24-Nov-2026;
// cross-checked with the CAMS / KFintech client lists. Listed = NSE ticker of the AMC itself.
import type { RtaKey } from "./quarterly";
import { RTA_SHARE } from "./rtaShare";

export interface AmcRta {
  rta: RtaKey;
  listed?: string;
  source: string;
  url?: string;
  confidence: "high" | "medium" | "low";
  note?: string;
}

const amfi = (mfid: number) => `https://portal.amfiindia.com/amfiMembers.aspx?mfid=${mfid}`;

export const AMC_RTA: Record<string, AmcRta> = {
  "hdfc-mutual-fund": { rta: "CAMS", listed: "HDFCAMC", source: "AMFI", url: amfi(9), confidence: "high" },
  "icici-prudential-mutual-fund": { rta: "CAMS", listed: "ICICIAMC", source: "AMFI", url: amfi(20), confidence: "high" },
  "sbi-mutual-fund": { rta: "CAMS", listed: "SBIFUNDS", source: "AMFI", url: amfi(22), confidence: "high", note: "AMFI also names Datamatics Business Solutions" },
  "nippon-india-mutual-fund": { rta: "KFINTECH", listed: "NAM-INDIA", source: "AMFI", url: amfi(21), confidence: "high" },
  "kotak-mahindra-mutual-fund": { rta: "CAMS", source: "AMFI", url: amfi(17), confidence: "high" },
  "axis-mutual-fund": { rta: "KFINTECH", source: "AMFI", url: amfi(53), confidence: "high" },
  "ppfas-mutual-fund": { rta: "CAMS", source: "AMFI", url: amfi(64), confidence: "high" },
  "mirae-asset-mutual-fund": { rta: "KFINTECH", source: "AMFI", url: amfi(45), confidence: "high" },
  "aditya-birla-sun-life-mutual-fund": { rta: "CAMS", listed: "ABSLAMC", source: "AMFI", url: amfi(3), confidence: "high" },
  "dsp-mutual-fund": { rta: "CAMS", source: "AMFI", url: amfi(6), confidence: "high" },
  "motilal-oswal-mutual-fund": { rta: "KFINTECH", source: "AMFI", url: amfi(55), confidence: "high" },
  "bandhan-mutual-fund": { rta: "CAMS", source: "AMFI", url: amfi(48), confidence: "high" },
  "canara-robeco-mutual-fund": { rta: "KFINTECH", listed: "CRAMC", source: "AMFI", url: amfi(32), confidence: "high" },
  "franklin-templeton-mutual-fund": { rta: "CAMS", source: "AMFI", url: amfi(27), confidence: "high" },
  "invesco-mutual-fund": { rta: "KFINTECH", source: "AMFI", url: amfi(42), confidence: "high" },
  "uti-mutual-fund": { rta: "KFINTECH", listed: "UTIAMC", source: "AMFI", url: amfi(28), confidence: "high" },
  "quant-mutual-fund": { rta: "KFINTECH", source: "AMFI", url: amfi(13), confidence: "high" },
  "hsbc-mutual-fund": { rta: "CAMS", source: "AMFI", url: amfi(37), confidence: "high" },
  "tata-mutual-fund": { rta: "CAMS", source: "AMFI", url: amfi(25), confidence: "high" },
  "sundaram-mutual-fund": { rta: "KFINTECH", source: "AMFI", url: amfi(33), confidence: "high" },
  "edelweiss-mutual-fund": { rta: "KFINTECH", source: "AMFI", url: amfi(47), confidence: "high" },
  "whiteoak-capital-mutual-fund": { rta: "CAMS", source: "AMFI", url: amfi(71), confidence: "high" },
  "mahindra-manulife-mutual-fund": { rta: "CAMS", source: "AMFI", url: amfi(69), confidence: "high" },
  "baroda-bnp-paribas-mutual-fund": { rta: "KFINTECH", source: "AMFI", url: amfi(4), confidence: "high" },
  "pgim-india-mutual-fund": { rta: "KFINTECH", source: "AMFI", url: amfi(58), confidence: "high" },
  "bajaj-finserv-mutual-fund": { rta: "KFINTECH", source: "AMFI", url: amfi(75), confidence: "high" },
  "helios-mutual-fund": { rta: "CAMS", source: "AMFI", url: amfi(76), confidence: "high" },
  "union-mutual-fund": { rta: "CAMS", source: "AMFI", url: amfi(61), confidence: "high" },
  "lic-mutual-fund": { rta: "KFINTECH", source: "AMFI", url: amfi(18), confidence: "high" },
  "bank-of-india-mutual-fund": { rta: "KFINTECH", source: "AMFI", url: amfi(46), confidence: "high" },
  "abakkus-mutual-fund": { rta: "KFINTECH", source: "AMFI", url: amfi(85), confidence: "high" },
  "iti-mutual-fund": { rta: "KFINTECH", source: "AMFI", url: amfi(70), confidence: "high" },
  "360-one-mutual-fund": { rta: "CAMS", source: "AMFI", url: amfi(62), confidence: "high" },
  "jm-financial-mutual-fund": { rta: "KFINTECH", source: "AMFI", url: amfi(16), confidence: "high" },
  "trust-mutual-fund": { rta: "KFINTECH", source: "AMFI", url: amfi(72), confidence: "high" },
  "old-bridge-mutual-fund": { rta: "KFINTECH", source: "AMFI", url: amfi(78), confidence: "high" },
  "nj-mutual-fund": { rta: "KFINTECH", source: "AMFI", url: amfi(73), confidence: "high" },
  "jio-blackrock-mutual-fund": { rta: "CAMS", source: "AMFI", url: amfi(82), confidence: "high" },
  "groww-mutual-fund": { rta: "KFINTECH", source: "AMFI", url: amfi(63), confidence: "high" },
  "samco-mutual-fund": { rta: "KFINTECH", source: "AMFI", url: amfi(74), confidence: "high" },
  "quantum-mutual-fund": { rta: "KFINTECH", source: "AMFI", url: amfi(41), confidence: "high" },
  "taurus-mutual-fund": { rta: "CAMS", source: "AMFI", url: amfi(26), confidence: "high", note: "moved from KFintech to CAMS on 15-Sep-2025" },
  "the-wealth-company-mutual-fund": { rta: "KFINTECH", source: "AMFI", url: amfi(83), confidence: "high" },
  "navi-mutual-fund": { rta: "CAMS", source: "AMFI", url: amfi(54), confidence: "high" },
  "capitalmind-mutual-fund": { rta: "KFINTECH", source: "AMFI", url: amfi(81), confidence: "high" },
  "shriram-mutual-fund": { rta: "CAMS", source: "AMFI", url: amfi(67), confidence: "high" },
  "zerodha-mutual-fund": { rta: "CAMS", source: "AMFI", url: amfi(77), confidence: "high", note: "Zerodha CASE" },
  "unifi-mutual-fund": { rta: "CAMS", source: "AMFI", url: amfi(79), confidence: "high" },
  "alphagrep-mutual-fund": { rta: "CAMS", source: "AMFI", url: amfi(86), confidence: "high" },
  // Names used in the AMC tracker's history: a renamed house, and SIF brands (assumed on the parent AMC's RTA)
  "zerodha-case-mutual-fund": { rta: "CAMS", source: "AMFI", url: amfi(77), confidence: "high", note: "Zerodha CASE (tracker history name)" },
  "360-one-dynasif": { rta: "CAMS", source: "Parent AMC", confidence: "medium", note: "SIF of 360 ONE MF" },
  "bandhan-arudha-sif": { rta: "CAMS", source: "Parent AMC", confidence: "medium", note: "SIF of Bandhan MF" },
  "edelweiss-altiva-sif": { rta: "KFINTECH", source: "Parent AMC", confidence: "medium", note: "SIF of Edelweiss MF" },
  "icici-pru-isif": { rta: "CAMS", source: "Parent AMC", confidence: "medium", note: "SIF of ICICI Prudential MF" },
  "iti-diviniti-sif": { rta: "KFINTECH", source: "Parent AMC", confidence: "medium", note: "SIF of ITI MF" },
  "quant-qsif": { rta: "KFINTECH", source: "Parent AMC", confidence: "medium", note: "SIF of Quant MF" },
  "titanium-sif": { rta: "CAMS", source: "Parent AMC", confidence: "medium", note: "SIF of Tata MF" },
  "union-arthaya-sif": { rta: "CAMS", source: "Parent AMC", confidence: "medium", note: "SIF of Union MF" },
  "wealth-company-wsif": { rta: "KFINTECH", source: "Parent AMC", confidence: "medium", note: "SIF of The Wealth Company MF" },
};

/** RTA equity AUM market share as reported (KFin take-rate model, Sep-26 equity share; CAMS = 100% − KFintech). */
export const RTA_EQUITY_SHARE = {
  value: { CAMS: 0.672, KFINTECH: 0.328 } as Record<RtaKey, number>,
  source: "Sep-26 equity share from the KFin take-rate sheet of the CAMS / KFintech workbook (KFintech 32.8%, CAMS = 100% − KFintech)",
};

/**
 * Total MF AUM serviced by each RTA (all categories incl. liquid and ETFs), quarter average, ₹ Cr,
 * and the workbook's equity (incl. hybrid & solution) share of it. From the CAMS / KFintech workbook,
 * take-rate sheets: CAMS reported AAUM (MOSL), KFintech AAUM (factsheet), Sep-26 quarter.
 */
export const RTA_TOTAL_AAUM = {
  period: "Sep-26 qtr",
  // CAMS as reported (MOFSL); KFintech = AMFI industry AAUM − CAMS, so the two always add up to the industry
  value: (() => {
    const r = RTA_SHARE[RTA_SHARE.length - 1];
    return { CAMS: r.reported.CAMS * 1e5, KFINTECH: r.industryCr - r.reported.CAMS * 1e5 };
  })() as Record<RtaKey, number>,
  workbookEquityShare: { CAMS: 0.5987, KFINTECH: 0.5954 } as Record<RtaKey, number>,
  source: "CAMS / KFintech workbook, CAMS reported AAUM per MOSL; KFintech = AMFI industry AAUM − CAMS, Sep-26 quarter",
};

/** Normalised fund-house name, to match AMFI names ("quant Mutual Fund") to the AMC tracker's. */
export const amcKey = (name: string) =>
  name
    .toLowerCase()
    .replace(/mutual ?fund|\bmf\b/g, "")
    .replace(/[^a-z0-9]/g, "");
