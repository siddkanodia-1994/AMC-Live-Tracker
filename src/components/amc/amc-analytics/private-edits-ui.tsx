"use client";

import { useState } from "react";
import { toast } from "sonner";
import { revalidateAmcAnalyticsViews, signInAsOwner, signOutOwner, useOwnerSession } from "@/hooks/use-owner-session";
import { countPrivateEdits, isPrivateCell, withoutCell, type PrivateCell } from "@/lib/private-edits/overlay";
import { clearPrivateEdits, updatePrivateEdits, usePrivateEdits } from "@/lib/private-edits/store";

// What a visitor sees about their own edits: a bar at the top of AMC
// Analytics (whose values these are, how many private edits, Reset to
// owner values, owner sign-in) and a marker on each cell holding one.

/** A cell holding a visitor's private value: how SavedNumberInput marks it and resets it. */
export interface PrivateMark {
  onReset: () => void;
}

/** For a visitor, `(cell) => mark` when that cell holds their private value; never for the owner. */
export function usePrivateMark(): (cell: PrivateCell) => PrivateMark | undefined {
  const edits = usePrivateEdits();
  const { owner } = useOwnerSession();
  return (cell) =>
    !owner && isPrivateCell(edits, cell) ? { onReset: () => updatePrivateEdits((e) => withoutCell(e, cell)) } : undefined;
}

/** Owner-only controls' tooltip for a visitor. */
export const OWNER_ONLY_TITLE = "Only the owner can change this for everyone. Sign in as owner at the top of AMC Analytics.";

export function PrivateEditsBar() {
  const { owner, checked } = useOwnerSession();
  const edits = usePrivateEdits();
  const count = countPrivateEdits(edits);
  const [signingIn, setSigningIn] = useState(false);
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);

  if (!checked) return null;

  async function submit() {
    setBusy(true);
    try {
      await signInAsOwner(secret);
      setSecret("");
      setSigningIn(false);
      await revalidateAmcAnalyticsViews();
      toast.success("Signed in as owner. Your edits now save for everyone.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await signOutOwner();
    await revalidateAmcAnalyticsViews();
    toast.success("Signed out. Edits now stay in this browser only.");
  }

  function reset() {
    if (!window.confirm(`Drop your ${count} private edit${count === 1 ? "" : "s"} and go back to the owner's values?`)) return;
    clearPrivateEdits();
    toast.success("Back to the owner's values");
  }

  if (owner) {
    return (
      <div className="aa-owner-bar is-owner" role="status">
        <span className="aa-owner-badge">OWNER</span>
        <span>Signed in as owner: your edits save for everyone and feed the weekly report.</span>
        <button type="button" className="aa-owner-link" onClick={signOut}>
          Sign out
        </button>
      </div>
    );
  }

  return (
    <div className={`aa-owner-bar${count ? " has-edits" : ""}`} role="status">
      {count ? (
        <>
          <span className="aa-owner-badge is-mine">YOURS</span>
          <span>
            You have <b>{count}</b> private edit{count === 1 ? "" : "s"}, saved only in this browser. Everyone else still sees the owner&apos;s values.
          </span>
          <button type="button" className="aa-btn" onClick={reset}>
            Reset to owner values
          </button>
        </>
      ) : (
        <span>Showing the owner&apos;s values. Anything you edit is saved only in this browser, for you.</span>
      )}
      {signingIn ? (
        <form
          className="aa-owner-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (secret) submit();
          }}
        >
          <input
            type="password"
            className="vm-in"
            placeholder="Owner secret"
            aria-label="Owner secret"
            autoComplete="current-password"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            autoFocus
          />
          <button type="submit" className="aa-btn" disabled={busy || !secret}>
            {busy ? "Checking…" : "Sign in"}
          </button>
          <button type="button" className="aa-owner-link" onClick={() => setSigningIn(false)}>
            Cancel
          </button>
        </form>
      ) : (
        <button type="button" className="aa-owner-link" onClick={() => setSigningIn(true)}>
          Owner sign-in
        </button>
      )}
    </div>
  );
}
