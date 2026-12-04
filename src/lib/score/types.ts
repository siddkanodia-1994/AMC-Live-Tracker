// Ported verbatim from tusk-amc-dashboard @ 8eb55f9 (src/lib/supabase.ts) -- AMC Score.
// Keep it identical to the source: the figures must match the old site.

// Types
export interface AMC {
  id: string;
  name: string;
  display_name: string;
  is_active: boolean;
  color_hex: string;
}

export interface FundCategory {
  id: number;
  name: string;
  parent_category: "equity" | "debt" | "hybrid" | "solution" | "other";
  amfi_category_id: number;
  amfi_subcategory_id: number;
}

export interface AmcScore {
  id: number;
  snapshot_date: string;
  amc_id: string;
  parent_category: string | null;
  total_aum: number;
  amc_weighted_score: number;
  market_weighted_score: number;
  margin_adjusted_score: number | null;
  rank_amc_weighted: number;
  rank_market_weighted: number;
  rank_margin_adjusted: number | null;
}

export interface FundScore {
  id: number;
  snapshot_date: string;
  scheme_name: string;
  amc_id: string;
  fund_category_id: number;
  excess_return_1y: number | null;
  excess_return_3y: number | null;
  excess_return_5y: number | null;
  excess_return_10y: number | null;
  score_1y: number | null;
  score_3y: number | null;
  score_5y: number | null;
  score_10y: number | null;
  final_score: number;
  market_share_pct: number;
  market_weighted_score: number;
}

export type SnapshotSource = "monthly" | "weekly_frozen" | "mtd";

export interface MonthlySnapshot {
  id: number;
  snapshot_date: string;
  fund_category_id: number;
  scheme_name: string;
  benchmark: string | null;
  amc_id: string;
  return_1y: number | null;
  return_3y: number | null;
  return_5y: number | null;
  return_10y: number | null;
  benchmark_return_1y: number | null;
  benchmark_return_3y: number | null;
  benchmark_return_5y: number | null;
  benchmark_return_10y: number | null;
  aum_crores: number | null;
  is_frozen: boolean;
  source: SnapshotSource;
  frozen_at: string | null;
  frozen_by: string | null;
  amfi_report_date: string | null;
}

// Shape returned by the get_snapshot_dates RPC (post-Phase-1).
// Older deployments return only `snapshot_date`; new fields are optional so the
// frontend stays compatible during the migration window.
export interface SnapshotDate {
  snapshot_date: string;
  source?: SnapshotSource;
  is_frozen?: boolean;
  frozen_at?: string | null;
}

// Phase 2 audit log row (returned by list_freeze_audit RPC and freeze_audit_log table).
export type FreezeAuditStatus =
  | "running" | "success" | "failed" | "already_frozen" | "unfrozen";

export interface FreezeAuditEntry {
  id: number;
  snapshot_date: string;
  amfi_report_date: string | null;
  actor: string;
  started_at: string;
  completed_at: string | null;
  status: FreezeAuditStatus;
  records_inserted: number | null;
  records_skipped_frozen: number | null;
  scoring_funds: number | null;
  scoring_amcs: number | null;
  error_step: string | null;
  error_message: string | null;
}

export interface DataQuality {
  snapshot_date: string;
  status: string;
  message: string | null;
  fell_back_to: string | null;
  benchmark_coverage_pct: number | null;
}
