// What makes a weekly report publishable, shared by `agent-cli report publish`
// and /admin's "Publish a checked report": a pass stamp that still matches
// the figures and commentary it was given, a clean mechanical number check,
// and figures that still match a fresh computation from production.

import { createHash } from "node:crypto";
import type { WeeklyCommentary, WeeklyReportData } from "./types";
import { verifyCommentary } from "./verify";

/** The figures without their run timestamps, for comparing two runs. */
export function figuresKey(data: WeeklyReportData): string {
  return JSON.stringify({ ...data, generatedAt: null, sourceComputedAt: null });
}

/** What a "pass" stamp vouches for: these exact figures and this exact commentary text. */
export function contentHash(data: WeeklyReportData, commentary: WeeklyCommentary): string {
  return createHash("sha256").update(figuresKey(data)).update("\n").update(JSON.stringify({ ...commentary, check: null })).digest("hex");
}

/** Null when the commentary's pass stamp still matches the figures and text and the number check is clean; else why not. */
export function checkedProblem(data: WeeklyReportData, commentary: WeeklyCommentary | null): string | null {
  if (!commentary) return "no commentary";
  if (commentary.check?.verdict !== "pass") return "the commentary has not passed the number check";
  if (commentary.check.hash !== contentHash(data, commentary)) return "the figures or commentary changed after the check was stamped";
  const { summary } = verifyCommentary(data, commentary);
  if (summary.unmatched > 0 || summary.badRefs > 0) return `${summary.unmatched} unmatched numbers, ${summary.badRefs} bad refs`;
  return null;
}
