"use client";

import { useState, type ReactNode } from "react";
import {
  LEDGER_WEEKDAYS,
  LEDGER_WINDOWS,
  formatLedgerInr,
  formatLedgerPct,
  ledgerChange,
  type LedgerPeriodKind,
  type LedgerWeekday,
  type LedgerWindow,
  type PeriodLedger,
} from "@/lib/aum/period-ledger";
import { fyNumber, projectFyAverage } from "@/lib/aum/fy-projection";
import { MANUAL_FY_MAX, manualFyValue } from "@/lib/aum/manual-fy-row";
import { saveManualFyValue, saveManualFyYear, saveManualQ4Base, saveManualQ4Value, useManualFyRow } from "@/hooks/use-amc-analytics-inputs";
import { usePrivateMark } from "./private-edits-ui";
import { SavedNumberInput } from "./sections";

// The Period Ledger's three tables (period | weekday | quarter-by-weekday)
// for one AMC, markup and class names as the design system's reference
// renderer so its stylesheet (amc-analytics.css) applies unchanged. The
// row selections are owned by the parent and shared by every AMC tab, as
// the design specifies ("a choice made on one segment applies to every
// segment"). A switch in the band hides the two weekday tables (on by
// default, every visit); the period table keeps its usual width.

export interface LedgerSelections {
  fy: string[];
  q: string[];
  m: string[];
  /** Per weekday: the quarter table's three selectable rows. */
  wq: Record<LedgerWeekday, string[]>;
}

export type LedgerSelectKey = { kind: LedgerPeriodKind; row: number } | { kind: "wq"; day: LedgerWeekday; row: number };

const KIND_NAMES: Record<LedgerPeriodKind, string> = { fy: "Financial year", q: "Quarter", m: "Month" };

function Badge({ change }: { change: number | null }) {
  const p = formatLedgerPct(change);
  return <span className={`pl-chg pl-chg--${p?.tone ?? "neu"}`}>{p?.text ?? "—"}</span>;
}

function DeltaCell({ change }: { change: number | null }) {
  const p = formatLedgerPct(change);
  if (!p) return <td />;
  return <td className={`pl-delta pl-delta--${p.tone}`}>{p.text}</td>;
}

/** "Q4 FY 2027" → "Q4 FY 2026" (the same quarter a year earlier). */
export function yearAgoQuarterLabel(label: string | null | undefined): string | null {
  const m = label?.match(/^Q([1-4]) FY (\d{4})$/);
  return m ? `Q${m[1]} FY ${Number(m[2]) - 1}` : null;
}

/** "Q3 FY 2027" → "Q4 FY 2027"; "Q4 FY 2027" → "Q1 FY 2028". */
export function nextQuarterLabel(label: string | undefined): string | null {
  const m = label?.match(/^Q([1-4]) FY (\d{4})$/);
  if (!m) return null;
  const q = Number(m[1]);
  const fy = Number(m[2]);
  return q === 4 ? `Q1 FY ${fy + 1}` : `Q${q + 1} FY ${fy}`;
}

function Num({ w }: { w: LedgerWindow }) {
  return <span className="pl-num">{formatLedgerInr(w.value)}</span>;
}

function PeriodSelect({
  labels,
  value,
  ariaLabel,
  onChange,
}: {
  labels: string[];
  value: string;
  ariaLabel: string;
  onChange: (label: string) => void;
}) {
  return (
    <select className="pl-sel" aria-label={ariaLabel} value={value} onChange={(e) => onChange(e.target.value)}>
      {[...labels].reverse().map((l) => (
        <option key={l} value={l}>
          {l}
        </option>
      ))}
    </select>
  );
}

function HeaderRow({ cells }: { cells: { text: string; title?: string }[] }) {
  return (
    <tr className="pl-hdr">
      {cells.map((c, i) => (
        <th key={i} scope="col" title={c.title}>
          {c.text}
        </th>
      ))}
    </tr>
  );
}

