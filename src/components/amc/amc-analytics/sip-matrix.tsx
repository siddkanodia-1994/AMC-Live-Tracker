"use client";

import { useMemo, useState } from "react";
import useSWR, { mutate } from "swr";
import { toast } from "sonner";
import { useIndustryMonthlyFlows } from "@/hooks/use-industry-monthly-flows";
import { fiscalQuarterOf, quarterLabel, quarterSip, shiftQuarter, sipByMonth, type FiscalQuarter } from "@/lib/aum/industry-sip";
import { formatLedgerInr } from "@/lib/aum/period-ledger";
import { lastFilledIndex, matrixQuarters, quarterKey, yoyOfLatest, type SipQuarterValue } from "@/lib/aum/sip-quarterly-matrix";
import { useOwnerSession } from "@/hooks/use-owner-session";
import { saveSharedOrPrivate } from "@/hooks/use-amc-analytics-inputs";
import { overlaySipPct, withSipPct } from "@/lib/private-edits/overlay";
import { updatePrivateEdits, usePrivateEdits } from "@/lib/private-edits/store";
import { OWNER_ONLY_TITLE, usePrivateMark } from "./private-edits-ui";
import { Pct, SavedNumberInput } from "./sections";

// SIP & Score's cross-AMC table: every listed AMC's SIP / Eq AUM % and SIP
// share % by quarter, Q1FY25 onward, as a heatmap (each row shaded by its
// own range). SIP / Eq AUM % is typed straight into its table (every AMC,
// every quarter), and its newest column can be added or deleted; SIP share
// % is computed from the SIP card's ₹ Cr and stays read-only.

interface MatrixAmc {
  amcId: number;
  slug: string;
  name: string;
  quarters: Record<string, SipQuarterValue>;
}

export const SIP_MATRIX_KEY = "/api/sip-quarterly";

interface MatrixPayload {
  amcs: MatrixAmc[];
  /** The SIP / Eq AUM % table's saved newest column; null = follow the data. */
  pctLastQuarter: FiscalQuarter | null;
}

