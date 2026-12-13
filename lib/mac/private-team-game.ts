import "server-only";

import { FieldValue } from "firebase-admin/firestore";
import { adminFirestore } from "@/lib/firebase-admin";
import { teamFilmRoomUrl } from "@/lib/team-routes";

export type CapPrivateTeamGameResult = {
  gameId: string;
  teamId: string;
  filmRoomPath: string;
};

/**
 * Resolve or create a private team game for Cap upload complete.
 * Creating requires coach/admin/owner on the team (Admin SDK).
 */
export async function resolvePrivateTeamGameForCap(opts: {
  uid: string;
  teamId?: string;
  gameId?: string;
  title?: string;
  canCoachTeam: boolean;
}): Promise<CapPrivateTeamGameResult | null> {
  const gameId =
    typeof opts.gameId === "string" ? opts.gameId.trim() : "";
  const teamId =
    typeof opts.teamId === "string" ? opts.teamId.trim() : "";

  if (gameId) {
    const gameSnap = await adminFirestore.collection("games").doc(gameId).get();
    if (!gameSnap.exists) throw new Error("GAME_NOT_FOUND");
    const data = gameSnap.data() ?? {};
    // Do not bump private → link/public. Leave existing visibility alone.
    const resolvedTeamId =
      typeof data.teamId === "string" && data.teamId.trim()
        ? data.teamId.trim()
        : teamId;
    return {
      gameId,
      teamId: resolvedTeamId,
      filmRoomPath: teamFilmRoomUrl(gameId),
    };
  }

  if (!teamId) return null;

  if (!opts.canCoachTeam) {
    throw new Error("TEAM_COACH_REQUIRED");
  }

  const teamSnap = await adminFirestore.collection("teams").doc(teamId).get();
  if (!teamSnap.exists) throw new Error("TEAM_NOT_FOUND");
  const team = teamSnap.data() ?? {};
  const clubId =
    typeof team.clubId === "string" && team.clubId.trim()
      ? team.clubId.trim()
      : "";
  const title =
    (typeof opts.title === "string" && opts.title.trim()
      ? opts.title.trim()
      : "") || "Game";

  const gameRef = adminFirestore.collection("games").doc();
  await gameRef.set({
    title,
    ownerId: opts.uid,
    contributors: { [opts.uid]: "owner" },
    memberUids: [opts.uid],
    sourceIds: [],
    eventIds: [],
    visibility: "private",
    teamId,
    ...(clubId ? { clubId } : {}),
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  return {
    gameId: gameRef.id,
    teamId,
    filmRoomPath: teamFilmRoomUrl(gameRef.id),
  };
}

export function absoluteFilmRoomUrl(
  appBaseUrl: string,
  filmRoomPath: string,
): string {
  const base = appBaseUrl.replace(/\/$/, "");
  return `${base}${filmRoomPath.startsWith("/") ? filmRoomPath : `/${filmRoomPath}`}`;
}
