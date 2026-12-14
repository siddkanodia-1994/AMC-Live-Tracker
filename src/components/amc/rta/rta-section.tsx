"use client";

// AMC Analytics → RTA: the RTA Live AUM Tracker (saketmehrotratusk/rta-live-aum-tracker @ 8b9ac95; first ported at 08f8f47)
// as the third sidebar group. Loaded with next/dynamic, so nothing here (styles, code or the
// /api/rta/* reads) runs until RTA is opened. Data: the old site's own Supabase, read on our
// server; live prices: this app's DHAN feed. See src/lib/rta/load-all.ts and dhan-live.ts.
import "./rta.css";
import "./rta-overrides.css";
import { Component, type ErrorInfo, type ReactNode } from "react";
import useSWR from "swr";
import type { RtaPayload } from "@/lib/rta/load-all";
import RtaAnalytics from "./RtaAnalytics";

class RtaErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[rta]", error, info.componentStack);
  }
  render() {
    if (this.state.error) return <p className="aa-note">RTA could not load: {this.state.error.message}</p>;
    return this.props.children;
  }
}

type DataError = Error & { status?: number };

async function fetchRta(url: string): Promise<RtaPayload> {
  const res = await fetch(url);
  if (!res.ok) {
    const err: DataError = new Error(res.status === 503 ? "RTA data is not set up on this server yet." : `RTA data failed to load (${res.status}).`);
    err.status = res.status;
    throw err;
  }
  return (await res.json()) as RtaPayload;
}

/** The RTA group: its own sidebar (with AMC Analytics' group row) and sections. */
export function RtaSection({ groups, shellClass }: { groups: ReactNode; shellClass: string }) {
  const { data, error, mutate } = useSWR<RtaPayload, DataError>("/api/rta/data", fetchRta, { revalidateOnFocus: false });

  if (!data) {
    // The same frame as the loaded page, so the group row stays where it was.
    return (
      <div className={`aa aa-rta ${shellClass}`}>
        <aside className="aa-side" id="aa-side">
          <div className="aa-brand">
            <span className="aa-brand-mark" aria-hidden="true">
              R
            </span>
            <div className="aa-brand-text">
              <span className="aa-brand-title">RTA ANALYTICS</span>
              <span className="aa-brand-sub">INDUSTRY AUM INTELLIGENCE</span>
            </div>
          </div>
          {groups}
        </aside>
        <div className="aa-main">
          <div className="aa-body">
            <p className="aa-note">{error ? error.message : "Loading RTA…"}</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <RtaErrorBoundary>
      <RtaAnalytics
        {...data}
        groups={groups}
        shellClass={shellClass}
        onReload={() => {
          void mutate();
        }}
      />
    </RtaErrorBoundary>
  );
}
