"use client";

import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { Skeleton } from "@/components/ui/skeleton";
import { buildPeriodLedger, formatLedgerPct, ledgerChange, LEDGER_WINDOWS, type LedgerPeriodKind, type LedgerWindow, type PeriodLedger } from "@/lib/aum/period-ledger";
import { fyNumber, projectFyAverage } from "@/lib/aum/fy-projection";
import { indexLedgerPoints, latestWithChange, periodExits } from "@/lib/indices/index-series";
import { nextQuarterLabel, yearAgoQuarterLabel } from "@/components/amc/amc-analytics/aum-summary-ledger";
import { SUMMARY_INDICES, type IndexHistoryPayload, type IndexLivePayload, type SummaryIndex, type SummaryIndexKey } from "@/lib/indices/summary-indices";

// AMC Analytics → INDICES → Index Summary: AUM Summary's period table with
// each index's daily closing level in place of AUM. Every FY / quarter /
// month figure is the average of daily closes over the window (same method
// as AUM Summary, user's choice), with today's live level from DHAN
// counted as the latest day during market hours. The home tab holds the four
// broad-market indices side by side; each other index has its own tab.

const BROAD = "broad";
const BROAD_INDICES = SUMMARY_INDICES.filter((i) => i.broad);
const OTHER_INDICES = SUMMARY_INDICES.filter((i) => !i.broad);

