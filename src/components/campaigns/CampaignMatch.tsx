// =====================================================================
// Which campaign a Campaign Extension request names, as it is typed.
//
// The request changes a campaign only when it names one (db/017): its
// name, or the reference of its NFA or ticket. Shown under the form so a
// typo is caught before the request goes through its approvals, and
// checked again on submit.
// =====================================================================

import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { db } from "@/lib/db";
import { dmy, money } from "@/lib/campaigns";

export type CampaignMatch = {
  id: string; name: string; status: string; budget: number; ends_on: string | null; modality: string | null; pending: boolean;
};

/** null while it looks; false when the text names no campaign. */
export function useCampaignMatch(text: string): CampaignMatch | false | null {
  const [m, setM] = useState<CampaignMatch | false | null>(null);
  useEffect(() => {
    const t = text.trim();
    if (!t) { setM(false); return; }
    setM(null);
    let live = true;
    const h = window.setTimeout(() => {
      void db.rpc("match_campaign", { p_text: t }).then(({ data }) => {
        if (live) setM((data as CampaignMatch | null) ?? false);
      });
    }, 350);
    return () => { live = false; window.clearTimeout(h); };
  }, [text]);
  return m;
}

/** Why it cannot be sent, or null. */
export function campaignProblem(text: string, m: CampaignMatch | false | null): string | null {
  if (!text.trim()) return "Name the campaign: its name, or the reference of its NFA or ticket.";
  if (m === null) return "Still looking up the campaign; try again in a moment.";
  if (m === false) return `No campaign here is called "${text.trim()}". Use its name, or the reference of its NFA or ticket.`;
  if (!["ongoing", "upcoming"].includes(m.status)) return `${m.name} is ${m.status}; only a live or upcoming campaign can be extended or given more budget.`;
  if (m.pending) return `${m.name} already has an extension waiting for approval.`;
  return null;
}

export function CampaignMatchBanner({ text, match }: { text: string; match: CampaignMatch | false | null }) {
  if (!text.trim()) return null;
  const problem = match ? campaignProblem(text, match) : null;
  const tone = match === null ? { bg: "#F6F8FB", bd: "#EAEAEC", fg: "#6B6B76" }
    : match === false || problem ? { bg: "#FBF3EC", bd: "#EFDCCB", fg: "#74543F" }
    : { bg: "#EEF3EF", bd: "#D5E3D8", fg: "#375340" };
  return (
    <div data-testid="campaign-match" data-matched={match ? "true" : "false"} role="status"
      style={{ padding: "10px 14px", borderRadius: 12, background: tone.bg, border: `1px solid ${tone.bd}`, fontSize: 13, color: tone.fg, lineHeight: 1.5 }}>
      {match === null ? "Looking up the campaign…"
        : match === false ? <>No campaign here is called <strong>{text.trim()}</strong>. Use its name, or the reference of its NFA or ticket (AMS-…).</>
        : (
          <>
            For <Link to="/campaigns/$campaignId" params={{ campaignId: match.id }} style={{ color: "inherit", fontWeight: 500 }}>{match.name}</Link>
            {" · "}budget BDT {money(Number(match.budget) || 0)}
            {match.ends_on ? <> · ends {dmy(match.ends_on)}</> : null}
            {match.modality ? <> · {match.modality}</> : null}
            {problem && <div style={{ marginTop: 2, fontWeight: 500 }}>{problem}</div>}
          </>
        )}
    </div>
  );
}
