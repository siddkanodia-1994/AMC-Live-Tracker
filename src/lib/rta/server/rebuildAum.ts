import "server-only";
import { dropRtaCache } from "./payload-cache";
import { buildAumDaily, type IndexClose } from "../aumModel";
import { logOp, supabaseAdmin } from "./supabase";

export const NIFTY500_KEY = "NIFTY500";

async function all<T>(q: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const out: T[] = [];
  for (let f = 0; ; f += 1000) {
    const { data, error } = await q(f, f + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

export async function getDebtRate(): Promise<number> {
  const { data } = await supabaseAdmin().from("app_settings").select("value").eq("key", "debt_growth_rate").maybeSingle();
  const v = Number(data?.value);
  return Number.isFinite(v) ? v : 0.07;
}

/** Recompute industry_aum_daily from AMFI month-end anchors + NIFTY 500 closes + the debt growth rate. */
export async function rebuildAum(trigger: string) {
  const sb = supabaseAdmin();
  const [anchors, closes, rate] = await Promise.all([
    all<Record<string, unknown>>((f, t) => sb.from("aum_anchors").select("month,ex_debt,debt_total,equity,hybrid,solution_oriented").order("month").range(f, t)),
    all<IndexClose>((f, t) => sb.from("index_closes").select("d,close").eq("index_key", NIFTY500_KEY).order("d").range(f, t)),
    getDebtRate(),
  ]);
  const b = buildAumDaily(
    anchors.map((a) => ({
      month: String(a.month),
      ex_debt: Number(a.ex_debt),
      debt: Number(a.debt_total),
      equity: Number(a.equity),
      hybrid: Number(a.hybrid),
      solution_oriented: Number(a.solution_oriented),
    })),
    closes.map((c) => ({ d: String(c.d), close: Number(c.close) })),
    rate,
  );
  if (!b.rows.length) throw new Error("AUM model produced no rows");
  const r2 = (x: number) => Math.round(x * 100) / 100;
  const rows = b.rows.map((r) => ({
    ...r,
    equity: r2(r.equity),
    ehs: r2(r.ehs),
    ex_debt: r2(r.ex_debt),
    debt: r2(r.debt),
    total: r2(r.total),
    ex_debt_raw: r2(r.ex_debt_raw),
    debt_raw: r2(r.debt_raw),
  }));
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await sb.from("industry_aum_daily").upsert(rows.slice(i, i + 500), { onConflict: "d" });
    if (error) throw new Error(`industry_aum_daily: ${error.message}`);
  }
  // drop rows the model no longer produces (e.g. a removed close)
  const { error: delErr } = await sb.from("industry_aum_daily").delete().or(`d.lt.${rows[0].d},d.gt.${rows[rows.length - 1].d}`);
  if (delErr) throw new Error(delErr.message);

  dropRtaCache();
  const prov = rows.filter((r) => r.is_provisional);
  const msg = `AUM model rebuilt: ${rows.length} days ${rows[0].d} → ${rows[rows.length - 1].d}, debt rate ${(rate * 100).toFixed(2)}%${
    prov.length ? `, provisional from ${prov[0].d}` : ""
  }${b.flags.length ? ` · ${b.flags.join("; ")}` : ""}`;
  await logOp("aum", b.flags.length ? "warn" : "ok", msg, { trigger });
  return { days: rows.length, from: rows[0].d, to: rows[rows.length - 1].d, provisionalFrom: prov[0]?.d ?? null, rate, flags: b.flags, qa: b.qa };
}
