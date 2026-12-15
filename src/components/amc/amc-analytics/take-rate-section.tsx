"use client";

import { useState, type MouseEvent, type FocusEvent } from "react";
import {
  CORE_SEGMENTS,
  EXTRA_SEGMENTS,
  formatBps,
  hasNoTakeRates,
  latestTakeRate,
  TAKE_RATE_QUARTERS,
  takeRatesInTabOrder,
  takeRateValue,
  TER_AS_OF,
  TER_EX_GST,
  TER_SEGMENTS,
  TER_SOURCES,
  terForCheck,
  terVerdict,
  type AmcTakeRates,
  type CoreSegment,
  type Segment,
  type TerSegment,
} from "@/lib/amc-stock/take-rates";

// AUM Predictor → take rate by fund category for all 8 listed AMCs:
// 1. the latest quarter as management stated it (carried if blank, shaded),
// 2. the funds' own TER ex-GST for the same cells,
// 3. each AMC's last 4 quarters, collapsed.
// Numbers only in the cells; the detail is on hover (or focus).

type Tip = { text: string; x: number; y: number } | null;

const LATEST = TAKE_RATE_QUARTERS[TAKE_RATE_QUARTERS.length - 1];

function useTip() {
  const [tip, setTip] = useState<Tip>(null);
  const show = (e: MouseEvent<HTMLElement> | FocusEvent<HTMLElement>) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-tip]");
    if (!el) return setTip(null);
    const r = el.getBoundingClientRect();
    const width = 320;
    const x = Math.max(8, Math.min(r.left + r.width / 2 - width / 2, window.innerWidth - width - 8));
    setTip({ text: el.dataset.tip ?? "", x, y: r.bottom + 6 });
  };
  const hide = () => setTip(null);
  const handlers = { onMouseOver: show, onFocus: show, onMouseLeave: hide, onBlur: hide };
  const node = tip ? (
    <div className="tr-tip" role="tooltip" style={{ left: tip.x, top: tip.y }}>
      {tip.text}
    </div>
  ) : null;
  return { handlers, node };
}

function rowsToShow(amcs: AmcTakeRates[]): Segment[] {
  const extras = EXTRA_SEGMENTS.filter((s) => amcs.some((a) => latestTakeRate(a.rows[s]) !== null));
  return [...CORE_SEGMENTS, ...extras];
}

function isCore(s: Segment): s is CoreSegment {
  return (CORE_SEGMENTS as readonly string[]).includes(s);
}

