"use client";
import { useMemo, useState } from "react";
import { AMFI_AAUM_API, MOSL_QUOTES, RTA_SHARE, liveQuarter, sharePeriods, type ShareP } from "@/lib/rta/rtaShare";
import { Band, Chg, Kv } from "../ui";

// RTA MF AUM market share. CAMS share = CAMS MF AAUM (MOFSL) ÷ AMFI industry AAUM; KFintech = 100% − CAMS,
// so KFintech AAUM = industry − CAMS. Consolidated view: both RTAs side by side.
// Growth is laid out like AUM Summary: pick periods, row 1 is compared with each other row.
const LAKH = 1e5; // ₹ lakh Cr → ₹ Cr
const p1 = (v: number) => `${v.toFixed(1)}%`;
const pp = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(1)} pp`;
const lc = (v: number) => v.toFixed(2);

type P = ShareP;

function useRows(initial: string[]) {
  const [rows, setRows] = useState(initial);
  return [rows, (i: number, v: string) => setRows((r) => r.map((x, j) => (j === i ? v : x)))] as const;
}

function GrowthBlock({ title, chgLabel, list, rows, setRow }: { title: string; chgLabel: string; list: P[]; rows: string[]; setRow: (i: number, v: string) => void }) {
  const get = (k: string) => list.find((x) => x.key === k)!;
  const base = get(rows[0]);
  return (
    <tbody className="pl-sec">
      <tr className="pl-hdr">
        <th scope="col">{title}</th>
        <th scope="col">Industry</th>
        <th scope="col">{chgLabel}</th>
        <th scope="col">CAMS</th>
        <th scope="col">{chgLabel}</th>
        <th scope="col">KFintech</th>
        <th scope="col">{chgLabel}</th>
        <th scope="col">CAMS share</th>
        <th scope="col">KFintech share</th>
        <th scope="col">CAMS share chg</th>
      </tr>
      {rows.map((k, i) => {
        const r = get(k), cur = i === 0;
        return (
          <tr key={i} className={cur ? "pl-cur" : undefined}>
            <td className="pl-c-sel">
              <select className="pl-sel" style={{ minWidth: 118 }} aria-label={`${title} row ${i + 1}`} value={k} onChange={(e) => setRow(i, e.target.value)}>
                {list.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.label}
                  </option>
                ))}
              </select>
            </td>
            <td><span className="pl-num">{lc(r.ind)}</span></td>
            <td className="pl-c-chg">{!cur && <Chg v={base.ind / r.ind - 1} />}</td>
            <td><span className="pl-num">{lc(r.cams)}</span></td>
            <td className="pl-c-chg">{!cur && <Chg v={base.cams / r.cams - 1} />}</td>
            <td><span className="pl-num">{lc(r.kfin)}</span></td>
            <td className="pl-c-chg">{!cur && <Chg v={base.kfin / r.kfin - 1} />}</td>
            <td><span className="pl-num">{p1(r.share)}</span></td>
            <td><span className="pl-num">{p1(100 - r.share)}</span></td>
            <td className="pl-c-chg" style={{ whiteSpace: "nowrap" }}>{!cur && pp(base.share - r.share)}</td>
          </tr>
        );
      })}
    </tbody>
  );
}

function ShareChart({ rows }: { rows: P[] }) {
  const W = 760, H = 240, L = 44, R = 52, T = 26, B = 34;
  const vals = rows.flatMap((r) => [r.share, r.bu ?? r.share]);
  const lo = Math.floor(Math.min(...vals) - 0.5), hi = Math.ceil(Math.max(...vals) + 0.5);
  const x = (i: number) => L + (i * (W - L - R)) / (rows.length - 1);
  const y = (v: number) => T + ((hi - v) * (H - T - B)) / (hi - lo);
  const path = (f: (r: P) => number) => rows.map((r, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(f(r)).toFixed(1)}`).join("");
  const ticks: number[] = [];
  for (let v = lo; v <= hi; v += hi - lo > 6 ? 2 : 1) ticks.push(v);
  const n = rows.length;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="CAMS share of industry AAUM by quarter; KFintech is 100% minus CAMS" style={{ display: "block", maxWidth: W }}>
      {ticks.map((v) => (
        <g key={v}>
          <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#e6e6e3" />
          <text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#1f2a5c">{v}%</text>
          <text x={W - R + 6} y={y(v) + 4} textAnchor="start" fontSize="11" fill="#b22222">{100 - v}%</text>
        </g>
      ))}
      <text x={L - 6} y={10} textAnchor="end" fontSize="10" fontWeight="700" fill="#1f2a5c">CAMS</text>
      <text x={W - R + 6} y={10} textAnchor="start" fontSize="10" fontWeight="700" fill="#b22222">KFin</text>
      {rows.map((r, i) =>
        (i % 2 === 0 && i < n - 2) || i === n - 1 ? (
          <text key={r.key} x={x(i)} y={H - 12} textAnchor={i === n - 1 ? "end" : "middle"} fontSize="10.5" fill="#6b6e75">{r.label}</text>
        ) : null,
      )}
      <path d={path((r) => r.bu ?? r.share)} fill="none" stroke="#e07b26" strokeWidth="2" strokeDasharray="5 4" />
      <path d={path((r) => r.share)} fill="none" stroke="#1f2a5c" strokeWidth="2.2" />
      {rows.map((r, i) => (
        <circle key={r.key} cx={x(i)} cy={y(r.share)} r="2.6" fill="#1f2a5c">
          <title>{`${r.label}: CAMS ${p1(r.share)}, KFintech ${p1(100 - r.share)}; bottom-up CAMS ${p1(r.bu ?? r.share)}`}</title>
        </circle>
      ))}
    </svg>
  );
}

