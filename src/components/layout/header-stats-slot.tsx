"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

// The header renders an empty slot; a page (today only the dashboard's
// AmcGrid) portals its headline stats into it. Keeping the numbers'
// computation in AmcGrid -- where every input they depend on already lives --
// means the header itself stays a plain server component with no data
// fetching of its own, and pages without stats simply leave the slot empty.
export const HEADER_STATS_SLOT_ID = "header-stats-slot";

export function HeaderStatsSlot() {
  return (
    <div
      id={HEADER_STATS_SLOT_ID}
      className="order-last flex min-w-0 basis-full border-t pt-2 empty:hidden"
    />
  );
}

const noopSubscribe = () => () => {};

export function HeaderStatsPortal({ children }: { children: ReactNode }) {
  // null on the server and during hydration, the real slot afterwards --
  // useSyncExternalStore makes that switch without a mounted-state effect.
  const slot = useSyncExternalStore(
    noopSubscribe,
    () => document.getElementById(HEADER_STATS_SLOT_ID),
    () => null
  );
  return slot ? createPortal(children, slot) : null;
}
