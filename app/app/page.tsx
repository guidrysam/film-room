"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import TeamShareLink from "@/components/TeamShareLink";
import { formatGoogleSignInError, signInWithGoogle, signOutUser } from "@/lib/auth-google";
import { listTeamsVisibleViaClubs } from "@/lib/clubs";
import { compareTeamFilm, teamFilmLabel } from "@/lib/team-film-label";
import {
  canCoachTeam,
  canContributeTeam,
  canManageTeam,
  listTeamGames,
  type Team,
} from "@/lib/teams";
import { gameCapUrl, gameFilmUrl, teamFilmRoomUrl, teamSetupUrl } from "@/lib/team-routes";
import type { Game } from "@/lib/games";

const TEAM_KEY = "film-room.selectedTeamId";

const panelClass =
  "rounded-xl border border-white/[0.07] bg-zinc-950/45 p-5 shadow-lg shadow-black/35 ring-1 ring-white/[0.04] backdrop-blur-sm";

const ghostBtn =
  "rounded-lg border border-white/12 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-white/20 hover:bg-white/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

const selectClass =
  "w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2.5 text-sm text-zinc-50 focus:border-blue-500/40 focus:outline-none focus:ring-2 focus:ring-blue-500/30";

const linkBack =
  "text-sm text-zinc-400 transition hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:ring-offset-2 focus-visible:ring-offset-[#030306] rounded-sm";

