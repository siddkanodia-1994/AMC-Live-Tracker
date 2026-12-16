# Claude ledger

A running record of what has been built in this dashboard, kept for Claude sessions so each one starts
from the current state instead of re-discovering it. Newest first. Add one line per merged PR (date,
PR number, what changed and where it lives); fold old months into a summary line once they are stable.
Runtime outcomes (cron steps, probe checks, agent repairs) are a different ledger: `ops_run_log`,
shown on `/admin` → Agent Ops.

_Last updated: 2026-12-16 (through PR #41)._

## Project map

- **Stack:** Next.js 16 App Router + TypeScript, Tailwind v4 + shadcn/ui, `next-themes`, Recharts, SWR,
  Drizzle ORM on Neon Postgres (`drizzle/` migrations, latest `0040_industry_amfi_aum`), Supabase read for
  AMC Score data, Vitest, deployed on Vercel. Read `node_modules/next/dist/docs/` before writing Next code.
- **Data sources:** monthly Mirae MF Tracker workbook (holdings, imported via `/admin` or `npm run import`),
  DHAN live and historical prices (NSE equities, indices, MCX), Finnhub + FX for US holdings, AMFI
  (industry SIP / net flows, month-end AUM, Gold/Silver ETF anchors, TER), Ace Equity valuation export.
- **Refresh pattern:** SWR polls the live routes every 45 s (`POLL_INTERVAL_MS`), the server caches one
  live computation for 45 s (8 h off-hours) and dedupes instruments before calling DHAN; DHAN is only called in
  market hours. Vercel crons: daily snapshot 16:05 IST weekdays, 18:05 IST retry, ETF exit anchors daily.
  GitHub Actions: CI (tsc, vitest, lint), ops probe, US price refresh, gitleaks.
- **Main tabs** (`src/components/amc/amc-grid.tsx`): AMC Analytics, Overview, Gold & Silver ETFs, Stock
  Correlation, Regression, Equity AUM Growth, Total AUM Growth, Sectoral Holdings, Cash Holdings, Backtest,
  Stock, Daily Data, Corrections Log. Header carries the live clock, Live/Closed badge, Incl. Est. Flow and
  Incl. Gold/Silver toggles, and industry stats on a second row.
- **AMC Analytics** (`src/components/amc/amc-analytics/`): sidebar switch AUM | SCORE | RTA | INDICES.
  AUM sections: AUM Summary (Period Ledger table, Industry tab), SIP & Score, Industry SIP, AUM Predictor
  (take rate, TER, PAT), Ratio, Regression, Valuation Model. SCORE is the ported AMC Score dashboard
  (`src/components/amc/score/`), RTA the ported RTA tracker (`src/components/amc/rta/`), INDICES the index
  summary (`src/components/amc/indices/`).
- **Design language:** grey page canvas `#adb5bd`, white cards, Calibri/Carlito body, Source Serif for AMC
  names, IBM Plex for table numbers. AMC Analytics uses the "Period Ledger" look (`amc-analytics.css`):
  square corners, black `#050505` table headers, red `#e31b23` grid rules, green/red change chips
  (`#c6efce` / `#ffc7ce`), purple for modelled values, blue outline for typed inputs, "(proj.)" labels for
  projections. Dark mode via `next-themes`; SCORE charts default dark with their own sun/moon switch.
- **Saves:** owner signs in with the admin secret (signed httpOnly cookie, `src/lib/auth/owner-session.ts`);
  owner saves are shared for everyone, visitors' edits stay private in their browser
  (`src/lib/private-edits/`). "Save as default" buttons store per-view defaults server-side.
- **Ops:** `ops_run_log` ledger, `scripts/ops/probe.ts` checks, Claude agent roles and workflows in
  `.claude/` gated by `.claude/hooks/agent-gate.py`. See README "Operations".

## Working conventions

- One PR per change, squash-merged to `main`; PR title is the user-facing change ("Tab: what changed").
- Before any UI change ships, preview it on the live dashboard (screen-only) with a screenshot, and offer
  choices as a short poll with a recommended option.
- Never change a live AUM number without an audit note saying why; keep audits in the PR body.
- `npx tsc --noEmit`, `npm test`, `npm run lint` and `npm run build` must pass before merge.
- This repo is public: no secrets, personal data or internal links in code, commits or PR text.

## Log

### December 2026

- 2026-12-15 #41 AUM Predictor TER table: every row from AMFI base expense ratio (ex-GST), weighted across
  all funds of each category; gold cells fixed.
- 2026-12-14 #40 Indices tab reads live index levels from the tracker's own DHAN feed.
- 2026-12-14 #33 TER table: hybrid split out of equity, ETF row dropped.
- 2026-12-14 #39 RTA port: AMC-wise AUM Total / Equity toggle.
- 2026-12-12 #38 Q4 FY 2028 YoY dropdown (vs FY 27 proj. / Q4 FY 27 proj.) and "(proj.)" labels.
- 2026-12-12 #36 Typed Q4 FY 2028 row above the FY 2028 row in AUM Summary.
- 2026-12-12 #37, #35 Stronger block divider lines on Overview and Gold & Silver; AMC header left-aligned.
- 2026-12-12 #34 Gold & Silver tab: Total-first table with market share and net flows; launch-month fix.
- 2026-12-12 #31, #32 Gold/Silver ETF month-end exit AUM anchors loaded from AMFI (audited against AMFI
  Nov data); blend included in the Overview's past-date view.