export function TakeRateSection({ slug }: { slug: string }) {
  const amcs = takeRatesInTabOrder();
  const [motilalOpen, setMotilalOpen] = useState(false);
  const { handlers, node } = useTip();
  const segments = rowsToShow(amcs);
  const collapsedSlugs = new Set(amcs.filter((a) => hasNoTakeRates(a) && !motilalOpen).map((a) => a.slug));
  const reviewCount = { checked: 0, flagged: 0 };

  const head = (a: AmcTakeRates, collapsible: boolean) => {
    const cur = a.slug === slug ? " is-cur" : "";
    if (collapsible && collapsedSlugs.has(a.slug)) {
      return (
        <th key={a.slug} scope="col" className="tr-collapsed">
          <button type="button" onClick={() => setMotilalOpen(true)} data-tip={`${a.note ?? ""} Click to expand.`}>
            {a.label} ▸
          </button>
        </th>
      );
    }
    return (
      <th key={a.slug} scope="col" className={cur.trim()}>
        {a.label}
        {collapsible && hasNoTakeRates(a) && (
          <button type="button" className="tr-fold" onClick={() => setMotilalOpen(false)} aria-label={`Collapse ${a.label}`}>
            ◂
          </button>
        )}
      </th>
    );
  };

  const managementCell = (a: AmcTakeRates, seg: Segment, rowIndex: number) => {
    if (collapsedSlugs.has(a.slug)) {
      return rowIndex === 0 ? (
        <td key={a.slug} rowSpan={segments.length} className="tr-collapsed-body">
          <span>no category data disclosed</span>
        </td>
      ) : null;
    }
    const cur = a.slug === slug ? "is-cur" : "";
    const cell = latestTakeRate(a.rows[seg]);
    if (!cell) {
      return (
        <td key={a.slug} className={`${cur} ${isCore(seg) ? "tr-none" : ""}`}>
          {isCore(seg) ? "—" : ""}
        </td>
      );
    }
    const remark = a.remarks?.[seg];
    const lines = [
      `${a.label} · ${cell.quarter}: ${cell.raw} bps as stated${cell.raw.includes("-") ? " (midpoint shown)" : ""}${
        cell.carried ? `, not disclosed in ${LATEST}` : ""
      }.`,
    ];
    if (remark) lines.push(remark);
    const ter = isCore(seg) ? terForCheck(a.slug, seg) : undefined;
    const verdict = isCore(seg) ? terVerdict(seg, cell.value, ter, Boolean(remark?.includes("combined"))) : null;
    if (ter) lines.push(`TER check: ${ter.basis} = ${formatBps(ter.bps)} bps ex-GST.${verdict ? ` ${verdict.text}` : ""}`);
    if (verdict) {
      reviewCount.checked++;
      if (verdict.flag) reviewCount.flagged++;
    }
    return (
      <td key={a.slug} className={`${cur} ${cell.carried ? "tr-carried" : ""}`} data-tip={lines.join("\n")} tabIndex={0}>
        {formatBps(cell.value)}
        {cell.carried && <span className="tr-dot">•</span>}
        {verdict?.flag && <span className="tr-flag">!</span>}
      </td>
    );
  };

  const terCell = (a: AmcTakeRates, seg: TerSegment) => {
    const cur = a.slug === slug ? "is-cur" : "";
    const ter = TER_EX_GST[a.slug]?.[seg];
    if (!ter) {
      const why =
        a.slug === "canara-robeco-mutual-fund" && (seg === "Gold" || seg === "Silver")
          ? "Canara Robeco has no gold or silver ETF."
          : undefined;
      return (
        <td key={a.slug} className={`${cur} tr-none`} data-tip={why} tabIndex={why ? 0 : undefined}>
          —
        </td>
      );
    }
    return (
      <td key={a.slug} className={cur} data-tip={`${a.label} · ${seg}: ${ter.basis} = ${formatBps(ter.bps)} bps ex-GST.`} tabIndex={0}>
        {formatBps(ter.bps)}
      </td>
    );
  };

  const managementRows = segments.map((seg, i) => (
    <tr key={seg} className={isCore(seg) ? undefined : "tr-extra"}>
      <th scope="row">{isCore(seg) ? seg : `+ ${seg}`}</th>
      {amcs.map((a) => managementCell(a, seg, i))}
    </tr>
  ));

  return (
    <div className="tr" {...handlers}>
      <section className="pl-panel" aria-label="Take rate, management">
        <div className="pl-band">
          Take rate · management (concalls){" "}
          <span className="pl-band-unit">bps of QAAUM, annualised · latest quarter ({LATEST}) · midpoint of ranges</span>
        </div>
        <div className="tr-scroll">
          <table className="tr-t">
            <thead>
              <tr>
                <th scope="col">Segment</th>
                {amcs.map((a) => head(a, true))}
              </tr>
            </thead>
            <tbody>{managementRows}</tbody>
          </table>
        </div>
        <p className="tr-note">
          TER check (hover any cell): {reviewCount.checked - reviewCount.flagged} of {reviewCount.checked} stated cells line up with
          the funds&apos; expense ratios.
          {reviewCount.flagged > 0 && (
            <>
              {" "}
              <span className="tr-flag">!</span> {reviewCount.flagged} to review.
            </>
          )}{" "}
          <span className="tr-dot">•</span> = not disclosed in {LATEST}, last disclosed value carried. — = not disclosed in the last
          4 quarters. &quot;+&quot; rows are extra splits only some AMCs report.
        </p>
      </section>

      <section className="pl-panel" aria-label="TER ex-GST">
        <div className="pl-band tr-band-ter">
          TER ex-GST · from actual funds{" "}
          <span className="pl-band-unit">bps · direct-plan base expense ratio, AUM-weighted across all funds · equity excludes hybrid · gold/silver = ETF · {TER_AS_OF}</span>
        </div>
        <div className="tr-scroll">
          <table className="tr-t">
            <thead>
              <tr>
                <th scope="col">Segment</th>
                {amcs.map((a) => head(a, false))}
              </tr>
            </thead>
            <tbody>
              {TER_SEGMENTS.map((seg) => (
                <tr key={seg}>
                  <th scope="row">{seg}</th>
                  {amcs.map((a) => terCell(a, seg))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="tr-note">
          Sources: {TER_SOURCES}. Direct plans carry no distributor commission, so this is close to the AMC&apos;s fee ceiling.
          Equity is active equity only (no hybrid, index funds or ETFs); Hybrid is every SEBI hybrid category, arbitrage included;
          Debt is every debt category except liquid and overnight, which make up Liquid.
          Managements quote equity including hybrid, so the equity check above uses the AUM-weighted blend of the two rows, which
          usually sits 0–12 bps above the stated take rate.
        </p>
      </section>

      <section className="pl-panel" aria-label="Take rate by quarter">
        <div className="pl-band">
          Quarterly detail <span className="pl-band-unit">last 4 quarters as stated · bps</span>
        </div>
        {amcs.map((a) => {
          const segs = [...CORE_SEGMENTS, ...EXTRA_SEGMENTS].filter((s) => a.rows[s]);
          return (
            <details key={a.slug} className="tr-amc" open={false}>
              <summary>
                {a.label}
                {a.slug === slug && <span className="tr-here"> · this AMC</span>}
              </summary>
              {segs.length > 0 ? (
                <table className="tr-t tr-q">
                  <thead>
                    <tr>
                      <th scope="col">Segment</th>
                      {TAKE_RATE_QUARTERS.map((q) => (
                        <th key={q} scope="col">
                          {q}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {segs.map((s) => (
                      <tr key={s}>
                        <th scope="row">{isCore(s) ? s : `+ ${s}`}</th>
                        {(a.rows[s] ?? []).map((v, i) => (
                          <td key={i} className={takeRateValue(v) === null ? "tr-none" : undefined}>
                            {v ?? "—"}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
              {a.note && <p className="tr-note">{a.note}</p>}
            </details>
          );
        })}
      </section>
      {node}
    </div>
  );
}