async function postMatrix(body: Record<string, unknown>): Promise<void> {
  const res = await fetch(SIP_MATRIX_KEY, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error ?? "Failed to save");
  }
  await mutate(SIP_MATRIX_KEY);
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Request failed with status ${res.status}`);
  return res.json();
}

// The AMC tabs' order.
const ORDER = [
  "hdfc-mutual-fund",
  "icici-prudential-mutual-fund",
  "sbi-mutual-fund",
  "nippon-india-mutual-fund",
  "aditya-birla-sun-life-mutual-fund",
  "uti-mutual-fund",
  "canara-robeco-mutual-fund",
  "motilal-oswal-mutual-fund",
];

const pct1 = (v: number | null) => (v === null ? "—" : `${(v * 100).toFixed(1)}%`);

// Deeper green = higher, within the row's own range.
function heatStyle(values: (number | null)[], v: number | null): React.CSSProperties | undefined {
  const xs = values.filter((x): x is number => x !== null);
  if (v === null || xs.length < 2) return undefined;
  const lo = Math.min(...xs);
  const hi = Math.max(...xs);
  const t = hi > lo ? (v - lo) / (hi - lo) : 0.5;
  return { background: `rgba(8, 113, 30, ${(0.06 + t * 0.32).toFixed(2)})` };
}

// Which quarters the YoY cell compares (the row's last quarter with a figure).
function yoyTitle(quarters: { label: string }[], values: (number | null)[]): string | undefined {
  const i = lastFilledIndex(values);
  return i >= 4 ? `${quarters[i].label} vs ${quarters[i - 4].label}` : undefined;
}

function Matrix({
  title,
  unit,
  quarters,
  rows,
  slug,
  industry,
  edit,
}: {
  title: string;
  unit: string;
  quarters: { key: string; label: string; quarter: FiscalQuarter }[];
  rows: { amcId: number; slug: string; name: string; values: (number | null)[] }[];
  slug: string;
  industry?: (number | null)[];
  /** Makes the cells inputs, with + Add / × on the newest column (owner only). */
  edit?: {
    owner: boolean;
    onSave: (amcId: number, quarter: FiscalQuarter, value: number | null) => Promise<void>;
    onAdd: () => void;
    onDelete: () => void;
    busy: boolean;
    nextLabel: string;
  };
}) {
  const last = quarters.length - 1;
  const markOf = usePrivateMark();
  return (
    <section className="pl-panel" aria-label={title}>
      <div className="pl-band">
        {title} <span className="pl-band-unit">{unit}</span>
        {edit && (
          <button
            type="button"
            className="sm-add"
            onClick={edit.onAdd}
            disabled={edit.busy || !edit.owner}
            title={edit.owner ? `Add a ${edit.nextLabel} column for every AMC` : OWNER_ONLY_TITLE}
          >
            + Add {edit.nextLabel}
          </button>
        )}
      </div>
      <div className="ss-scroll">
        <table className="sm-t" style={{ minWidth: 150 + quarters.length * 72 + 84 }}>
          <thead>
            <tr>
              <th scope="col">AMC</th>
              {quarters.map((q, i) => (
                <th key={q.key} scope="col">
                  {q.label}
                  {edit && edit.owner && i === last && i > 0 && (
                    <button
                      type="button"
                      className="sm-del"
                      onClick={edit.onDelete}
                      disabled={edit.busy}
                      aria-label={`Delete the ${q.label} column`}
                      title={`Delete ${q.label}: clears its % for every AMC`}
                    >
                      ×
                    </button>
                  )}
                </th>
              ))}
              <th scope="col" className="sm-chg">
                YoY
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.slug} className={r.slug === slug ? "sm-sel" : undefined}>
                <th scope="row">{r.name}</th>
                {r.values.map((v, i) =>
                  edit ? (
                    <td key={quarters[i].key} className={`sm-in${i === last ? " sm-cur" : ""}`}>
                      <span className="sm-in-box" style={heatStyle(r.values, v)}>
                        <SavedNumberInput
                          value={v}
                          onSave={(x) => edit.onSave(r.amcId, quarters[i].quarter, x)}
                          ariaLabel={`${r.name} ${quarters[i].label} SIP / Eq AUM %`}
                          decimals={2}
                          scale={100}
                          mine={markOf({ kind: "sipPct", amcId: r.amcId, quarterKey: quarters[i].key })}
                        />
                      </span>
                    </td>
                  ) : (
                    <td key={quarters[i].key} className={`${i === last ? "sm-cur" : ""}${v === null ? " sm-none" : ""}`} style={heatStyle(r.values, v)}>
                      {pct1(v)}
                    </td>
                  )
                )}
                <td className="sm-chg" title={yoyTitle(quarters, r.values)}>
                  <Pct change={yoyOfLatest(r.values)} />
                </td>
              </tr>
            ))}
            {industry && (
              <tr className="sm-ind">
                <th scope="row">Industry SIP ₹ Cr</th>
                {industry.map((v, i) => (
                  <td key={quarters[i].key}>{formatLedgerInr(v)}</td>
                ))}
                <td />
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function SipMatrix({ slug }: { slug: string }) {
  const { data: raw } = useSWR<MatrixPayload>(SIP_MATRIX_KEY, fetchJson, { revalidateOnFocus: false });
  // A visitor's own % cells (this browser only) over the owner's.
  const { owner } = useOwnerSession();
  const edits = usePrivateEdits();
  const data = useMemo(() => (raw && !owner ? { ...raw, amcs: overlaySipPct(raw.amcs, edits) } : raw), [raw, owner, edits]);
  const [busy, setBusy] = useState(false);
  const { data: flows } = useIndustryMonthlyFlows();

  const view = useMemo(() => {
    if (!data || !flows) return null;
    const byMonth = sipByMonth(flows.points);
    const months = [...byMonth.keys()].sort();
    // Through the latest quarter anyone has a figure for (AMFI or an AMC).
    const index = ({ fy, q }: FiscalQuarter) => fy * 4 + q;
    let last: FiscalQuarter = months.length ? fiscalQuarterOf(months[months.length - 1]) : { fy: 2025, q: 1 };
    for (const a of data.amcs) {
      for (const [k, v] of Object.entries(a.quarters)) {
        if (v.sipCr === null && v.sipEqAumPct === null) continue;
        const [fy, q] = k.split("-").map(Number);
        if (index({ fy, q }) > index(last)) last = { fy, q };
      }
    }
    const quarters = matrixQuarters(last);
    const industry = quarters.map((q) => quarterSip(byMonth, q.quarter));
    const amcs = [...data.amcs].sort((a, b) => ORDER.indexOf(a.slug) - ORDER.indexOf(b.slug));
    // The % table's own columns: through its saved newest column (or, unset,
    // the shared range above), and never short of a quarter with a % in it.
    let pctLast: FiscalQuarter = data.pctLastQuarter ?? last;
    for (const a of data.amcs) {
      for (const [k, v] of Object.entries(a.quarters)) {
        if (v.sipEqAumPct === null) continue;
        const [fy, q] = k.split("-").map(Number);
        if (index({ fy, q }) > index(pctLast)) pctLast = { fy, q };
      }
    }
    const pctQuarters = matrixQuarters(pctLast);
    const pctRows = amcs.map((a) => ({
      amcId: a.amcId,
      slug: a.slug,
      name: a.name,
      values: pctQuarters.map((q) => a.quarters[q.key]?.sipEqAumPct ?? null),
    }));
    const shareRows = amcs.map((a) => ({
      amcId: a.amcId,
      slug: a.slug,
      name: a.name,
      values: quarters.map((q, i) => {
        const sip = a.quarters[q.key]?.sipCr ?? null;
        const ind = industry[i];
        return sip !== null && ind ? sip / ind : null;
      }),
    }));
    return { quarters, industry, pctQuarters, pctLast, pctRows, shareRows };
  }, [data, flows]);

  if (!view) return <p className="aa-note">Loading the SIP history…</p>;

  const run = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      await postMatrix(body);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setBusy(false);
    }
  };
  const next = shiftQuarter(view.pctLast, 1);
  const newest = view.pctLast;
  const edit = {
    owner,
    busy,
    nextLabel: quarterLabel(next),
    onSave: async (amcId: number, quarter: FiscalQuarter, value: number | null) => {
      const shared = await saveSharedOrPrivate(
        () =>
          fetch(SIP_MATRIX_KEY, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "set", amcId, fy: quarter.fy, q: quarter.q, value }),
          }),
        () => updatePrivateEdits((e) => withSipPct(e, amcId, quarterKey(quarter), value))
      );
      if (shared) await mutate(SIP_MATRIX_KEY);
    },
    onAdd: () => run({ action: "add-quarter", fy: next.fy, q: next.q }),
    onDelete: () => {
      const label = quarterLabel(newest);
      const filled = view.pctRows.filter((r) => r.values[r.values.length - 1] !== null).length;
      const msg = filled
        ? `Delete the ${label} column? This clears ${label}'s SIP / Eq AUM % for ${filled} AMC${filled === 1 ? "" : "s"}, for everyone.`
        : `Delete the empty ${label} column?`;
      if (window.confirm(msg)) run({ action: "delete-quarter", fy: newest.fy, q: newest.q });
    },
  };
  return (
    <div className="sm-view">
      <Matrix
        title="SIP / Eq AUM % · all AMCs"
        unit="quarterly · shade = each row's own range"
        quarters={view.pctQuarters}
        rows={view.pctRows}
        slug={slug}
        edit={edit}
      />
      <Matrix
        title="SIP share % · all AMCs"
        unit="AMC SIP ÷ AMFI industry SIP, same quarter"
        quarters={view.quarters}
        rows={view.shareRows}
        slug={slug}
        industry={view.industry}
      />
      <p className="aa-note">
        SIP / Eq AUM % is typed straight into its table: blue cells save straight away (type a %, clear to blank): for everyone when the owner is signed in, otherwise only in your browser.
        + Add puts the next quarter at the end, even before any AMC reports it; × on the newest column removes it and clears that quarter&apos;s
        % for every AMC. SIP ₹ Cr is typed on the SIP card above (the latest 5 quarters); older quarters were filled in once from your
        sheet. SIP share needs the
        AMC&apos;s SIP ₹ Cr for that quarter, so it&apos;s blank where only the % was entered. YoY compares each AMC&apos;s latest quarter with a figure
        against the same quarter a year earlier, so until an AMC reports the newest quarter it uses the one before (hover a YoY cell to see
        which). The selected AMC&apos;s row is outlined.
      </p>
    </div>
  );
}