export default function DashboardPage() {
  const { user, loading } = useAuth();
  const [signInError, setSignInError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [teams, setTeams] = useState<Team[]>([]);
  const [teamsLoading, setTeamsLoading] = useState(false);
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [games, setGames] = useState<Game[]>([]);
  const [gamesLoading, setGamesLoading] = useState(false);

  const refreshTeams = useCallback(async () => {
    if (!user) return;
    setTeamsLoading(true);
    try {
      const rows = await listTeamsVisibleViaClubs(user.uid);
      setTeams(rows);
      const saved =
        typeof window !== "undefined" ? window.localStorage.getItem(TEAM_KEY) : null;
      setSelectedTeamId((prev) => {
        if (prev && rows.some((team) => team.id === prev)) return prev;
        if (saved && rows.some((team) => team.id === saved)) return saved;
        return rows[0]?.id ?? null;
      });
    } catch (error) {
      console.error("[dashboard:teams:error]", error);
    } finally {
      setTeamsLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void refreshTeams();
  }, [refreshTeams]);

  useEffect(() => {
    if (!selectedTeamId || typeof window === "undefined") return;
    window.localStorage.setItem(TEAM_KEY, selectedTeamId);
  }, [selectedTeamId]);

  const selectedTeam = useMemo(
    () => teams.find((team) => team.id === selectedTeamId) ?? null,
    [teams, selectedTeamId],
  );

  const refreshGames = useCallback(async () => {
    if (!user || !selectedTeamId) {
      setGames([]);
      return;
    }
    setGamesLoading(true);
    try {
      const rows = await listTeamGames(user.uid, selectedTeamId);
      setGames([...rows].sort(compareTeamFilm));
    } catch (error) {
      console.error("[dashboard:games:error]", error);
      setGames([]);
    } finally {
      setGamesLoading(false);
    }
  }, [user, selectedTeamId]);

  useEffect(() => {
    void refreshGames();
  }, [refreshGames]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-zinc-300">
        <p className="text-sm">Loading…</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center px-4 py-16 text-zinc-50">
        <div className="w-full max-w-sm text-center">
          <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.2em] text-zinc-400">
            Film Room
          </p>
          <h1 className="mb-3 text-2xl font-semibold tracking-tight text-white">
            Sign in
          </h1>
          <p className="mb-8 text-sm leading-relaxed text-zinc-300">
            Sign in, pick your team, and the videos you can watch show up.
          </p>
          <button
            type="button"
            disabled={signingIn}
            onClick={() => {
              setSignInError(null);
              setSigningIn(true);
              void signInWithGoogle()
                .catch((err) => {
                  setSignInError(formatGoogleSignInError(err));
                })
                .finally(() => setSigningIn(false));
            }}
            className="mb-3 w-full rounded-xl border border-white/10 bg-white py-3 text-sm font-semibold text-zinc-950 shadow-lg shadow-black/30 transition hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:ring-offset-2 focus-visible:ring-offset-[#030306] disabled:opacity-60"
          >
            {signingIn ? "Signing in…" : "Sign in with Google"}
          </button>
          {signInError ? (
            <p className="mb-4 text-xs text-rose-300">{signInError}</p>
          ) : null}
          <p className="mb-6 text-sm text-zinc-400">
            Player?{" "}
            <Link
              href="/player/sign-in"
              className="font-medium text-cyan-300 hover:text-cyan-200"
            >
              Sign in with username
            </Link>
          </p>
          <Link href="/" className={linkBack}>
            ← Back to home
          </Link>
        </div>
      </div>
    );
  }

  const canShare = selectedTeam ? canManageTeam(selectedTeam, user.uid) : false;
  const canAdd = selectedTeam ? canContributeTeam(selectedTeam, user.uid) : false;
  const canSettings = selectedTeam
    ? canCoachTeam(selectedTeam, user.uid) || canManageTeam(selectedTeam, user.uid)
    : false;

  return (
    <div className="min-h-screen px-4 py-10 text-zinc-50">
      <div className="mx-auto w-full max-w-2xl">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-3 border-b border-white/[0.06] pb-6">
          <div>
            <p className="mb-1 text-[11px] font-medium uppercase tracking-[0.2em] text-zinc-400">
              Film Room
            </p>
            <h1 className="text-xl font-semibold tracking-tight text-white">
              Shared
            </h1>
            <p className="mt-1 text-sm text-zinc-400">
              Watch, mark, and create highlights.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <Link href="/" className={ghostBtn}>
              Film Room
            </Link>
            <Link href="/app/film" className={ghostBtn}>
              My Film
            </Link>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className={ghostBtn}
            >
              Sign out
            </button>
          </div>
        </div>

        <section className={`${panelClass} mb-6`}>
          <label
            htmlFor="team-select"
            className="mb-2 block text-xs font-semibold uppercase tracking-wide text-zinc-400"
          >
            Team
          </label>
          {teamsLoading ? (
            <p className="text-sm text-zinc-400">Loading teams…</p>
          ) : teams.length === 0 ? (
            <div className="rounded-lg border border-dashed border-white/10 bg-white/[0.02] px-4 py-5 text-sm text-zinc-400">
              <p>You are not on a team yet.</p>
              <p className="mt-2">
                Open a join link from your group chat, or{" "}
                <Link href="/team/new" className="text-blue-300 hover:underline">
                  create a team
                </Link>
                .
              </p>
            </div>
          ) : (
            <select
              id="team-select"
              value={selectedTeamId ?? ""}
              onChange={(event) => setSelectedTeamId(event.target.value)}
              className={selectClass}
            >
              {teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
          )}

          {selectedTeam ? (
            <div className="mt-4 flex flex-wrap items-start gap-3">
              {canShare ? (
                <TeamShareLink team={selectedTeam} currentUid={user.uid} />
              ) : null}
              {canAdd ? (
                <Link
                  href={gameCapUrl({ teamId: selectedTeam.id })}
                  className={ghostBtn}
                >
                  Add video
                </Link>
              ) : null}
              {canSettings ? (
                <Link href={teamSetupUrl(selectedTeam.id)} className={ghostBtn}>
                  Team settings
                </Link>
              ) : null}
            </div>
          ) : null}
        </section>

        {selectedTeam ? (
          <section className={panelClass}>
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-zinc-400">
                Videos
              </p>
              <button
                type="button"
                onClick={() => void refreshGames()}
                className="text-xs font-medium text-zinc-400 transition hover:text-blue-300"
              >
                Refresh
              </button>
            </div>
            {gamesLoading ? (
              <p className="text-sm text-zinc-400">Loading videos…</p>
            ) : games.length === 0 ? (
              <p className="rounded-lg border border-dashed border-white/10 bg-white/[0.02] px-4 py-6 text-center text-sm text-zinc-400">
                No videos for {selectedTeam.name} yet.
              </p>
            ) : (
              <ul className="space-y-2">
                {games.map((game) => {
                  const hasVideo = (game.sourceIds?.length ?? 0) > 0;
                  const opponent = game.opponent ?? game.awayTeam;
                  return (
                    <li
                      key={game.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-zinc-950/50 px-3 py-2.5"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-white">
                          {teamFilmLabel(selectedTeam.name, game)}
                        </span>
                        {opponent || !hasVideo ? (
                          <span className="block text-xs text-zinc-500">
                            {[opponent, hasVideo ? null : "No video yet"]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        ) : null}
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        <Link href={teamFilmRoomUrl(game.id)} className={ghostBtn}>
                          Watch room
                        </Link>
                        <Link href={gameFilmUrl(game.id)} className={ghostBtn}>
                          Mark
                        </Link>
                        <Link href={`/game/${game.id}/reel`} className={ghostBtn}>
                          Highlights
                        </Link>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ) : null}
      </div>
    </div>
  );
}