// One period table (Financial Year / Quarter / Month / Week) for one series.
// The Industry tab shows two side by side (equity, total), sharing the row
// picks and the projection switch.
function PeriodTable({
  model,
  slug,
  selections,
  onSelect,
  projectNext,
}: {
  model: PeriodLedger;
  /** Keys the manual FY figure (the AMC's slug, or the industry series'). */
  slug: string;
  selections: LedgerSelections;
  onSelect: (key: LedgerSelectKey, label: string) => void;
  projectNext: boolean;
}) {
  const lists: Record<LedgerPeriodKind, string[]> = { fy: model.fys, q: model.quarters, m: model.months };
  // The projected next quarter: today's live AUM (the series' latest day,
  // which carries the live overlay) taken as the whole quarter's average.
  const latestQ = model.quarters.at(-1);
  const projLabel = nextQuarterLabel(latestQ);
  const projValue = projectNext && projLabel ? model.tail(1).value : null;
  const showProj = projectNext && projLabel != null;

  // With the projection on, the Financial Year table gains two rows: the
  // current FY's projected average (today's live AUM held for each trading
  // day left in the year), and above it a manually entered later year
  // (FY 2028 by default, label changeable) whose YoY is vs that projection.
  // Above that, a typed Q4 of the same year (Q4 FY 2028, following the year
  // picker), its YoY also vs the current FY's projection.
  const curFyLabel = model.fys.at(-1) ?? null;
  const curFy = fyNumber(curFyLabel);
  const fyProj =
    showProj && curFy != null ? projectFyAverage(model.period("fy", curFyLabel), model.tail(1).value, model.lastDate, curFy) : null;
  const prevFyValue = curFy != null ? model.period("fy", `FY ${curFy - 1}`).value : null;
  const manual = useManualFyRow();
  const markOf = usePrivateMark();
  const manualFy = curFy != null ? Math.max(manual.data.fiscalYear, curFy + 1) : manual.data.fiscalYear;
  const manualValue = manualFyValue(manual.data, manualFy, slug);
  const manualQ4Value = manualFyValue(manual.data, manualFy, slug, "q4");
  const manualYears = curFy != null ? Array.from({ length: Math.max(1, MANUAL_FY_MAX - curFy) }, (_, i) => curFy + 1 + i) : [manualFy];

  const selRows = (kind: LedgerPeriodKind) => {
    const labels = selections[kind];
    const w0 = model.period(kind, labels[0]);
    const rows = labels.map((label, r) => {
      const w = r === 0 ? w0 : model.period(kind, label);
      return (
        <tr key={`${kind}-${r}`} className={r === 0 ? "pl-cur" : undefined}>
          <td className="pl-c-sel">
            <PeriodSelect
              labels={lists[kind]}
              value={label}
              ariaLabel={`${KIND_NAMES[kind]} row ${r + 1}${r ? ", compared with row 1" : ""}`}
              onChange={(l) => onSelect({ kind, row: r }, l)}
            />
          </td>
          <td>
            <Num w={w} />
          </td>
          <td className="pl-c-chg">{r === 0 ? null : <Badge change={ledgerChange(w0.value, w.value)} />}</td>
          {/* No projected-vs on the current quarter's year-ago row (Q3 FY 2026): that row is for QoQ % only. */}
          {kind === "q" && showProj && label !== yearAgoQuarterLabel(labels[0]) ? (
            <td className="pl-c-chg">
              <Badge change={ledgerChange(projValue, w.value)} />
            </td>
          ) : (
            <td />
          )}
        </tr>
      );
    });
    // With the projection on, the projected quarter's year-ago quarter
    // (Q4 FY 2027 → Q4 FY 2026) joins as an extra row, in time order, so the
    // right column carries its YoY too. The selected rows stay as they are.
    const ya = kind === "q" && showProj ? yearAgoQuarterLabel(projLabel) : null;
    if (ya && model.quarters.includes(ya) && !labels.includes(ya)) {
      const w = model.period("q", ya);
      const at = labels.findIndex((l) => model.quarters.indexOf(l) < model.quarters.indexOf(ya));
      const row = (
        <tr key="q-proj-ya" className="pl-proj-ya">
          <td>{ya}</td>
          <td>
            <Num w={w} />
          </td>
          <td className="pl-c-chg">
            <Badge change={ledgerChange(w0.value, w.value)} />
          </td>
          <td className="pl-c-chg">
            <Badge change={ledgerChange(projValue, w.value)} />
          </td>
        </tr>
      );
      rows.splice(at < 1 ? rows.length : at, 0, row);
    }
    return rows;
  };

  const fyExtraRows = () => {
    if (!fyProj || curFy == null) return null;
    const yearMark = markOf({ kind: "manualFyYear" });
    const baseMark = markOf({ kind: "manualQ4Base" });
    // The Q4 row's YoY: vs FY (proj.) by default, or (picked in the cell) vs
    // the current FY's Q4: the projected quarter while it is still ahead,
    // else that quarter as recorded so far.
    const curQ4Label = `Q4 FY ${curFy}`;
    const curQ4 =
      projLabel === curQ4Label
        ? { label: `${curQ4Label} (proj.)`, value: projValue }
        : model.quarters.includes(curQ4Label)
          ? { label: curQ4Label, value: model.period("q", curQ4Label).value }
          : null;
    const fyBaseLabel = `FY ${curFy} (proj.)`;
    const q4Base = manual.data.q4Base === "q4" && curQ4 ? "q4" : "fy";
    const q4VsFy = manualQ4Value != null ? ledgerChange(manualQ4Value, fyProj.value) : null;
    const q4VsQ4 = manualQ4Value != null && curQ4 ? ledgerChange(manualQ4Value, curQ4.value) : null;
    const q4Shown = q4Base === "q4" ? q4VsQ4 : q4VsFy;
    const q4BaseLabel = q4Base === "q4" && curQ4 ? curQ4.label : fyBaseLabel;
    const pctText = (c: number | null) => formatLedgerPct(c)?.text ?? "—";
    return [
      <tr key="fy-manual-q4" className="pl-cur pl-manual" title={`Typed Q4 FY ${manualFy} daily-average AUM; YoY is vs ${q4BaseLabel}`}>
        <td className="pl-c-sel">
          <span className="pl-manual-q4">Q4 FY {manualFy} (proj.)</span>
        </td>
        <td className="pl-c-in">
          <SavedNumberInput
            value={manualQ4Value}
            decimals={0}
            grouped
            placeholder="Enter"
            ariaLabel={`Q4 FY ${manualFy} AUM (₹ Cr)`}
            onSave={(v) => saveManualQ4Value(manualFy, slug, v)}
            mine={markOf({ kind: "manualQ4", fiscalYear: manualFy, slug })}
          />
        </td>
        <td className="pl-c-chg">
          {manualQ4Value != null ? (
            <span className={`pl-base-pick${baseMark ? " vm-mine" : ""}`}>
              <Badge change={q4Shown} />
              {curQ4 ? (
                <select
                  aria-label={`Q4 FY ${manualFy} YoY base`}
                  title={`YoY vs ${q4BaseLabel}; pick the base`}
                  value={q4Base}
                  onChange={(e) => void saveManualQ4Base(e.target.value === "q4" ? "q4" : "fy").catch(() => undefined)}
                >
                  <option value="fy">
                    vs {fyBaseLabel}: {pctText(q4VsFy)}
                  </option>
                  <option value="q4">
                    vs {curQ4.label}: {pctText(q4VsQ4)}
                  </option>
                </select>
              ) : null}
              {baseMark ? (
                <button type="button" className="vm-reset" onClick={baseMark.onReset} aria-label="YoY base: back to the owner's" title="Back to the owner's choice">
                  ↺
                </button>
              ) : null}
            </span>
          ) : null}
        </td>
        <td />
      </tr>,
      <tr key="fy-manual" className="pl-cur pl-manual" title={`Typed FY ${manualFy} daily-average AUM; YoY is vs FY ${curFy} (proj.)`}>
        <td className="pl-c-sel">
          <span className={yearMark ? "vm-mine" : undefined}>
            <select
              className="pl-sel"
              aria-label="Manual financial year"
              value={manualFy}
              onChange={(e) => void saveManualFyYear(Number(e.target.value)).catch(() => undefined)}
            >
              {manualYears.map((fy) => (
                <option key={fy} value={fy}>
                  FY {fy} (proj.)
                </option>
              ))}
            </select>
            {yearMark ? (
              <button type="button" className="vm-reset" onClick={yearMark.onReset} aria-label="Year: back to the owner's" title="Back to the owner's year">
                ↺
              </button>
            ) : null}
          </span>
        </td>
        <td className="pl-c-in">
          <SavedNumberInput
            value={manualValue}
            decimals={0}
            grouped
            placeholder="Enter"
            ariaLabel={`FY ${manualFy} AUM (₹ Cr)`}
            onSave={(v) => saveManualFyValue(manualFy, slug, v)}
            mine={markOf({ kind: "manualFy", fiscalYear: manualFy, slug })}
          />
        </td>
        <td className="pl-c-chg">{manualValue != null ? <Badge change={ledgerChange(manualValue, fyProj.value)} /> : null}</td>
        <td />
      </tr>,
      <tr
        key="fy-proj"
        className="pl-cur pl-proj"
        title={`Projection: FY ${curFy} so far (${fyProj.observedDays} trading days) plus today's live AUM for the ${fyProj.remainingDays} trading days left to 31 Mar ${curFy}`}
      >
        <td>FY {curFy} (proj.)</td>
        <td>
          <span className="pl-num">{formatLedgerInr(fyProj.value)}</span>
        </td>
        <td className="pl-c-chg">
          <Badge change={ledgerChange(fyProj.value, prevFyValue)} />
        </td>
        <td className="pl-c-chg" />
      </tr>,
    ];
  };

  const projRow = () => {
    if (!showProj || !projLabel) return null;
    return (
      <tr key="q-proj" className="pl-cur pl-proj" title={`Projection: today's live AUM held as the ${projLabel} average`}>
        <td>{projLabel} (proj.)</td>
        <td>
          <span className="pl-num">{formatLedgerInr(projValue)}</span>
        </td>
        <td className="pl-c-chg" />
        <td className="pl-c-chg" />
      </tr>
    );
  };

  const m0 = model.period("m", selections.m[0]);
  const half = model.half(selections.m[0]);
  const last = model.tail(LEDGER_WINDOWS.week);
  const prev = model.tailPrev(LEDGER_WINDOWS.week);
  const mid = model.tail(LEDGER_WINDOWS.mid);
  const long = model.tail(LEDGER_WINDOWS.long);
  const latestWeek = model.latestWeek();
  const val = "Val (In Cr)";

  const plainRow = (key: string, label: string, w: LedgerWindow, opts: { cur?: boolean; muted?: boolean; chg?: number | null; chg2?: number | null } = {}) => (
    <tr key={key} className={opts.cur ? "pl-cur" : undefined}>
      <td className={opts.muted ? "pl-muted" : undefined}>{label}</td>
      <td>
        <Num w={w} />
      </td>
      <td className="pl-c-chg">{opts.chg !== undefined ? <Badge change={opts.chg} /> : null}</td>
      <td className="pl-c-chg">{opts.chg2 !== undefined ? <Badge change={opts.chg2} /> : null}</td>
    </tr>
  );

  return (
    <table className="pl-period">
      <colgroup>
        <col className="pl-col-period" />
        <col className="pl-col-val" />
        <col className="pl-col-chg1" />
        <col className="pl-col-chg2" />
      </colgroup>
      <tbody className="pl-sec">
        <HeaderRow cells={[{ text: "Financial Year" }, { text: "Total" }, { text: "YoY %" }, { text: "" }]} />
        {fyExtraRows()}
        {selRows("fy")}
      </tbody>
      <tbody className="pl-sec">
        <HeaderRow
          cells={[
            { text: "Quarter>>" },
            { text: val },
            { text: "QoQ %" },
            showProj ? { text: "vs Proj.", title: `${projLabel} projected (today's live AUM) vs each quarter` } : { text: "" },
          ]}
        />
        {projRow()}
        {selRows("q")}
      </tbody>
      <tbody className="pl-sec">
        <HeaderRow cells={[{ text: "Month>>" }, { text: val }, { text: "MoM %" }, { text: "" }]} />
        {selRows("m")}
        {plainRow("half", `Avg 6M (${LEDGER_WINDOWS.half} days)`, half, { muted: true, chg: ledgerChange(m0.value, half.value) })}
      </tbody>
      <tbody className="pl-sec">
        <HeaderRow
          cells={[
            { text: "Week>>" },
            { text: val },
            { text: "WoW" },
            { text: `vs ${LEDGER_WINDOWS.long}D`, title: `Last ${LEDGER_WINDOWS.week} days vs the last ${LEDGER_WINDOWS.long} days` },
          ]}
        />
        {plainRow("w0", `Last ${LEDGER_WINDOWS.week} Days`, last, {
          cur: true,
          chg: ledgerChange(last.value, prev.value),
          chg2: ledgerChange(last.value, long.value),
        })}
        {plainRow("w1", `Prev ${LEDGER_WINDOWS.week} Days`, prev)}
        {plainRow("w2", `Last ${LEDGER_WINDOWS.mid} Days`, mid)}
        {plainRow("w3", `Last ${LEDGER_WINDOWS.long} Days`, long)}
        {plainRow("w4", "Mon–Fri Avg (Latest)", latestWeek)}
      </tbody>
    </table>
  );
}

