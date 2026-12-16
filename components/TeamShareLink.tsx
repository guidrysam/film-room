"use client";

import { useState } from "react";
import { ensureShareableTeamLink } from "@/lib/team-invites";
import { canManageTeam, type Team } from "@/lib/teams";

export type TeamShareLinkProps = {
  team: Team;
  currentUid: string;
};

const buttonClass =
  "rounded-lg border border-blue-500/40 bg-blue-950/40 px-3 py-1.5 text-xs font-medium text-blue-100 transition hover:bg-blue-900/55 disabled:cursor-not-allowed disabled:opacity-50";

/**
 * One team link for a group chat. Anyone signed in who opens it joins the team.
 */
export default function TeamShareLink({ team, currentUid }: TeamShareLinkProps) {
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!canManageTeam(team, currentUid)) return null;

  const copy = async () => {
    setBusy(true);
    setError(null);
    try {
      const code = await ensureShareableTeamLink(team, currentUid);
      const url = `${window.location.origin}/join/team/${code}`;
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        window.prompt("Copy this team link", url);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not copy the team link.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <button type="button" onClick={() => void copy()} disabled={busy} className={buttonClass}>
        {busy ? "Copying…" : copied ? "Copied" : "Copy team link"}
      </button>
      <p className="mt-1 text-[11px] leading-snug text-zinc-500">
        Paste it in your group chat. Anyone who opens it can join {team.name}.
      </p>
      {error ? <p className="mt-1 text-[11px] text-rose-300">{error}</p> : null}
    </div>
  );
}
