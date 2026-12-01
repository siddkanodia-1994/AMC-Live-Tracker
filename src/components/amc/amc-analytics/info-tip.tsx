"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";

// Only one ⓘ is open at a time: opening one closes the last.
let closeOpenTip: (() => void) | null = null;

/**
 * The small ⓘ button that holds a note (the Target Price table's method
 * notes and its settings' descriptions, 2026-12-01). A mouse hovering over
 * it shows the note; a click or tap keeps it open; Esc (focus back on the
 * button), a click outside, a scroll or a resize closes it. The note is
 * `position: fixed`, placed from the button, so the panel's
 * `overflow: hidden` can't clip it; near the bottom of the window it opens
 * above the button.
 */
export function InfoTip({ label, title, children }: { label: string; title?: string; children: ReactNode }) {
  const id = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const hoverTimer = useRef<number | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);

  const close = useCallback(() => {
    window.clearTimeout(hoverTimer.current);
    setOpen(false);
    setPinned(false);
  }, []);
  const show = (pin: boolean) => {
    if (closeOpenTip && closeOpenTip !== close) closeOpenTip();
    closeOpenTip = close;
    setOpen(true);
    if (pin) setPinned(true);
  };

  // Place the note once it has a size: below the button, or above it near the window's bottom.
  useLayoutEffect(() => {
    const b = buttonRef.current?.getBoundingClientRect();
    const p = popRef.current;
    if (!open || !b || !p) return;
    const left = Math.min(Math.max(8, b.left - 14), window.innerWidth - p.offsetWidth - 8);
    const below = b.bottom + 6;
    const top = below + p.offsetHeight > window.innerHeight - 8 ? Math.max(8, b.top - p.offsetHeight - 6) : below;
    p.style.left = `${Math.max(8, left)}px`;
    p.style.top = `${top}px`;
    p.style.visibility = "visible";
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (buttonRef.current?.contains(target) || popRef.current?.contains(target)) return;
      close();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      close();
      buttonRef.current?.focus();
    };
    const onScroll = (e: Event) => {
      if (popRef.current?.contains(e.target as Node)) return;
      close();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
      if (closeOpenTip === close) closeOpenTip = null;
    };
  }, [open, close]);

  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="aa-ib"
        aria-label={`About ${label}`}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => (open && pinned ? close() : show(true))}
        onPointerEnter={(e) => {
          if (e.pointerType !== "mouse" || pinned) return;
          window.clearTimeout(hoverTimer.current);
          hoverTimer.current = window.setTimeout(() => show(false), 120);
        }}
        onPointerLeave={(e) => {
          if (e.pointerType !== "mouse") return;
          window.clearTimeout(hoverTimer.current);
          if (!pinned) close();
        }}
      >
        i
      </button>
      {open && (
        <div ref={popRef} id={id} role="dialog" aria-label={title ?? label} className="aa-info-pop">
          <p className="aa-info-pop-title">{title ?? label}</p>
          {children}
        </div>
      )}
    </>
  );
}

/** An ⓘ note laid out as label and text lines. */
export function InfoLines({ lines }: { lines: [string, string][] }) {
  return (
    <dl>
      {lines.map(([k, v]) => (
        <div key={k} className="aa-info-line">
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