export function AumSummaryLedger({
  model,
  slug,
  title,
  unitLine,
  selections,
  onSelect,
  caption,
  secondary,
  bandExtra,
}: {
  model: PeriodLedger;
  /** The AMC on screen: keys its manual FY figure. */
  slug: string;
  title: string;
  unitLine: string;
  selections: LedgerSelections;
  onSelect: (key: LedgerSelectKey, label: string) => void;
  /** With `secondary`: the first table's caption. */
  caption?: string;
  /** A second series in the same format beside the first (the Industry tab's total AUM); the weekday tables are off then. */
  secondary?: { model: PeriodLedger; slug: string; caption: string };
  /** Extra band controls, before the projection switch (the Industry tab's debt growth rate). */
  bandExtra?: ReactNode;
}) {
  const [hideWeekdays, setHideWeekdays] = useState(true);
  const [projectNext, setProjectNext] = useState(false);
  const projLabel = nextQuarterLabel(model.quarters.at(-1));
  const val = "Val (In Cr)";
  const spacer = (key: string) => (
    <tr key={key} className="pl-w-spacer" aria-hidden="true">
      <td colSpan={4} />
    </tr>
  );

  const table = (m: PeriodLedger, s: string) => (
    <PeriodTable model={m} slug={s} selections={selections} onSelect={onSelect} projectNext={projectNext} />
  );

  return (
    <section className="pl-panel" aria-label={title}>
      <div className="pl-band">
        {title} <span className="pl-band-unit">{unitLine}</span>
        {secondary ? null : (
          <label className="pl-band-toggle">
            <input type="checkbox" checked={hideWeekdays} onChange={(e) => setHideWeekdays(e.target.checked)} />
            Hide weekday tables
          </label>
        )}
        {bandExtra}
        <label className="pl-band-toggle pl-band-toggle--next" title="Add the next quarter, assuming today's live AUM is its average">
          <input type="checkbox" checked={projectNext} onChange={(e) => setProjectNext(e.target.checked)} />
          Project {projLabel ?? "next quarter"}
        </label>
      </div>
      {secondary ? (
        <div className="pl-row pl-row--pair">
          <div className="pl-pair-col">
            <div className="pl-pair-cap">{caption}</div>
            {table(model, slug)}
          </div>
          <div className="pl-pair-col">
            <div className="pl-pair-cap">{secondary.caption}</div>
            {table(secondary.model, secondary.slug)}
          </div>
        </div>
      ) : (
        <div className="pl-row">
          {table(model, slug)}

          {!hideWeekdays && (
            <>
              <div className="pl-scroll pl-scroll--weekday">
                <table className="pl-wire pl-wire--weekday">
                  <thead>
                    <tr>
                      <th scope="col">Week&gt;&gt;</th>
                      <th scope="col">{val}</th>
                      <th scope="col">Do {LEDGER_WINDOWS.dayShort}D</th>
                      <th scope="col">Do {LEDGER_WINDOWS.dayLong}D</th>
                    </tr>
                  </thead>
                  <tbody>
                    {LEDGER_WEEKDAYS.flatMap((d, i) => {
                      const x = model.day(d);
                      const rows = [
                        <tr key={`${d}-main`} className="pl-w-main">
                          <th scope="row">{d}</th>
                          <td className="pl-w-val">{formatLedgerInr(x.latest.value)}</td>
                          <DeltaCell change={x.doShort} />
                          <DeltaCell change={x.doLong} />
                        </tr>,
                        <tr key={`${d}-s`} className="pl-w-detail">
                          <td>{`Average of last ${LEDGER_WINDOWS.dayShort} ${d}s`}</td>
                          <td className="pl-w-val">{formatLedgerInr(x.short.value)}</td>
                          <td />
                          <td />
                        </tr>,
                        <tr key={`${d}-l`} className="pl-w-detail">
                          <td>{`Average of last ${LEDGER_WINDOWS.dayLong} ${d}s`}</td>
                          <td className="pl-w-val">{formatLedgerInr(x.long.value)}</td>
                          <td />
                          <td />
                        </tr>,
                      ];
                      return i === 0 ? rows : [spacer(`${d}-sp`), ...rows];
                    })}
                  </tbody>
                </table>
              </div>

              <div className="pl-scroll pl-scroll--quarter">
                <table className="pl-wire pl-wire--quarter">
                  <thead>
                    <tr>
                      <th scope="col">Quarter</th>
                      <th scope="col">{val}</th>
                      <th scope="col">QoQ</th>
                      <th scope="col">YoY</th>
                    </tr>
                  </thead>
                  <tbody>
                    {LEDGER_WEEKDAYS.flatMap((d, i) => {
                      const x = model.dayQuarter(d);
                      const latest = model.dayLast(d, 1);
                      const rows = [
                        <tr key={`${d}-main`} className="pl-w-main">
                          <th scope="row">{d}</th>
                          <td className="pl-w-val">{formatLedgerInr(latest.value)}</td>
                          <DeltaCell change={x.qoq} />
                          <DeltaCell change={x.yoy} />
                        </tr>,
                        ...selections.wq[d].map((q, r) => (
                          <tr key={`${d}-q${r}`} className="pl-w-detail">
                            <td className="pl-c-sel">
                              <PeriodSelect
                                labels={model.quarters}
                                value={q}
                                ariaLabel={`${d}, quarter row ${r + 1}`}
                                onChange={(l) => onSelect({ kind: "wq", day: d, row: r }, l)}
                              />
                            </td>
                            <td className="pl-w-val">{formatLedgerInr(model.dayInQuarter(d, q).value)}</td>
                            <td />
                            <td />
                          </tr>
                        )),
                      ];
                      return i === 0 ? rows : [spacer(`${d}-sp`), ...rows];
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