type Selections = Record<LedgerPeriodKind, string[]>;

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Request failed with status ${res.status}`);
  return res.json();
}

const fmtLevel = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? "—" : v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function formatIsoDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function Badge({ change }: { change: number | null }) {
  const p = formatLedgerPct(change);
  return <span className={`pl-chg pl-chg--${p?.tone ?? "neu"}`}>{p?.text ?? "—"}</span>;
}

function Num({ w }: { w: LedgerWindow }) {
  return <span className="pl-num">{fmtLevel(w.value)}</span>;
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

const KIND_NAMES: Record<LedgerPeriodKind, string> = { fy: "Financial year", q: "Quarter", m: "Month" };

function IndexPeriodTable({
  model,
  selections,
  onSelect,
  projectNext,
  exits,
  exitMode,
}: {
  model: PeriodLedger;
  exits: Map<string, { value: number; date: string }>;
  exitMode: boolean;
  selections: Selections;
  onSelect: (kind: LedgerPeriodKind, row: number, label: string) => void;
  projectNext: boolean;
}) {
  const lists: Record<LedgerPeriodKind, string[]> = { fy: model.fys, q: model.quarters, m: model.months };
  const val = "Avg close";
  // FY / quarter / month value: the daily-average close, or with Exit on the
  // close on the period's last day (today's level for the current period).
  const periodVal = exitMode ? "Exit close" : val;
  const per = (kind: LedgerPeriodKind, label: string | null | undefined): LedgerWindow => {
    if (!exitMode) return model.period(kind, label);
    const e = label ? exits.get(`${kind}|${label}`) : undefined;
    return e ? { value: e.value, days: 1 } : { value: null, days: 0 };
  };

  // Projection, as on AUM Summary: the exit level (today's live level, or the
  // last close) taken as the next quarter's average, and the current FY's
  // average with the exit level held for every trading day left to 31 Mar.
  const projLabel = nextQuarterLabel(model.quarters.at(-1));
  const showProj = projectNext && !exitMode && projLabel != null;
  const exit = model.tail(1).value;
  const projValue = showProj ? exit : null;
  const curFyLabel = model.fys.at(-1) ?? null;
  const curFy = fyNumber(curFyLabel);
  const fyProj = showProj && curFy != null ? projectFyAverage(model.period("fy", curFyLabel), exit, model.lastDate, curFy) : null;
  const prevFyValue = curFy != null ? model.period("fy", `FY ${curFy - 1}`).value : null;

  const selRows = (kind: LedgerPeriodKind) => {
    const labels = selections[kind];
    const w0 = per(kind, labels[0]);
    const rows = labels.map((label, r) => {
      const w = r === 0 ? w0 : per(kind, label);
      return (
        <tr key={`${kind}-${r}`} className={r === 0 ? "pl-cur" : undefined}>
          <td className="pl-c-sel">
            <select
              className="pl-sel"
              aria-label={`${KIND_NAMES[kind]} row ${r + 1}${r ? ", compared with row 1" : ""}`}
              value={label}
              onChange={(e) => onSelect(kind, r, e.target.value)}
            >
              {[...lists[kind]].reverse().map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </td>
          <td>
            <Num w={w} />
          </td>
          <td className="pl-c-chg">{r === 0 ? null : <Badge change={ledgerChange(w0.value, w.value)} />}</td>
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
    // The projected quarter's year-ago quarter joins in time order, so the right column carries its YoY too.
    const ya = kind === "q" && showProj ? yearAgoQuarterLabel(projLabel) : null;
    if (ya && model.quarters.includes(ya) && !labels.includes(ya)) {
      const w = model.period("q", ya);
      const at = labels.findIndex((l) => model.quarters.indexOf(l) < model.quarters.indexOf(ya));
      rows.splice(
        at < 1 ? rows.length : at,
        0,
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
    }
    return rows;
  };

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

  const m0 = model.period("m", selections.m[0]);
  const half = model.half(selections.m[0]);
  const last = model.tail(LEDGER_WINDOWS.week);
  const prev = model.tailPrev(LEDGER_WINDOWS.week);
  const mid = model.tail(LEDGER_WINDOWS.mid);
  const long = model.tail(LEDGER_WINDOWS.long);

  return (
    <table className="pl-period">
      <colgroup>
        <col className="pl-col-period" />
        <col className="pl-col-val" />
        <col className="pl-col-chg1" />
        <col className="pl-col-chg2" />
      </colgroup>
      <tbody className="pl-sec">
        <HeaderRow cells={[{ text: "Financial Year" }, { text: periodVal }, { text: "YoY %" }, { text: "" }]} />
        {fyProj && curFy != null ? (
          <tr
            className="pl-cur pl-proj"
            title={`Projection: FY ${curFy} so far (${fyProj.observedDays} trading days) plus the exit level for the ${fyProj.remainingDays} trading days left to 31 Mar ${curFy}`}
          >
            <td>FY {curFy} (proj.)</td>
            <td>
              <span className="pl-num">{fmtLevel(fyProj.value)}</span>
            </td>
            <td className="pl-c-chg">
              <Badge change={ledgerChange(fyProj.value, prevFyValue)} />
            </td>
            <td className="pl-c-chg" />
          </tr>
        ) : null}
        {selRows("fy")}
      </tbody>
      <tbody className="pl-sec">
        <HeaderRow
          cells={[
            { text: "Quarter>>" },
            { text: periodVal },
            { text: "QoQ %" },
            showProj ? { text: "vs Proj.", title: `${projLabel} projected (exit level) vs each quarter` } : { text: "" },
          ]}
        />
        {showProj ? (
          <tr className="pl-cur pl-proj" title={`Projection: the exit level held as the ${projLabel} average`}>
            <td>{projLabel} (proj.)</td>
            <td>
              <span className="pl-num">{fmtLevel(projValue)}</span>
            </td>
            <td className="pl-c-chg" />
            <td className="pl-c-chg" />
          </tr>
        ) : null}
        {selRows("q")}
      </tbody>
      <tbody className="pl-sec">
        <HeaderRow cells={[{ text: "Month>>" }, { text: periodVal }, { text: "MoM %" }, { text: "" }]} />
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
        {plainRow("w4", "Mon–Fri Avg (Latest)", model.latestWeek())}
      </tbody>
    </table>
  );
}

function defaultSelections(model: PeriodLedger): Selections {
  const d = model.defaults();
  return { fy: [...d.fy], q: [...d.q], m: [...d.m] };
}

// Keep the picks across index tabs / data refreshes; any label the data doesn't have falls back to the default.
function reconcile(prev: Selections | null, model: PeriodLedger): Selections {
  const fresh = defaultSelections(model);
  if (!prev) return fresh;
  const keep = (list: string[], picked: string[], dflt: string[]) => dflt.map((d, i) => (picked[i] !== undefined && list.includes(picked[i]) ? picked[i] : d));
  return { fy: keep(model.fys, prev.fy, fresh.fy), q: keep(model.quarters, prev.q, fresh.q), m: keep(model.months, prev.m, fresh.m) };
}

interface IndexModel {
  index: SummaryIndex;
  model: PeriodLedger;
  latest: { date: string; value: number; change: number | null } | null;
  exits: Map<string, { value: number; date: string }>;
  isLive: boolean;
}

export function IndicesSection() {
  const { data: history, error: historyError } = useSWR<IndexHistoryPayload>("/api/indices/history", fetchJson, {
    revalidateOnFocus: false,
    refreshInterval: 30 * 60_000,
  });
  const { data: live } = useSWR<IndexLivePayload>("/api/indices/live", fetchJson, { refreshInterval: 60_000 });
  const [tab, setTab] = useState<string>(BROAD);
  const [selections, setSelections] = useState<Selections | null>(null);
  const [projectNext, setProjectNext] = useState(false);
  const [exitMode, setExitMode] = useState(false);

  const models = useMemo(() => {
    if (!history) return null;
    const out = new Map<SummaryIndexKey, IndexModel>();
    for (const index of SUMMARY_INDICES) {
      const { points, liveDate } = indexLedgerPoints(history.series[index.code], live ? { value: live.levels[index.code], asOf: live.asOf } : null);
      out.set(index.code, {
        index,
        model: buildPeriodLedger(points),
        latest: latestWithChange(points),
        exits: periodExits(points),
        isLive: liveDate !== null && Boolean(live?.marketOpen),
      });
    }
    return out;
  }, [history, live]);

  // Every index shares the row picks, like the AMC tabs on AUM Summary.
  const anchor = models?.get("NIFTY_50")?.model ?? null;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- re-validate the shared picks against the newly built model
    if (anchor) setSelections((prev) => reconcile(prev, anchor));
  }, [anchor]);

  const onSelect = (kind: LedgerPeriodKind, row: number, label: string) =>
    setSelections((prev) => {
      if (!prev) return prev;
      const rows = [...prev[kind]];
      rows[row] = label;
      return { ...prev, [kind]: rows };
    });

  const shown = tab === BROAD ? BROAD_INDICES : SUMMARY_INDICES.filter((i) => i.code === tab);
  const tabs: { key: string; label: string }[] = [{ key: BROAD, label: "Broad Market" }, ...OTHER_INDICES.map((i) => ({ key: i.code as string, label: i.tab }))];
  const lastDate = anchor?.lastDate ?? null;

  const chip = (m: IndexModel) => (
    <span key={m.index.code} className="aa-chip">
      <span className="aa-chip-key">{m.index.tab.toUpperCase()}</span>
      <span className="aa-chip-val">{fmtLevel(m.latest?.value)}</span>
      {m.isLive ? <span className="aa-live">LIVE</span> : m.latest ? <span className="aa-chip-note">close {formatIsoDay(m.latest.date)}</span> : null}
    </span>
  );

  const tablePanel = (m: IndexModel) =>
    selections ? <IndexPeriodTable model={m.model} selections={selections} onSelect={onSelect} projectNext={projectNext} exits={m.exits} exitMode={exitMode} /> : null;

  return (
    <>
      <div className="aa-strip">
        <span className="aa-strip-label">{shown.some((i) => models?.get(i.code)?.isLive) ? "Today's index level" : "Latest close"}</span>
        {models ? shown.map((i) => chip(models.get(i.code)!)) : null}
      </div>
      <h2 className="aa-title">Index Summary</h2>
      <div className="aa-body">
        {historyError && !history ? (
          <p className="aa-note">Could not load the index history: {historyError.message}</p>
        ) : !models || !selections ? (
          <Skeleton className="h-96 w-full" />
        ) : (
          <div className="pl-ledger">
            <div className="pl-tabs" role="tablist" aria-label="Index">
              {tabs.map((t, idx) => {
                const m = t.key === BROAD ? null : models.get(t.key as SummaryIndexKey);
                const chg = formatLedgerPct(m?.latest?.change ?? null);
                return (
                  <button
                    key={t.key}
                    type="button"
                    role="tab"
                    aria-selected={t.key === tab}
                    tabIndex={t.key === tab ? 0 : -1}
                    className={`pl-tab${t.key === tab ? " is-active" : ""}`}
                    onClick={() => setTab(t.key)}
                    onKeyDown={(e) => {
                      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
                      const n = tabs.length;
                      const i = (idx + (e.key === "ArrowRight" ? 1 : -1) + n) % n;
                      setTab(tabs[i].key);
                      (e.currentTarget.parentElement?.children[i] as HTMLElement | undefined)?.focus();
                      e.preventDefault();
                    }}
                  >
                    {t.label}
                    {t.key === BROAD ? (
                      <span className="pl-tab-px">{BROAD_INDICES.length} indices</span>
                    ) : m?.latest ? (
                      <span className="pl-tab-px">
                        {fmtLevel(m.latest.value)}
                        {chg ? <span className={`pl-tab-chg pl-tab-chg--${chg.tone}`}>{chg.text}</span> : null}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            <section className="pl-panel" aria-label={tab === BROAD ? "Broad market indices" : shown[0]?.name}>
              <div className="pl-band">
                {tab === BROAD ? "Broad market indices" : shown[0]?.name} <span className="pl-band-unit">{exitMode ? "index points · close on each period's last day" : "index points · daily avg of closes"}</span>
                <label className="pl-band-toggle" title="Show each financial year, quarter and month at its exit level (the close on its last trading day; today's level for the current period) instead of its average">
                  <input type="checkbox" checked={exitMode} onChange={(e) => setExitMode(e.target.checked)} />
                  Exit
                </label>
                {exitMode ? null : (
                <label className="pl-band-toggle pl-band-toggle--next" title="Add the next quarter, taking the exit level (today's live level, or the last close) as its average">
                  <input type="checkbox" checked={projectNext} onChange={(e) => setProjectNext(e.target.checked)} />
                  Project {nextQuarterLabel(anchor?.quarters.at(-1)) ?? "next quarter"}
                </label>
                )}
              </div>
              {tab === BROAD ? (
                [0, 2].map((start) => (
                  <div key={start} className="pl-row pl-row--pair pl-row--index-pair">
                    {BROAD_INDICES.slice(start, start + 2).map((i) => (
                      <div key={i.code} className="pl-pair-col">
                        <div className="pl-pair-cap">{i.name}</div>
                        {tablePanel(models.get(i.code)!)}
                      </div>
                    ))}
                  </div>
                ))
              ) : (
                <div className="pl-row">{shown[0] ? tablePanel(models.get(shown[0].code)!) : null}</div>
              )}
            </section>
            <p className="aa-note">
              Every figure is the average daily closing level over the window (sum of daily closes ÷ trading days)
              {lastDate ? `, data to ${lastDate}` : ""}. Closes come from the Nifty Macro dashboard&apos;s daily NSE history (from 1 Apr 2022);
              during market hours today&apos;s live level (from DHAN) counts as the latest day until the day&apos;s close is stored. Muhurat before 2026 and DR
              test sessions are left out, as in AUM Summary.
              {exitMode
                ? " Exit is on: each financial year, quarter and month shows its close on its last trading day (today's level for the current period), and the % columns compare those closes; the week rows stay averages."
                : ""}
              {projectNext && !exitMode
                ? " Projection: the exit level (today's live level, or the last close) is taken as the next quarter's average, and held for every trading day left in the financial year."
                : ""}
            </p>
          </div>
        )}
      </div>
    </>
  );
}
