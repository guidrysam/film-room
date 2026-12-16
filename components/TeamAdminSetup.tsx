"use client";

import { useState, useEffect } from "react";
import TeamLogoUpload from "@/components/TeamLogoUpload";
import TeamDriveVaultConnect from "@/components/TeamDriveVaultConnect";
import ParentInviteTargets from "@/components/ParentInviteTargets";
import BackfillEventPersons from "@/components/BackfillEventPersons";
import RosterImportResultSummary from "@/components/RosterImportResultSummary";
import TeamDeleteZone from "@/components/TeamDeleteZone";
import TeamInvites from "@/components/TeamInvites";
import TeamShareLink from "@/components/TeamShareLink";
import TeamRosterImport from "@/components/TeamRosterImport";
import TeamAddToClub from "@/components/TeamAddToClub";
import {
  clearTeamCreateImportSummary,
  readTeamCreateImportSummary,
  type TeamCreateImportSummary,
} from "@/lib/roster-import";
import {
  canCoachTeam,
  canEditTeamBranding,
  canManageTeam,
  type Team,
  type TeamClubContext,
} from "@/lib/teams";

const panelClass =
  "rounded-xl border border-white/[0.07] bg-zinc-950/45 p-5 shadow-lg shadow-black/35 ring-1 ring-white/[0.04]";

export type TeamAdminSetupProps = {
  team: Team;
  currentUid: string;
  club?: TeamClubContext | null;
};

/**
 * Team administration for operators (admins). Coaches use Games and Review;
 * roster import and invites stay with the person who maintains Film Room.
 * Parents can update shared team branding (logo).
 */
export default function TeamAdminSetup({
  team,
  currentUid,
  club,
}: TeamAdminSetupProps) {
  const [createSummary] = useState<TeamCreateImportSummary | null>(() => {
    const summary = readTeamCreateImportSummary();
    if (summary) clearTeamCreateImportSummary();
    return summary;
  });
  const [teamState, setTeamState] = useState(team);

  useEffect(() => {
    setTeamState(team);
  }, [team]);

  const isOperator = canManageTeam(teamState, currentUid, club);
  const canBrand = canEditTeamBranding(teamState, currentUid, club);
  const isCoach = canCoachTeam(teamState, currentUid, club);

  if (!isCoach && !canBrand) {
    return (
      <div className={panelClass}>
        <p className="text-sm text-zinc-400">
          Team setup is available to coaches, admins, and parents (logo only).
        </p>
      </div>
    );
  }

  if (!isOperator && !isCoach) {
    return (
      <div className="space-y-5">
        <section className={panelClass}>
          <h2 className="mb-1 text-sm font-semibold text-white">Branding</h2>
          <p className="mb-3 text-xs leading-relaxed text-zinc-500">
            Team logo appears on highlight reel title screens. Parents can
            upload or replace it for the whole team.
          </p>
          <TeamLogoUpload
            team={teamState}
            onUpdated={(logoUrl) =>
              setTeamState((prev) => ({ ...prev, logoUrl }))
            }
          />
        </section>
        <div className={panelClass}>
          <p className="text-sm font-medium text-white">Need a song for the reel?</p>
          <p className="mt-2 text-sm leading-relaxed text-zinc-400">
            Open a game → <strong className="font-medium text-zinc-200">Highlights</strong>{" "}
            → Build Highlight Reel → Preview → Soundtrack.
          </p>
        </div>
      </div>
    );
  }

  if (!isOperator) {
    return (
      <div className={panelClass}>
        <p className="text-sm font-medium text-white">Film Room is ready</p>
        <p className="mt-2 text-sm leading-relaxed text-zinc-400">
          Your club admin maintains rosters and invites. Open{" "}
          <strong className="font-medium text-zinc-200">Games</strong> to attach
          film, then use Game Review to tag plays and add coach marks.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <section className={panelClass}>
        <h2 className="mb-1 text-sm font-semibold text-white">Team link</h2>
        <p className="mb-3 text-xs leading-relaxed text-zinc-500">
          Share this in the team group chat. People who open it join the team
          and can see its videos. Named invites and who is on the team stay on
          this page.
        </p>
        <TeamShareLink team={teamState} currentUid={currentUid} />
      </section>

      {createSummary ? (
        <RosterImportResultSummary
          result={createSummary}
          title={`${createSummary.teamName} created`}
          showTeamCreated
          description="Your roster and parent contacts are ready. Invite parents below to upload video and build highlights."
        />
      ) : null}

      <TeamAddToClub
        team={teamState}
        uid={currentUid}
        onAttached={async () => {
          const { getTeam } = await import("@/lib/teams");
          const next = await getTeam(teamState.id);
          if (next) setTeamState(next);
        }}
      />

      <TeamDriveVaultConnect
        team={teamState}
        currentUid={currentUid}
        onChanged={async () => {
          const { getTeam } = await import("@/lib/teams");
          const next = await getTeam(teamState.id);
          if (next) setTeamState(next);
        }}
      />

      <section className={panelClass}>
        <h2 className="mb-1 text-sm font-semibold text-white">Branding</h2>
        <p className="mb-3 text-xs leading-relaxed text-zinc-500">
          Team logo appears on highlight reel title screens.
        </p>
        <TeamLogoUpload team={teamState} />
      </section>

      <section
        className={`${panelClass} ring-2 ring-blue-500/20`}
        aria-labelledby="teamlinkt-import-heading"
      >
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-blue-300/90">
          Start here
        </p>
        <h2
          id="teamlinkt-import-heading"
          className="mb-2 text-base font-semibold text-white"
        >
          Import from TeamLinkt CSV
        </h2>
        <p className="mb-4 text-sm leading-relaxed text-zinc-400">
          Export your roster from TeamLinkt, then upload the CSV here to create
          players and parent invite targets. After import, use{" "}
          <strong className="font-medium text-zinc-200">Send invite</strong>{" "}
          below to email parents from Film Room.
        </p>
        <TeamRosterImport team={team} currentUid={currentUid} />
        <div className="mt-4">
          <BackfillEventPersons team={team} currentUid={currentUid} />
        </div>
      </section>

      <section className={panelClass}>
        <h2 className="mb-1 text-sm font-semibold text-white">
          Build Your Video Team
        </h2>
        <p className="mb-3 text-xs leading-relaxed text-zinc-500">
          Invite parents to upload video, view games, and help build player
          highlights.
        </p>
        <ParentInviteTargets team={team} currentUid={currentUid} />
      </section>

      <section className={panelClass}>
        <h2 className="mb-3 text-sm font-semibold text-white">Team invites</h2>
        <TeamInvites team={team} currentUid={currentUid} />
      </section>

      <section className={`${panelClass} border-dashed border-white/10`}>
        <h2 className="mb-1 text-sm font-semibold text-zinc-300">Team YouTube</h2>
        <p className="text-xs text-zinc-500">
          Shared team channel configuration — coming soon.
        </p>
      </section>

      <TeamDeleteZone team={team} currentUid={currentUid} />
    </div>
  );
}
