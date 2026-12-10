"use client";
import type { AmcAaum, AmcAumRow } from "@/lib/rta/load";
import { AMC_RTA, amcKey, RTA_EQUITY_SHARE, RTA_TOTAL_AAUM } from "@/lib/rta/amcRta";
import { RTAS, type RtaKey } from "@/lib/rta/quarterly";
import { fmtShort, inr } from "@/lib/rta/stats";
import { Band, Chg } from "../ui";

const pct = (v: number | null | undefined, dp = 1) => (v == null || !isFinite(v) ? "—" : `${(v * 100).toFixed(dp)}%`);
const monthTxt = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return `${MON[m - 1]}-${String(y).slice(2)}`;
};
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "July - September 2026" -> "Jul–Sep-26" */
const qtrTxt = (p: string | null) => {
  const m = p?.match(/^([A-Za-z]{3})[a-z]*\s*-\s*([A-Za-z]{3})[a-z]*\s+(\d{4})/);
  return m ? `${m[1]}–${m[2]}-${m[3].slice(2)}` : p ?? "";
};

export default function AmcMapping({
  amc,
  aaum,
  company,
  totalAumNow,
  camsShare,
}: {
  amc: { d: string | null; rows: AmcAumRow[] };
  aaum: AmcAaum;
  company: string;
  totalAumNow: number; // dashboard's latest modelled industry Total AUM (incl. liquid & overnight)
  camsShare: number; // % (AUM Predictor market share)
}) {
  const cur: RtaKey = company === "KFINTECH" ? "KFINTECH" : "CAMS";
  if (!amc.d || !amc.rows.length) {
    return <p className="aa-note">No AMC AUM snapshot yet: it is read from the AMC Live AUM Tracker after the 17:00 IST daily job.</p>;
  }
  const rows = amc.rows.map((r) => {
    const tot = aaum.byKey[amcKey(r.name)] ?? null;
    return { ...r, map: AMC_RTA[r.slug] ?? null, aaum: tot, eqPct: tot ? r.reportedAumCr / tot : null };
  });
  const q = qtrTxt(aaum.period);
  const trackerKeys = new Set(rows.map((r) => amcKey(r.name)));
  const notOnTracker = Object.entries(aaum.names).filter(([k]) => !trackerKeys.has(k));
  const notOnTrackerAaum = notOnTracker.reduce((a, [k]) => a + (aaum.byKey[k] ?? 0), 0);
  const total = { rep: rows.reduce((a, r) => a + r.reportedAumCr, 0), live: rows.reduce((a, r) => a + r.liveAumCr, 0) };
  const period = rows[0].reportPeriod;
  const groups: { key: RtaKey | "UNMAPPED"; name: string }[] = [...RTAS, { key: "UNMAPPED", name: "Not mapped" }];
  const summary = groups
    .map((g) => {
      const rs = rows.filter((r) => (r.map?.rta ?? "UNMAPPED") === g.key);
      const rep = rs.reduce((a, r) => a + r.reportedAumCr, 0);
      const live = rs.reduce((a, r) => a + r.liveAumCr, 0);
      const avg = rs.reduce((a, r) => a + (r.avg90AumCr ?? r.liveAumCr), 0);
      return { ...g, n: rs.length, listed: rs.filter((r) => r.map?.listed).length, rep, live, avg, share: live / total.live };
    })
    .filter((g) => g.n > 0);
  const mine = rows.filter((r) => r.map?.rta === cur).sort((a, b) => b.liveAumCr - a.liveAumCr);
  const mineLive = mine.reduce((a, r) => a + r.liveAumCr, 0);
  const mineAaum = mine.reduce((a, r) => a + (r.aaum ?? 0), 0);
  const name = RTAS.find((r) => r.key === cur)!.name;
  const unmapped = rows.filter((r) => !r.map?.rta);

  // Equity as a share of the total AUM each RTA services, three ways (for checking).
  const eqMix = RTAS.map((c) => {
    const rs = rows.filter((r) => r.map?.rta === c.key);
    const rep = rs.reduce((a, r) => a + r.reportedAumCr, 0);
    const live = rs.reduce((a, r) => a + r.liveAumCr, 0);
    const total = RTA_TOTAL_AAUM.value[c.key];
    const sh = (c.key === "CAMS" ? camsShare : 100 - camsShare) / 100;
    const dash = totalAumNow * sh;
    const withA = rs.filter((r) => r.aaum);
    const amfi = withA.reduce((a, r) => a + (r.aaum ?? 0), 0);
    const repA = withA.reduce((a, r) => a + r.reportedAumCr, 0);
    return { ...c, rep, live, total, dash, sh, a: rep / total, b: live / dash, w: RTA_TOTAL_AAUM.workbookEquityShare[c.key], amfi, d: amfi ? repA / amfi : null };
  });

  return (
    <div className="aa-stack">
      <section className="pl-panel" aria-label="RTA equity AUM by AMC">
        <Band title="RTA equity AUM by AMC client" unit={`₹ Cr · equity AUM of ${rows.length} AMCs · live as of ${fmtShort(amc.d)}`} />
        <div className="ms-wrap" style={{ paddingTop: 10 }}>
          <table className="ms-t">
            <thead>
              <tr>
                <th scope="col">RTA</th>
                <th scope="col">AMCs</th>
                <th scope="col">Listed AMCs</th>
                <th scope="col">Reported ({monthTxt(period)})</th>
                <th scope="col">Live</th>
                <th scope="col">90-day avg</th>
                <th scope="col">Share of equity AUM (live)</th>
                <th scope="col">Reported equity share</th>
              </tr>
            </thead>
            <tbody>
              {summary.map((g) => (
                <tr key={g.key} className={g.key === cur ? "is-cur" : ""}>
                  <th scope="row">{g.name}</th>
                  <td>{g.n}</td>
                  <td>{g.listed}</td>
                  <td>{inr(g.rep)}</td>
                  <td>{inr(g.live)}</td>
                  <td>{inr(g.avg)}</td>
                  <td className="ms-yield">{pct(g.share)}</td>
                  <td>{g.key === "UNMAPPED" ? "" : pct(RTA_EQUITY_SHARE.value[g.key as RtaKey])}</td>
                </tr>
              ))}
              <tr className="ms-strong">
                <th scope="row">All AMCs</th>
                <td>{rows.length}</td>
                <td>{rows.filter((r) => r.map?.listed).length}</td>
                <td>{inr(total.rep)}</td>
                <td>{inr(total.live)}</td>
                <td>{inr(rows.reduce((a, r) => a + (r.avg90AumCr ?? r.liveAumCr), 0))}</td>
                <td>100%</td>
                <td />
              </tr>
            </tbody>
          </table>
        </div>
        <p className="aa-note" style={{ padding: "8px 12px 12px" }}>
          Equity AUM per AMC is read once a day (17:00 IST) from the public AMC Live AUM Tracker page, read-only: reported = month-end ({monthTxt(period)}),
          live = repriced to the latest close, 90-day avg = average live AUM. Each AMC is mapped to the RTA that services its schemes (sources in the table
          below). Reported equity share: {RTA_EQUITY_SHARE.source}.
          {unmapped.length > 0 && ` Not mapped yet: ${unmapped.map((r) => r.name).join(", ")}.`}
        </p>
      </section>

      <section className="pl-panel" aria-label="Equity share of AUM serviced">
        <Band title="Equity as % of total AUM serviced" unit="₹ Cr · three cuts, for checking" />
        <div className="ms-wrap" style={{ paddingTop: 10 }}>
          <table className="ms-t">
            <thead>
              <tr>
                <th scope="col">RTA</th>
                <th scope="col">Equity AUM, reported ({monthTxt(period)})</th>
                <th scope="col">Total AAUM serviced ({RTA_TOTAL_AAUM.period})</th>
                <th scope="col">Equity % (1)</th>
                <th scope="col">Equity AUM, live</th>
                <th scope="col">Dashboard total × share</th>
                <th scope="col">Equity % (2)</th>
                <th scope="col">Workbook equity % (3)</th>
                <th scope="col">AMFI AAUM of its AMCs ({q})</th>
                <th scope="col">Equity % (4)</th>
              </tr>
            </thead>
            <tbody>
              {eqMix.map((m) => (
                <tr key={m.key} className={m.key === cur ? "is-cur" : ""}>
                  <th scope="row">{m.name}</th>
                  <td>{inr(m.rep)}</td>
                  <td>{inr(m.total)}</td>
                  <td className="ms-yield">{pct(m.a)}</td>
                  <td>{inr(m.live)}</td>
                  <td>{inr(m.dash)}</td>
                  <td className="ms-yield">{pct(m.b)}</td>
                  <td className="ms-yield">{pct(m.w)}</td>
                  <td>{inr(m.amfi)}</td>
                  <td className="ms-yield">{pct(m.d)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="aa-note" style={{ padding: "8px 12px 12px" }}>
          (1) Equity AUM of the RTA&apos;s AMC clients (AMC tracker, month-end {monthTxt(period)}) ÷ total MF AAUM it services, all categories incl. liquid
          and ETFs ({RTA_TOTAL_AAUM.source}). (2) Live equity AUM ÷ this dashboard&apos;s latest industry Total AUM (₹{inr(totalAumNow)}{" "}Cr, includes
          liquid and overnight) × market share ({camsShare}% / {100 - camsShare}%). (3) The workbook&apos;s modelled equity share of RTA AUM, where equity
          includes hybrid and solution-oriented funds (excludes ETFs). The AMC tracker counts equity holdings (equity schemes and the equity part of hybrids,
          incl. ETFs and index funds), so the definitions differ; the periods also differ by a month. (4) Like-for-like per AMC: the summed
          equity AUM of the RTA&apos;s AMC clients ÷ the same AMCs&apos; total AAUM from AMFI&apos;s fund-wise Average AUM ({aaum.period ?? "not loaded"}, all
          categories, excl. domestic fund-of-funds). AMFI also lists {notOnTracker.length} fund houses the AMC tracker doesn&apos;t cover (₹{inr(notOnTrackerAaum)}{" "}Cr
          {notOnTracker.length > 0 && `: ${notOnTracker.map(([, n]) => n).join(", ")}`}).
        </p>
      </section>

      <section className="pl-panel" aria-label="AMC clients">
        <Band title={`${name} · AMC clients`} unit={`₹ Cr · equity AUM · ${mine.length} AMCs · ₹${inr(mineLive)} Cr live`} />
        <div className="ms-wrap" style={{ paddingTop: 10 }}>
          <table className="ms-t">
            <thead>
              <tr>
                <th scope="col">AMC</th>
                <th scope="col">Listed</th>
                <th scope="col">Reported ({monthTxt(period)})</th>
                <th scope="col">Live</th>
                <th scope="col">Live vs reported</th>
                <th scope="col">90-day avg</th>
                <th scope="col">Total AAUM, AMFI ({q})</th>
                <th scope="col">Equity % of total AUM</th>
                <th scope="col">Share of {name}</th>
                <th scope="col">Share of industry</th>
                <th scope="col">Mapping source</th>
              </tr>
            </thead>
            <tbody>
              {mine.map((r) => (
                <tr key={r.slug}>
                  <th scope="row">{r.name}</th>
                  <td>{r.map?.listed ?? ""}</td>
                  <td>{inr(r.reportedAumCr)}</td>
                  <td>{inr(r.liveAumCr)}</td>
                  <td>
                    <Chg v={r.liveAumCr / r.reportedAumCr - 1} />
                  </td>
                  <td>{inr(r.avg90AumCr)}</td>
                  <td>{inr(r.aaum)}</td>
                  <td className="ms-yield">{pct(r.eqPct)}</td>
                  <td className="ms-yield">{pct(r.liveAumCr / mineLive)}</td>
                  <td>{pct(r.liveAumCr / total.live)}</td>
                  <td className="amc-src">
                    {r.map?.url ? (
                      <a href={r.map.url} target="_blank" rel="noopener noreferrer">
                        {r.map.source}
                      </a>
                    ) : (
                      r.map?.source
                    )}
                    {r.map?.confidence && r.map.confidence !== "high" && <small> · {r.map.confidence}</small>}
                    {r.map?.note && <small> · {r.map.note}</small>}
                  </td>
                </tr>
              ))}
              <tr className="ms-strong">
                <th scope="row">{name} total</th>
                <td>{mine.filter((r) => r.map?.listed).length} listed</td>
                <td>{inr(mine.reduce((a, r) => a + r.reportedAumCr, 0))}</td>
                <td>{inr(mineLive)}</td>
                <td>
                  <Chg v={mineLive / mine.reduce((a, r) => a + r.reportedAumCr, 0) - 1} />
                </td>
                <td>{inr(mine.reduce((a, r) => a + (r.avg90AumCr ?? r.liveAumCr), 0))}</td>
                <td>{inr(mineAaum)}</td>
                <td className="ms-yield">{pct(mineAaum ? mine.filter((r) => r.aaum).reduce((a, r) => a + r.reportedAumCr, 0) / mineAaum : null)}</td>
                <td>100%</td>
                <td>{pct(mineLive / total.live)}</td>
                <td />
              </tr>
            </tbody>
          </table>
        </div>
        <p className="aa-note" style={{ padding: "8px 12px 12px" }}>
          Switch between CAMS and KFintech with the RTA tabs above. Listed = the AMC&apos;s NSE ticker. Equity % of total AUM = reported equity AUM ({monthTxt(period)}) ÷ the AMC&apos;s total AAUM across
          all categories ({aaum.period ?? "not loaded"}, AMFI fund-wise Average AUM, refreshed by the daily job when AMFI posts a new quarter); the periods differ by a month. Mappings are from each AMC&apos;s AMFI member page (checked 24-Nov-2026); update lib/amcRta.ts if an AMC moves RTA.
        </p>
      </section>
    </div>
  );
}
