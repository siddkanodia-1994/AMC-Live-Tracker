import "server-only";
import { parseSotp, type KfinSotp } from "./sotp";
import { createClient } from "@supabase/supabase-js";
import { buildAumDaily } from "./aumModel";
import type { AumRow, Dataset } from "./data";
import { BUILTIN_VIEW, parseView, type SavedView } from "./view";
import { parseStoredFlows, type IndustryFlows } from "./industryFlows";
import { parseStoredHistory, parseTrackerHistory, type AmcHistory } from "./amcHistory";
import { DEFAULT_SD, DEFAULT_VALUATION, DEFAULT_WEIGHTS, parseSd, parseValuation, parseWeightsDefault, type SavedValuation, type SdLevels, type WeightsDefault } from "./valuation";
import { DEFAULT_MARKET_SHARE, parseMarketShare, type SavedMarketShare } from "./marketShare";
import { DEFAULT_FORECAST, parseForecast, type SavedForecast } from "./forecast";

const toAumRow = (r: {
  d: string;
  ex_debt: number;
  equity: number;
  ehs: number;
  debt: number;
  total: number;
  nifty500: number;
  is_anchor: boolean;
  is_provisional: boolean;
}): AumRow => ({
  d: r.d,
  exd: r.ex_debt,
  ehs: r.ehs,
  eq: r.equity,
  debt: r.debt,
  tot: r.total,
  n500: r.nifty500,
  rep: r.is_anchor,
  prov: r.is_provisional,
});

/** RTA_SUPABASE_URL / RTA_SUPABASE_PUBLISHABLE_KEY are not set on this server. */
export class RtaNotConfigured extends Error {
  constructor() {
    super("RTA data is not configured on this server");
  }
}

/** Port: the read key must be the publishable one; a secret key here would read past RLS. */
export function readKey(env: Record<string, string | undefined> = process.env): string | undefined {
  const key = env.RTA_SUPABASE_PUBLISHABLE_KEY;
  if (key && !key.startsWith("sb_publishable_")) throw new Error("RTA_SUPABASE_PUBLISHABLE_KEY must be the publishable (sb_publishable_…) key");
  return key;
}

const num = (v: unknown) => (v == null ? null : Number(v));

/** Page through a table (PostgREST caps responses at 1000 rows). */
async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

/** Load one RTA's dataset from Supabase. (AMC Live Tracker port: no bundled fallback; RtaNotConfigured instead.) */
export async function loadDataset(companyKey = "CAMS"): Promise<Dataset & { source: "supabase" }> {
  const url = process.env.RTA_SUPABASE_URL;
  const key = readKey();
  if (!url || !key) throw new RtaNotConfigured();

  const sb = createClient(url, key, { auth: { persistSession: false } });
  const [{ data: company, error: cErr }, prices, aum, { data: rate }] = await Promise.all([
    sb.from("companies").select("key,ticker,name").eq("key", companyKey).single(),
    fetchAll<Record<string, unknown>>((f, t) =>
      sb.from("daily_prices").select("d,close,mcap,pe,ps,nifty").eq("company_key", companyKey).order("d").range(f, t),
    ),
    fetchAll<Record<string, unknown>>((f, t) =>
      sb.from("industry_aum_daily").select("d,ex_debt,equity,ehs,debt,total,nifty500,is_anchor,is_provisional").order("d").range(f, t),
    ),
    sb.from("app_settings").select("value").eq("key", "debt_growth_rate").maybeSingle(),
  ]);
  if (cErr || !company) throw new Error(cErr?.message ?? `Unknown company ${companyKey}`);

  // Equity / Eq+Hyb+Sol columns are filled by the server rebuild. Until it has run, compute them
  // here from the same public inputs (anchors + NIFTY 500 closes + debt rate).
  let aumRows = aum;
  if (aum.some((r) => r.equity == null || r.ehs == null)) {
    const [anchors, closes] = await Promise.all([
      fetchAll<Record<string, unknown>>((f, t) => sb.from("aum_anchors").select("month,ex_debt,debt_total,equity,hybrid,solution_oriented").order("month").range(f, t)),
      fetchAll<Record<string, unknown>>((f, t) => sb.from("index_closes").select("d,close").eq("index_key", "NIFTY500").order("d").range(f, t)),
    ]);
    const built = buildAumDaily(
      anchors.map((a) => ({
        month: String(a.month),
        ex_debt: Number(a.ex_debt),
        debt: Number(a.debt_total),
        equity: Number(a.equity),
        hybrid: Number(a.hybrid),
        solution_oriented: Number(a.solution_oriented),
      })),
      closes.map((c) => ({ d: String(c.d), close: Number(c.close) })),
      Number.isFinite(Number(rate?.value)) ? Number(rate?.value) : 0.07,
    );
    const byD = new Map(built.rows.map((r) => [r.d, r]));
    aumRows = aum
      .filter((r) => byD.has(String(r.d)))
      .map((r) => ({ ...r, equity: r.equity ?? byD.get(String(r.d))!.equity, ehs: r.ehs ?? byD.get(String(r.d))!.ehs }));
  }

  const p = prices.map((r) => ({
    d: String(r.d),
    c: Number(r.close),
    mcap: Number(r.mcap),
    pe: num(r.pe),
    ps: num(r.ps),
    nifty: Number(r.nifty),
  }));
  return {
    source: "supabase",
    company: company as Dataset["company"],
    asOf: p[p.length - 1].d,
    prices: p,
    aum: aumRows.map((r) =>
      toAumRow({
        d: String(r.d),
        ex_debt: Number(r.ex_debt),
        equity: Number(r.equity),
        ehs: Number(r.ehs),
        debt: Number(r.debt),
        total: Number(r.total),
        nifty500: Number(r.nifty500),
        is_anchor: Boolean(r.is_anchor),
        is_provisional: Boolean(r.is_provisional),
      }),
    ),
    debtRate: Number.isFinite(Number(rate?.value)) ? Number(rate?.value) : 0.07,
  };
}

