"use client";

import { useEffect, useRef, useState } from "react";
import { formatLongDate, fromRange, fromRangeDate, isIsoDate, type RangeOption } from "@/lib/aum/date-range";

/** Where the daily AUM history starts: what the date box offers first. */
export const FROM_DATE_SUGGESTION = "2023-01-02";

/**
 * The "From date" period button that sits after All in every period toggle
 * (AMC Analytics and Stock Correlation, 2026-12-01). Off, it reads
 * "From date…"; picked, it shows `label` ("From 2 Jan 2023 · 3.9Y").
 * Clicking it opens a date box inline, right after the button, so it is
 * never clipped by a table cell or a sticky bar; Apply (or Enter) sets
 * the period, Cancel (or Escape) leaves it as it was.
 */
export function RangeFromButton({
  value,
  onChange,
  label,
  max,
  min = "2000-01-01",
  defaultDate = FROM_DATE_SUGGESTION,
  buttonClassName,
  applyClassName,
  cancelClassName,
}: {
  value: RangeOption;
  onChange: (v: RangeOption) => void;
  /** The picked period's text, e.g. "From 2 Jan 2023 · 3.9Y". */
  label: string;
  /** Latest date allowed (the latest data day); no later start can be set. */
  max?: string;
  min?: string;
  defaultDate?: string;
  /** The look of the toggle it sits in; `active` = this period is picked. */
  buttonClassName?: (active: boolean) => string;
  applyClassName?: string;
  cancelClassName?: string;
}) {
  const current = fromRangeDate(value);
  const active = current !== null;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    setDraft(current ?? defaultDate);
    setError(null);
    setOpen(true);
  };
  const apply = () => {
    if (!isIsoDate(draft)) {
      setError("Enter a date");
      return;
    }
    if (draft < min || (max && draft > max)) {
      setError(max && draft > max ? `Pick a date up to ${formatLongDate(max)}` : `Pick a date from ${formatLongDate(min)}`);
      return;
    }
    setOpen(false);
    if (draft !== current) onChange(fromRange(draft));
  };

  return (
    <>
      <button
        type="button"
        aria-pressed={active}
        aria-expanded={open}
        title="Start the period on a date you pick; AMCs listed after it start at listing"
        onClick={toggle}
        className={buttonClassName?.(active)}
      >
        {active ? `${label} ▾` : "From date…"}
      </button>
      {open && (
        <span className="rf-pop inline-flex flex-wrap items-center gap-1.5 text-xs" role="group" aria-label="Period start date">
          <input
            ref={inputRef}
            type="date"
            aria-label="Start date"
            value={draft}
            min={min}
            max={max}
            onChange={(e) => {
              setDraft(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") apply();
              if (e.key === "Escape") setOpen(false);
            }}
            className="h-7 rounded-md border bg-background px-1.5 text-xs text-foreground"
          />
          <button type="button" onClick={apply} className={applyClassName ?? "rf-apply rounded-md bg-foreground px-2 py-1 text-xs text-background"}>
            Apply
          </button>
          <button type="button" onClick={() => setOpen(false)} className={cancelClassName ?? "rf-cancel rounded-md border px-2 py-1 text-xs text-muted-foreground"}>
            Cancel
          </button>
          {error && (
            <span role="alert" className="text-xs text-red-600">
              {error}
            </span>
          )}
        </span>
      )}
    </>
  );
}
