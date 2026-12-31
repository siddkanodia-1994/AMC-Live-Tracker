/* eslint-disable react-hooks/set-state-in-effect -- port: verbatim from rta-live-aum-tracker (no lint config there; these rules postdate it); left unchanged so it behaves exactly as the old site. */
"use client";
// Ported from saketmehrotratusk/rta-live-aum-tracker @ 08f8f47, updated to b4de19d (components/RtaAnalytics.tsx). Changes, all marked
// "port:": imports point at src/lib/rta; Saves post to /api/rta/*; the shell takes AMC Analytics' group
// row (AUM | SCORE | RTA), font variables and a reload callback (in place of router.refresh()). In every
// ported .tsx, a JSX text line's leading space after an element is written {" "} (Next 16 drops it otherwise).
import { useEffect, useMemo, useState } from "react";
import { BASES, BASIS_LABEL, BASIS_UNIT, industryBasis, joined, joinedSeries, type Basis, type Dataset, type ViewBasis } from "@/lib/rta/data";
import { rtaAmcSeries, type AmcHistory } from "@/lib/rta/amcHistory";
import AmcAum from "./sections/AmcAum";
import { computeFit, type FitSettings } from "@/lib/rta/fit";
import { describeView, sameView, type CompanyKey, type DashboardView, type SavedView, type Section } from "@/lib/rta/view";
import type { SavedValuation, SdLevels, ValuationConfig, WeightsDefault } from "@/lib/rta/valuation";
import type { SavedMarketShare } from "@/lib/rta/marketShare";
import type { SavedForecast } from "@/lib/rta/forecast";
import { projectYears } from "@/lib/rta/projection";
import { fmtDow, inr } from "@/lib/rta/stats";
import AumSummary from "./sections/AumSummary";
import Predictor from "./sections/Predictor";
import QuarterPredictor from "./sections/QuarterPredictor";
import AmcMapping from "./sections/AmcMapping";
import Notes from "./sections/Notes";
import MarketShare from "./sections/MarketShare";
import Yields from "./sections/Yields";
import type { KfinSotp } from "@/lib/rta/sotp";
import MarketShareConsolidated from "./sections/MarketShareConsolidated";
import type { AmcAaum, AmcAumRow } from "@/lib/rta/load";
import Ratio from "./sections/Ratio";
import Regression from "./sections/Regression";
import Valuation from "./sections/Valuation";
import IndustrySip from "./sections/IndustrySip";
import type { IndustryFlows } from "@/lib/rta/industryFlows";
import { FitBar } from "./ui";
import DebtRate from "./DebtRate";
import { useLive } from "@/lib/rta/useLive";
import { withLive } from "@/lib/rta/live";

// Sections where the "AMC-wise" basis (the RTA's own equity AUM) applies; the rest use industry AUM.
const AMC_BASIS_SECTIONS: Section[] = ["ratio", "regression", "valuation", "sip"];

const NAV: { key: Section; label: string; icon: React.ReactNode; grey?: boolean }[] = [
  {
    key: "summary",
    label: "AUM Summary",
    icon: (
      <>
        <rect x="3" y="4" width="18" height="16" />
        <path d="M3 9h18M3 14h18M9 4v16" />
      </>
    ),
  },
  {
    key: "amcaum",
    label: "AMC-wise AUM",
    icon: (
      <>
        <path d="M4 20V8M9 20V4M14 20v-9M19 20v-5" />
        <path d="M2 20h20" />
      </>
    ),
  },
  {
    key: "sip",
    label: "Industry SIP",
    icon: (
      <>
        <path d="M4 20h16M6 16v-3M10 16V9M14 16v-5M18 16V6" />
      </>
    ),
  },
  { key: "predictor", label: "AUM Predictor", icon: <path d="M2 12h4l3-7 4 14 3-7h6" /> },
  {
    key: "share",
    label: "Market Share",
    icon: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 3v9l6.4 6.4" />
      </>
    ),
  },  {
    key: "yields",
    label: "Yields",
    icon: (
      <>
        <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
      </>
    ),
  },

  {
    key: "ratio",
    label: "Ratio",
    icon: (
      <>
        <path d="M19 5L5 19" />
        <circle cx="7" cy="7" r="2.5" />
        <circle cx="17" cy="17" r="2.5" />
      </>
    ),
  },
  { key: "regression", label: "Regression", icon: <path d="M3 17l6-6 4 4 8-8M15 7h6v6" /> },
  { key: "valuation", label: "Valuation Model", icon: <path d="M12 2l9 5v10l-9 5-9-5V7z" /> },
  {
    key: "quarters",
    label: "Quarter Predictor",
    grey: true,
    icon: (
      <>
        <rect x="3" y="5" width="18" height="16" />
        <path d="M3 10h18M8 3v4M16 3v4M8 15h3M13 15h3" />
      </>
    ),
  },
  {
    key: "amcs",
    label: "AMC Mapping",
    grey: true,
    icon: (
      <>
        <circle cx="6" cy="12" r="2.5" />
        <circle cx="18" cy="6" r="2.5" />
        <circle cx="18" cy="18" r="2.5" />
        <path d="M8.3 11l7.4-4M8.3 13l7.4 4" />
      </>
    ),
  },
  {
    key: "notes",
    label: "Other Notes",
    grey: true,
    icon: (
      <>
        <path d="M6 3h9l4 4v14H6z" />
        <path d="M15 3v4h4M9 12h7M9 16h7" />
      </>
    ),
  },
];