/** Site-wide default view (shared Save). Falls back to the built-in default if unset or invalid. */
export async function loadDefaultView(): Promise<SavedView> {
  const url = process.env.RTA_SUPABASE_URL;
  const key = readKey();
  if (!url || !key) return { ...BUILTIN_VIEW, savedAt: null };
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const { data } = await sb.from("app_settings").select("value").eq("key", "default_view").maybeSingle();
  const v = parseView(data?.value);
  const at = (data?.value as { savedAt?: unknown } | undefined)?.savedAt;
  return v ? { ...v, savedAt: typeof at === "string" ? at : null } : { ...BUILTIN_VIEW, savedAt: null };
}

/** Saved Valuation Model inputs for an RTA (shared Save); built-in defaults if unset or invalid. */
export async function loadValuation(companyKey = "CAMS"): Promise<SavedValuation> {
  const url = process.env.RTA_SUPABASE_URL;
  const key = readKey();
  if (!url || !key) return { ...DEFAULT_VALUATION, savedAt: null };
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const { data } = await sb.from("app_settings").select("value").eq("key", `valuation.${companyKey}`).maybeSingle();
  const v = parseValuation(data?.value);
  const at = (data?.value as { savedAt?: unknown } | undefined)?.savedAt;
  return v ? { ...v, savedAt: typeof at === "string" ? at : null } : { ...DEFAULT_VALUATION, savedAt: null };
}

/** Shared default SD levels for the Valuation Model (RTAs without their own levels follow it). */
export async function loadSdDefault(): Promise<SdLevels> {
  const url = process.env.RTA_SUPABASE_URL;
  const key = readKey();
  if (!url || !key) return DEFAULT_SD;
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const { data } = await sb.from("app_settings").select("value").eq("key", "valuation.sd_default").maybeSingle();
  return parseSd(data?.value) ?? DEFAULT_SD;
}

/** Shared default weights (Ratio / Best fit / PE / Mcap-Sales) for RTAs without their own. */
export async function loadWeightsDefault(): Promise<WeightsDefault> {
  const url = process.env.RTA_SUPABASE_URL;
  const key = readKey();
  if (!url || !key) return DEFAULT_WEIGHTS;
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const { data } = await sb.from("app_settings").select("value").eq("key", "valuation.weights_default").maybeSingle();
  return parseWeightsDefault(data?.value) ?? DEFAULT_WEIGHTS;
}

/** AMFI industry monthly flows (SIP / net / bulk) as his daily cron stored them from our /api/industry-monthly-flows
 *  (port: read from his app_settings, like everything else here, so both sites show the same months). */
export async function loadIndustryFlows(): Promise<IndustryFlows> {
  const url = process.env.RTA_SUPABASE_URL;
  const key = readKey();
  if (!url || !key) return { points: [], syncedAt: null };
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const { data } = await sb.from("app_settings").select("value").eq("key", "industry_monthly_flows").maybeSingle();
  return parseStoredFlows(data?.value);
}

/** AMC-wise daily equity AUM history, stored by his daily cron (app_settings amc_equity_history) from this app's
 *  public /api/aum-history-range (port: read from his app_settings, like everything else here). */