export default function MarketShareConsolidated({ camsShare, aum }: { camsShare: number; aum: { d: string; tot: number }[] }) {
  const live = useMemo(() => liveQuarter(aum), [aum]);
  const { qtrs: QTRS, fys: FYS } = useMemo(() => sharePeriods(live), [live]);
  const NEW_FIRST_Q = [...QTRS].reverse(), NEW_FIRST_FY = [...FYS].reverse();
  const REP = QTRS.filter((q) => !q.live);
  const last = REP[REP.length - 1], yAgo = REP[REP.length - 5], first = REP[0];
  const [fyRows, setFy] = useRows([NEW_FIRST_FY[0].key, NEW_FIRST_FY[1].key]);
  const [qRows, setQ] = useRows([NEW_FIRST_Q[0].key, NEW_FIRST_Q[1].key, NEW_FIRST_Q[2].key, NEW_FIRST_Q[4].key]);
  const gapRecent = Math.max(...REP.slice(REP.findIndex((q) => q.key === "Q1FY25")).map((q) => Math.abs(q.share - q.bu!)));
  const kfinCheck = Math.max(...RTA_SHARE.map((r) => Math.abs(r.industryCr / LAKH - r.reported.CAMS - r.reported.KFINTECH)));

  return (
    <div className="aa-stack">
      <section className="pl-panel" aria-label="RTA market share growth">
        <div className="pl-band">
          CAMS + KFintech · MF AUM market share <span className="pl-band-unit">₹ lakh Cr · quarterly average AUM · KFintech = 100% − CAMS · row 1 vs each row</span>
        </div>
        <div className="pl-row" style={{ overflowX: "auto" }}>
          <table className="pl-period" style={{ tableLayout: "auto", width: "100%", minWidth: 640 }}>
            <GrowthBlock title="Financial Year" chgLabel="YoY %" list={NEW_FIRST_FY} rows={fyRows} setRow={setFy} />
            <GrowthBlock title="Quarter>>" chgLabel="QoQ %" list={NEW_FIRST_Q} rows={qRows} setRow={setQ} />
          </table>
        </div>
      </section>

      <section className="pl-panel" aria-label="Market share summary">
        <Band title="CAMS vs KFintech · share of industry AAUM" unit={`latest ${last.label} (${RTA_SHARE[RTA_SHARE.length - 1].period})`} />
        <div style={{ padding: "8px 12px 4px" }}>
          <Kv
            rows={[
              [`CAMS / KFintech share, ${last.label}`, <b key="a">{`${p1(last.share)} / ${p1(100 - last.share)}`}</b>],
              [`CAMS change vs ${yAgo.label} / vs ${first.label}`, `${pp(last.share - yAgo.share)} / ${pp(last.share - first.share)}`],
              [`CAMS share, bottom-up from AMFI fund houses`, p1(last.bu!)],
              [`CAMS / KFintech share of the two RTAs' equity AAUM`, `${p1(last.eqShare!)} / ${p1(100 - last.eqShare!)}`],
              ...(live
                ? ([
                    [
                      `${live.p.label}: quarter to date, ${live.days} trading days to ${live.asOf}`,
                      <b key="l">{`CAMS ${lc(live.p.cams)} / KFintech ${lc(live.p.kfin)} lakh Cr · ${p1(live.p.share)} / ${p1(100 - live.p.share)}`}</b>,
                    ],
                  ] as [string, React.ReactNode][])
                : []),
              [`CAMS share used in the AUM Predictor`, `${p1(camsShare)} (${Math.abs(camsShare - last.share) < 0.5 ? "in line" : "differs"})`],
            ]}
          />
        </div>
        <div style={{ padding: "4px 12px 10px" }}>
          <ShareChart rows={QTRS} />
          <div style={{ fontSize: 12, color: "#6b6e75", paddingLeft: 44 }}>
            <span style={{ color: "#1f2a5c", fontWeight: 700 }}>━ CAMS reported ÷ AMFI</span>
            <span style={{ color: "#e07b26", fontWeight: 700, marginLeft: 16 }}>╍ CAMS bottom-up (AMFI fund houses × RTA mapping)</span>
            <span style={{ marginLeft: 16 }}>right axis: KFintech = 100% − CAMS</span>
          </div>
        </div>
      </section>

      <section className="pl-panel" aria-label="Market share by quarter">
        <Band title="By quarter" unit="₹ lakh Cr, quarterly average AUM; newest first" />
        <div className="ms-wrap" style={{ paddingTop: 10 }}>
          <table className="ms-t">
            <thead>
              <tr>
                <th scope="col">Quarter</th>
                <th scope="col">Industry (AMFI)</th>
                <th scope="col">QoQ</th>
                <th scope="col">YoY</th>
                <th scope="col">CAMS (MOFSL)</th>
                <th scope="col">QoQ</th>
                <th scope="col">YoY</th>
                <th scope="col">KFintech (industry − CAMS)</th>
                <th scope="col">QoQ</th>
                <th scope="col">YoY</th>
                <th scope="col">CAMS share</th>
                <th scope="col">KFintech share</th>
                <th scope="col">CAMS bottom-up</th>
              </tr>
            </thead>
            <tbody>
              {NEW_FIRST_Q.map((r, i) => {
                const q1 = NEW_FIRST_Q[i + 1], y1 = NEW_FIRST_Q[i + 4];
                const g = (k: "ind" | "cams" | "kfin", p?: P) => (p ? <Chg v={r[k] / p[k] - 1} /> : null);
                return (
                  <tr key={r.key} className={i === 0 ? "is-cur" : undefined}>
                    <th scope="row">{r.label}</th>
                    <td>{lc(r.ind)}</td>
                    <td>{g("ind", q1)}</td>
                    <td>{g("ind", y1)}</td>
                    <td>{lc(r.cams)}</td>
                    <td>{g("cams", q1)}</td>
                    <td>{g("cams", y1)}</td>
                    <td>{lc(r.kfin)}</td>
                    <td>{g("kfin", q1)}</td>
                    <td>{g("kfin", y1)}</td>
                    <td className="ms-yield">{p1(r.share)}</td>
                    <td className="ms-yield">{p1(100 - r.share)}</td>
                    <td>{r.bu == null ? "—" : p1(r.bu)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="nt-body">
          <ol>
            <li>
              <b>Method.</b>{" "}CAMS share = CAMS MF AAUM (as charted by MOFSL) ÷ AMFI industry quarterly average AUM. KFintech share = 100% − CAMS, so
              KFintech AAUM = industry − CAMS. Against KFintech&apos;s own MOFSL-charted AAUM this is within ₹{kfinCheck.toFixed(1)}{" "}lakh Cr in every quarter.
            </li>
            <li>
              <b>Cross-check.</b>{" "}&ldquo;CAMS bottom-up&rdquo; adds AMFI&apos;s fund-house AAUM for every AMC whose RTA is CAMS (AMFI member pages, see AMC
              Mapping). From Q1 FY25 it is within {gapRecent.toFixed(1)}{" "}pp of the reported share. Earlier it reads lower: in FY24 the two RTAs&apos; reported
              AAUM summed to up to 1% more than AMFI&apos;s total, and before Q3 FY23 L&amp;T MF and IDBI MF (merged since) are not mapped.
            </li>
            <li>
              <b>Financial years</b>{" "}are the average of their quarters; the current year is year to date (FY 27 YTD = Q1–Q2), as in AUM Summary. Growth compares row 1 with each
              other row (pick any period in the drop-downs).
            </li>
            <li>
              <b>Equity share</b>{" "}is CAMS&apos;s share of the two RTAs&apos; combined equity AAUM (AAUM × equity %, both from MOFSL); AMFI&apos;s fund-wise data has
              no equity split.
            </li>
            {live && (
              <li>
                <b>{live.p.label} (estimate).</b> {last.label}{" "}reported AAUM × the change in the dashboard&apos;s daily industry total AUM (same
                series as AUM Summary; live today in market hours): quarter-to-date average ÷ {last.label} average = {((live.g - 1) * 100).toFixed(1)}%
                so far. Applied to the industry and to CAMS; KFintech = industry − CAMS. Shares are held at {last.label}{" "}(they can&apos;t be observed
                live), and liquid and overnight funds, which that series leaves out, are assumed to move with the rest. Replaced by reported figures
                once AMFI and the companies publish the quarter.
              </li>
            )}
          </ol>
        </div>
      </section>

      <section className="pl-panel" aria-label="Sources">
        <Band title="Sources and cross-checks" />
        <div className="nt-body">
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            {[...MOSL_QUOTES.CAMS, ...MOSL_QUOTES.KFINTECH].map((m) => (
              <li key={m.q + m.src}>
                {m.src}, {m.q}: &ldquo;{m.text}&rdquo;.
              </li>
            ))}
            <li>
              MOFSL result updates (Story in charts, Exhibit 1–2): CAMS and KFintech quarterly MF AAUM and equity mix. Jan-2025 reports for Q1 FY23; the
              quarters they share with the Oct-2026 reports agree.
            </li>
            <li>
              AMFI, Average AUM fund-wise (quarterly, all fund houses):{" "}
              <a href={AMFI_AAUM_API} target="_blank" rel="noreferrer">
                {AMFI_AAUM_API}
              </a>
              . Values in ₹ lakh; AAUM excluding domestic fund of funds.
            </li>
          </ul>
        </div>
      </section>
    </div>
  );
}