const TITLES: Record<Section, string> = {
  summary: "AUM Summary",
  sip: "Industry SIP",
  amcaum: "AMC-wise AUM",
  predictor: "AUM Predictor",
  share: "Market Share",
  yields: "Yields",
  quarters: "Quarter Predictor",
  amcs: "AMC Mapping",
  notes: "Other Notes",
  ratio: "Ratio",
  regression: "Regression",
  valuation: "Valuation Model",
};

/** Last price and day change for an RTA tab (live price vs Yahoo's previous close in market hours). */
function tabQuote(d: Dataset, live: ReturnType<typeof useLive>) {
  const { ds } = withLive(d, live);
  const last = ds.prices[ds.prices.length - 1];
  const prev = ds.prices[ds.prices.length - 2];
  const q = live.status === "ok" && live.d === last.d ? live.quotes[ds.company.key] : undefined;
  return { last: last.c, chg: q?.prevClose ? last.c / q.prevClose - 1 : last.c / prev.c - 1 };
}

export default function RtaAnalytics({
  datasets,
  defaultView,
  valuations,
  marketShare,
  forecast,
  amc,
  aaum,
  sotp,
  sdDefault,
  weightsDefault,
  flows,
  amcHist,
  groups,
  shellClass = "",
  onReload,
}: {
  // port: AMC Analytics' AUM | SCORE | RTA row, its font variables, and a data re-read after a debt-rate save
  groups?: React.ReactNode;
  shellClass?: string;
  onReload?: () => void;
  flows: IndustryFlows;
  amcHist: AmcHistory | null;
  sotp: KfinSotp | null;
  sdDefault: SdLevels;
  weightsDefault: WeightsDefault;
  datasets: Dataset[];
  defaultView: SavedView;
  valuations: Record<string, SavedValuation>;
  marketShare: SavedMarketShare;
  forecast: SavedForecast;
  amc: { d: string | null; rows: AmcAumRow[] };
  aaum: AmcAaum;
}) {
  const live = useLive();
  const [company, setCompany] = useState<CompanyKey>(defaultView.company);
  const stored = datasets.find((d) => d.company.key === company) ?? datasets[0];
  const { ds, isLive } = useMemo(() => withLive(stored, live), [stored, live]);
  // Every visitor starts from the shared default view; Save makes the current view the default for everyone.
  const [saved, setSavedView] = useState<SavedView>(defaultView);
  const [section, setSection] = useState<Section>(defaultView.section);
  const [basis, setBasisRaw] = useState<ViewBasis>(defaultView.basis);
  // The industry basis (Total / Equity) the industry-share sections keep while "AMC-wise" is on for the price-vs-AUM ones
  const [indBasis, setIndBasis] = useState<Basis>(defaultView.basis === "amc" ? "tot" : industryBasis(defaultView.basis));
  const setBasis = (b: ViewBasis) => {
    setBasisRaw(b);
    if (b !== "amc") setIndBasis(industryBasis(b));
  };
  const [s, setFitS] = useState<FitSettings>(defaultView.fit);
  const [rail, setRail] = useState(false);
  // Valuation Model inputs per RTA: shared saved copy + this screen's working copy (kept across section/RTA switches)
  const [valSavedAll, setValSavedAll] = useState<Record<string, SavedValuation>>(valuations);
  const [valCfgAll, setValCfgAll] = useState<Record<string, ValuationConfig>>(valuations);
  // Shared default SD levels (RTAs without their own follow it): saved copy + working copy
  const [sdDefSaved, setSdDefSaved] = useState<SdLevels>(sdDefault);
  const [sdDef, setSdDef] = useState<SdLevels>(sdDefault);
  // Shared default weights (Ratio / Best fit / PE / Mcap-Sales), same pattern
  const [wDefSaved, setWDefSaved] = useState<WeightsDefault>(weightsDefault);
  const [wDef, setWDef] = useState<WeightsDefault>(weightsDefault);
  const [msSaved, setMsSaved] = useState<SavedMarketShare>(marketShare);
  const [consol, setConsol] = useState(false); // Market Share only: CAMS + KFintech side by side
  const showConsol = consol && section === "share";
  const [amcBoth, setAmcBoth] = useState(true); // AMC-wise AUM only: industry + CAMS + KFintech together
  const showBoth = amcBoth && section === "amcaum";
  const [fcSaved, setFcSaved] = useState<SavedForecast>(forecast);
  const valSaved = valSavedAll[company];
  const valCfg = valCfgAll[company];
  const setValCfg = (f: (c: ValuationConfig) => ValuationConfig) => setValCfgAll((all) => ({ ...all, [company]: f(all[company]) }));
  const setFit = (p: Partial<FitSettings>) => setFitS({ ...s, ...p });
  const current: DashboardView = { company, basis, section, fit: s };
  const dirty = !sameView(current, saved);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const viewKey = JSON.stringify(current);
  useEffect(() => setSaveMsg(null), [viewKey]); // a new change replaces the last save message
  async function saveView() {
    setSaving(true);
    setSaveMsg(null);
    try {
      const r = await fetch("/api/rta/default-view", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(current) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Save failed");
      setSavedView(j as SavedView);
      setSaveMsg("Saved as the default view for everyone");
    } catch (e) {
      setSaveMsg(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  // Industry-share sections use industry AUM; with "AMC-wise" on they keep the last Total / Equity choice.
  const ib: Basis = basis === "amc" ? indBasis : industryBasis(basis);
  const all = useMemo(() => joined(ds, ib), [ds, ib]);
  // This RTA's own equity AUM, AMC-wise (sum of its AMC clients), spliced on industry × share before the tracker's AMC-wise history.
  const amcSeries = useMemo(() => (amcHist ? rtaAmcSeries(amcHist, company) : null), [amcHist, company]);
  const amcOn = basis === "amc" && !!amcSeries;
  // Price-vs-AUM sections (Ratio, Regression, Valuation's Ratio / Best fit, Industry SIP's Ratio)
  const allFit = useMemo(() => (amcOn && amcSeries ? joinedSeries(ds, amcSeries.rows) : all), [amcOn, amcSeries, ds, all]);
  const fitUnit = amcOn ? `${ds.company.ticker} equity AUM (AMC-wise)` : `industry ${BASIS_UNIT[ib]}`;
  // FY28E–FY30E PAT / revenue from the saved Quarter + Annual Predictor assumptions, for the Valuation Model.
  const niftyNow = ds.prices[ds.prices.length - 1].nifty;
  const projected = useMemo(
    () => projectYears(all, ds.aum, ib, company, fcSaved, msSaved, niftyNow),
    [all, ds.aum, ib, company, fcSaved, msSaved, niftyNow],
  );
  const fit = useMemo(() => computeFit(allFit, s), [allFit, s]);
  const modelledN = useMemo(() => {
    if (!fit) return 0;
    if (amcOn && amcSeries) return fit.rows.filter((r) => r.d < amcSeries.from).length; // days before AMC-wise history
    const rep = new Set(ds.aum.filter((a) => a.rep).map((a) => a.d));
    return fit.rows.filter((r) => !rep.has(r.d)).length;
  }, [ds, fit, amcOn, amcSeries]);

  const prices = ds.prices;
  const last = prices[prices.length - 1];
  const prev = prices[prices.length - 2];
  // Day change: vs Yahoo's previous close when live (stored history may lag until the EOD job catches up)
  const liveQ = live.status === "ok" && live.d === last.d ? live.quotes[ds.company.key] : undefined;
  const dayChg = liveQ?.prevClose ? last.c / liveQ.prevClose - 1 : last.c / prev.c - 1;
  const priceNote = isLive ? "live" : "close";
  const lastAum = ds.aum[ds.aum.length - 1][ib];
  const savedAtTxt = saved.savedAt
    ? new Date(saved.savedAt).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : null;
  const savedNote = dirty
    ? `Unsaved changes · default is ${describeView(saved)}`
    : `On the default view${savedAtTxt ? ` · saved ${savedAtTxt}` : ""}`;

  const showFitBar = section === "ratio" || section === "regression";

  return (
    <div className={`aa aa-rta ${shellClass}${rail ? " is-nav-rail" : ""}`}>
      <aside className="aa-side" id="aa-side">
        <div className="aa-brand">
          <span className="aa-brand-mark" aria-hidden="true">
            R
          </span>
          <div className="aa-brand-text">
            <span className="aa-brand-title">RTA ANALYTICS</span>
            <span className="aa-brand-sub">INDUSTRY AUM INTELLIGENCE</span>
          </div>
          <button
            type="button"
            className="aa-collapse"
            aria-controls="aa-side"
            aria-expanded={!rail}
            aria-label={rail ? "Show the section menu" : "Hide the section menu"}
            title={rail ? "Show menu" : "Hide menu"}
            onClick={() => setRail((v) => !v)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={rail ? "M9 6l6 6-6 6" : "M15 6l-6 6 6 6"} />
            </svg>
          </button>
        </div>
        {groups /* port */}
        <nav aria-label="RTA Analytics sections">
          <ul className="aa-nav">
            {NAV.map((n) => (
              <li key={n.key}>
                <button type="button" className={`aa-nav-btn${n.grey ? " is-grey" : ""}`} aria-current={section === n.key ? "page" : undefined} onClick={() => setSection(n.key)}>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    {n.icon}
                  </svg>
                  <span className="aa-nav-label">{n.label}</span>
                </button>
              </li>
            ))}
          </ul>
        </nav>
      </aside>

      <div className="aa-main">
        <div className="aa-strip">
          <span className="aa-strip-label">Industry {BASIS_UNIT[ib]}</span>
          <span className="aa-chip">
            <span className="aa-chip-key">INDUSTRY</span>
            <span className="aa-chip-val">₹{inr(lastAum)} Cr</span>
            <span className="aa-chip-note">
              {fmtDow(last.d)} · {isLive ? "live, NIFTY 500-linked" : last.d === ds.aum[ds.aum.length - 1].d && ds.aum[ds.aum.length - 1].rep ? "month-end actual" : "modelled"}
            </span>
          </span>
          <span className="aa-chip">
            <span className="aa-chip-key">{ds.company.ticker}</span>
            <span className="aa-chip-val">₹{inr(last.c, 2)}</span>
            {isLive ? <span className="aa-live">LIVE</span> : <span className="aa-chip-note">LAST CLOSE</span>}
          </span>
          <span className="aa-aumctl">
          <span className="aa-chip" role="group" aria-label="AUM basis" style={{ gap: 4, padding: "3px 4px" }} hidden={section === "summary" || section === "amcaum" || showFitBar}>
            {BASES.filter((b) => b !== "amc" || AMC_BASIS_SECTIONS.includes(section)).map((b) => (
              <button
                key={b}
                type="button"
                aria-pressed={(AMC_BASIS_SECTIONS.includes(section) ? basis : ib) === b}
                onClick={() => setBasis(b)}
                className="aa-basis-btn"
                title={b === "amc" ? "This RTA's own equity AUM: the sum of the AMCs it services (AMC tracker, AMC-wise from Jan-26; industry × share before)" : undefined}
                data-on={(AMC_BASIS_SECTIONS.includes(section) ? basis : ib) === b ? "1" : undefined}
              >
                {BASIS_LABEL[b]}
              </button>
            ))}
          </span>
          <DebtRate rate={stored.debtRate} onSaved={onReload /* port */} />
          </span>
          <span className="aa-save" title={dirty ? `Default for everyone: ${describeView(saved)}` : "This is the default view for everyone"}>
            <button type="button" className="aa-btn" disabled={!dirty || saving} onClick={saveView}>
              {saving ? "Saving..." : "Save view"}
            </button>
            <span className="aa-save-note">{saveMsg ?? savedNote}</span>
          </span>
        </div>

        <h2 className="aa-title">{TITLES[section]}</h2>
        <div className="aa-body">
          <div className="pl-ledger">
            <div className="pl-tabs" role="tablist" aria-label="RTA" hidden={section === "summary"}>
              {datasets.map((d) => {
                const key = d.company.key as CompanyKey;
                const on = key === company && !showConsol && !showBoth;
                const t = on ? { last: last.c, chg: dayChg } : tabQuote(d, live);
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    tabIndex={on ? 0 : -1}
                    title={d.company.name}
                    className={`pl-tab${on ? " is-active" : ""}`}
                    onClick={() => {
                      setConsol(false);
                      if (section === "amcaum") setAmcBoth(false);
                      setCompany(key);
                    }}
                  >
                    {d.company.ticker}
                    <span className="pl-tab-px">
                      ₹{inr(t.last, 2)}
                      <span className={`pl-tab-chg ${t.chg >= 0 ? "pl-tab-chg--pos" : "pl-tab-chg--neg"}`}>{(t.chg * 100).toFixed(1)}%</span>
                    </span>
                  </button>
                );
              })}
              {section === "share" && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={showConsol}
                  tabIndex={showConsol ? 0 : -1}
                  title="CAMS and KFintech side by side"
                  className={`pl-tab${showConsol ? " is-active" : ""}`}
                  onClick={() => setConsol(true)}
                >
                  Consolidated
                  <span className="pl-tab-px">CAMS + KFin</span>
                </button>
              )}
              {section === "amcaum" && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={showBoth}
                  tabIndex={showBoth ? 0 : -1}
                  title="Industry, CAMS and KFintech side by side"
                  className={`pl-tab${showBoth ? " is-active" : ""}`}
                  onClick={() => setAmcBoth(true)}
                >
                  Both
                  <span className="pl-tab-px">CAMS + KFin</span>
                </button>
              )}
            </div>

            {showFitBar && (
              <FitBar
                aum={{ value: basis, set: (v) => setBasis(v as ViewBasis), options: BASES.map((b) => ({ v: b, l: BASIS_LABEL[b] })) }}
                s={s}
                set={setFit}
                showAumOnly={section === "ratio"}
                savedNote={savedNote}
                dirty={dirty}
                onSave={saveView}
              />
            )}

            {section === "sip" && <IndustrySip flows={flows} ds={ds} all={allFit} ma={s.ma} aumOnly={s.aumOnly} basisUnit={fitUnit} />}
            {section === "amcaum" && <AmcAum hist={amcHist} company={company} both={amcBoth} series={amcSeries} aum={ds.aum} />}
            {section === "summary" && <AumSummary aum={ds.aum} asOf={ds.asOf} debtRate={ds.debtRate} isLive={isLive} />}
            {section === "ratio" && fit && <Ratio fit={fit} s={s} ticker={ds.company.ticker} basisUnit={fitUnit} priceNote={priceNote} />}
            {section === "regression" && fit && <Regression fit={fit} s={s} ticker={ds.company.ticker} modelledN={modelledN} priceNote={priceNote} />}
            {section === "predictor" && <Predictor all={all} s={s} basisUnit={BASIS_UNIT[ib]} company={company} marketShare={msSaved} onShareSaved={setMsSaved} />}
            {section === "quarters" && (
              <QuarterPredictor all={all} aumRows={ds.aum} niftyNow={niftyNow} basis={ib} basisUnit={BASIS_UNIT[ib]} company={company} marketShare={msSaved} forecast={fcSaved} onSaved={setFcSaved} />
            )}
            {section === "notes" && <Notes />}
            {section === "yields" && <Yields company={company} forecast={fcSaved} onSaved={setFcSaved} />}
            {section === "share" &&
              (showConsol ? <MarketShareConsolidated camsShare={msSaved.camsShare} aum={ds.aum} /> : <MarketShare company={company} camsShare={msSaved.camsShare} aum={ds.aum} />)}
            {section === "amcs" && <AmcMapping amc={amc} aaum={aaum} company={company} totalAumNow={ds.aum[ds.aum.length - 1].tot} camsShare={msSaved.camsShare} />}
            {section === "valuation" && (
              <Valuation
                ds={ds}
                all={allFit}
                basisUnit={fitUnit}
                cfg={valCfg}
                setCfg={setValCfg}
                saved={valSaved}
                projected={projected}
                sotp={company === "KFINTECH" ? sotp : null}
                sdDef={sdDef}
                sdDefSaved={sdDefSaved}
                setSdDef={setSdDef}
                wDef={wDef}
                wDefSaved={wDefSaved}
                setWDef={setWDef}
                onWDefSaved={(w) => {
                  setWDefSaved(w);
                  setWDef(w);
                }}
                onSdDefSaved={(l) => {
                  setSdDefSaved(l);
                  setSdDef(l);
                }}
                onSaved={(v) => {
                  setValSavedAll((all) => ({ ...all, [company]: v }));
                  setValCfgAll((all) => ({ ...all, [company]: v }));
                }}
              />
            )}
            {(section === "ratio" || section === "regression") && !fit && <p className="aa-note">Not enough sessions in this range to fit.</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