export async function loadAmcHistory(): Promise<AmcHistory | null> {
  const url = process.env.RTA_SUPABASE_URL;
  const key = readKey();
  if (!url || !key) return null;
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const { data } = await sb.from("app_settings").select("value").eq("key", "amc_equity_history").maybeSingle();
  const stored = parseStoredHistory(data?.value);
  if (stored) return stored;
  // Not stored yet (before his first daily job): read the tracker's public history directly (read-only GET).
  try {
    const src = "https://amc-live-aum-tracker.vercel.app/api/aum-history-range";
    const res = await fetch(`${src}?from=2022-01-01&to=${new Date().toISOString().slice(0, 10)}`, {
      headers: { "User-Agent": "rta-live-aum-tracker (read-only)" },
      next: { revalidate: 3600 },
    });
    return res.ok ? parseTrackerHistory(await res.json(), src) : null;
  } catch {
    return null;
  }
}

export async function loadMarketShare(): Promise<SavedMarketShare> {
  const url = process.env.RTA_SUPABASE_URL;
  const key = readKey();
  if (!url || !key) return { ...DEFAULT_MARKET_SHARE, savedAt: null };
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const { data } = await sb.from("app_settings").select("value").eq("key", "market_share").maybeSingle();
  const v = parseMarketShare(data?.value);
  const at = (data?.value as { savedAt?: unknown } | undefined)?.savedAt;
  return v ? { ...v, savedAt: typeof at === "string" ? at : null } : { ...DEFAULT_MARKET_SHARE, savedAt: null };
}

export async function loadKfinSotp(): Promise<KfinSotp | null> {
  const url = process.env.RTA_SUPABASE_URL;
  const key = readKey();
  if (!url || !key) return null;
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const { data } = await sb.from("app_settings").select("value").eq("key", "kfin_sotp").maybeSingle();
  return parseSotp(data?.value);
}

export async function loadForecast(): Promise<SavedForecast> {
  const url = process.env.RTA_SUPABASE_URL;
  const key = readKey();
  if (!url || !key) return { ...DEFAULT_FORECAST, savedAt: null };
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const { data } = await sb.from("app_settings").select("value").eq("key", "quarter_forecast").maybeSingle();
  const v = parseForecast(data?.value);
  const at = (data?.value as { savedAt?: unknown } | undefined)?.savedAt;
  return v ? { ...v, savedAt: typeof at === "string" ? at : null } : { ...DEFAULT_FORECAST, savedAt: null };
}

export interface AmcAumRow {
  slug: string;
  name: string;
  reportPeriod: string;
  reportedAumCr: number;
  liveAumCr: number;
  avg90AumCr: number | null;
}
/** Latest per-AMC equity AUM snapshot (read daily from the public AMC Live AUM Tracker page). */
export async function loadAmcAum(): Promise<{ d: string | null; rows: AmcAumRow[] }> {
  const url = process.env.RTA_SUPABASE_URL;
  const key = readKey();
  if (!url || !key) return { d: null, rows: [] };
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const { data: last } = await sb.from("amc_equity_aum").select("d").order("d", { ascending: false }).limit(1).maybeSingle();
  if (!last) return { d: null, rows: [] };
  const { data } = await sb.from("amc_equity_aum").select("slug,name,report_period,reported_aum_cr,live_aum_cr,avg90_aum_cr").eq("d", last.d);
  return {
    d: String(last.d),
    rows: (data ?? []).map((r) => ({
      slug: String(r.slug),
      name: String(r.name),
      reportPeriod: String(r.report_period),
      reportedAumCr: Number(r.reported_aum_cr),
      liveAumCr: Number(r.live_aum_cr),
      avg90AumCr: r.avg90_aum_cr == null ? null : Number(r.avg90_aum_cr),
    })),
  };
}

export interface AmcAaum {
  period: string | null; // AMFI quarter, e.g. "July - September 2026"
  byKey: Record<string, number>; // amcKey(name) -> AAUM ₹ Cr (all categories, excl. domestic FoF)
  industry: number; // sum over all fund houses
  names: Record<string, string>; // amcKey -> AMFI fund-house name
}
/** Latest quarter of AMC-wise total AAUM (AMFI). */
export async function loadAmcAaum(): Promise<AmcAaum> {
  const empty: AmcAaum = { period: null, byKey: {}, industry: 0, names: {} };
  const url = process.env.RTA_SUPABASE_URL;
  const key = readKey();
  if (!url || !key) return empty;
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const { data: last } = await sb.from("amc_total_aaum").select("period").order("period_end", { ascending: false }).limit(1).maybeSingle();
  if (!last) return empty;
  const { data } = await sb.from("amc_total_aaum").select("name_key,name,aaum_cr").eq("period", last.period);
  const byKey: Record<string, number> = {};
  const names: Record<string, string> = {};
  for (const r of data ?? []) {
    byKey[String(r.name_key)] = Number(r.aaum_cr);
    names[String(r.name_key)] = String(r.name);
  }
  return { period: String(last.period), byKey, industry: Object.values(byKey).reduce((a, b) => a + b, 0), names };
}
