"use client";

import type { ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

// One compact headline figure in the top header bar: a small label, the
// value with any badge beside it, and the card's former sub-line (the
// comparison basis, previous window, etc.) moved into a hover tooltip.
export function HeaderStat({
  label,
  tag,
  value,
  badge,
  detail,
}: {
  label: string;
  tag?: ReactNode;
  value: ReactNode;
  badge?: ReactNode;
  detail?: ReactNode;
}) {
  const body = (
    <div className="flex min-w-0 flex-col items-start leading-tight">
      <span className="flex items-center gap-1 whitespace-nowrap text-[11px] text-muted-foreground">
        {label}
        {tag}
      </span>
      <span className="flex items-center gap-1.5 whitespace-nowrap">
        {value}
        {badge}
      </span>
    </div>
  );
  if (!detail) return body;
  return (
    <Tooltip>
      <TooltipTrigger render={<div className="cursor-default" />}>{body}</TooltipTrigger>
      <TooltipContent side="bottom" align="start" className="max-w-sm">{detail}</TooltipContent>
    </Tooltip>
  );
}

export function FlowTag() {
  return (
    <span className="rounded-sm border px-1 text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">
      Incl. Est. Flow
    </span>
  );
}