- 2026-12-11 #27–#29 Indices tab: Index Summary with Exit toggle (replaced the FYTD return row).
- 2026-12-11 #24–#26 Industry SIP: Industry AUM YoY (Equity / Total), PE vs YoY regression above
  Growth ÷ PE, owner-only Save view.
- 2026-12-11 #30, 2026-12-10 #20 RTA ports (PE vs YoY fit and earlier upstream commits).
- 2026-12-10 #23 AUM Summary: Industry tab with AMFI-anchored daily industry AUM.
- 2026-12-10 #22 AUM Predictor: take rate % by fund category for the 8 listed AMCs.
- 2026-12-09 #21 AUM Summary: FY (proj.) row and a manual FY 2028 row with Project Q4 on.
- 2026-12-08 #18 Owner-only shared saves, private edits for visitors.
- 2026-12-08 #13, #16 Incl. Est. Flow: prorated averages, follows the toggle everywhere, uses SCORE's
  equity net flows for the 8 listed AMCs.
- 2026-12-08 #14, #15 Summary and Fortnightly tabs removed; SIP / Eq AUM heat map editable.
- 2026-12-08 #17 Provisional NSE 2027 holidays.
- 2026-12-08 #12 PAT estimates row on AUM Predictor.
- 2026-12-08 #5–#11 Industry SIP trend on daily AUM YoY with N-day average, pinned/unpinned controls,
  net flows growth and Bulk flows charts; Project Q4 toggle in AUM Summary; FY23 backfill.
- 2026-12-05 #1–#4 Target Price ±2 SD Base and per-AMC weights; weekly report SD levels; publish a checked
  weekly report from `/admin`.
- 2026-12-04 AMC Score and RTA dashboards merged into AMC Analytics (AUM | SCORE | RTA); SCORE charts dark
  with their own switch; industry stats moved into the header.

### Earlier (summary)

- **November 2026:** AMC Analytics tab (Period Ledger AUM Summary, Ratio, Regression, Valuation Model with
  Bear/Base/Bull, Target Price, SIP & Score, Industry SIP), Saturday AMC Weekly Update report, ops ledger +
  probe + Agent Ops panel, Claude agent graph with hook gates, CI and unit tests, valuation band charts.
- **October 2026:** Regression tab and model fair value, Gold/Silver blend toggle, Fortnightly tab (later
  removed), SIP growth sections, flow-estimate toggle, Summary PDF/Excel export.
- **September 2026:** Stock Correlation tab (Corr/R², Z-score, levels toggle, Excel export with formulas),
  Compare AMCs, Gold & Silver ETFs per AMC, AUM trend share-price overlay.
- **July–August 2026:** live AUM engine (DHAN + Finnhub/FX), daily snapshots and backfill, Overview,
  AMC detail, Stock, Daily Data, Sectoral and Cash Holdings tabs, split/bonus auto-detection, outage
  reclaim, Corrections Log, benchmark index rows.
