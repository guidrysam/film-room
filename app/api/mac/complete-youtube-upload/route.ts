import { requireBearerUid } from "@/lib/ai/auth";
import {
  driveAuthErrorResponse,
  requireGameVaultContributor,
} from "@/lib/drive/auth";
import { isAngleSlot } from "@/lib/drive/angle-slots";
import type { FilmOrganizeKind } from "@/lib/drive/complete-inbox-upload";
import { appBaseUrlFromRequest } from "@/lib/drive/app-url";
import { requireVerifiedTeamActor } from "@/lib/firebase-admin";
import {
  absoluteFilmRoomUrl,
} from "@/lib/mac/private-team-game";
import { completeYouTubeUploadAdmin } from "@/lib/youtube/complete-youtube-upload";

export const runtime = "nodejs";

function parseOrganizeKind(raw: unknown): FilmOrganizeKind | undefined {
  if (raw === "game" || raw === "practice" || raw === "other") return raw;
  return undefined;
}

function parsePrivacy(
  raw: unknown,
): "private" | "unlisted" | "public" | undefined {
  if (raw === "private" || raw === "unlisted" || raw === "public") return raw;
  return undefined;
}

/**
 * After Game Cap uploads a VOD to YouTube, attach it to My Film (or a private
 * team game) and import Main-angle sidecar marks.
 *
 * POST /api/mac/complete-youtube-upload
 * Body: { youtubeVideoId, angleSlot, gameId?, teamId?, driveFileId?, fileName?,
 *         title?, organizeKind?, createdByName?, recordedStartTime?,
 *         durationSec?, sidecar?, privacyStatus? }
 *
 * Response may include gameId, teamId, filmRoomUrl for Cap Share/QR.
 * privacyStatus other than unlisted is coerced to unlisted.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as {
      youtubeVideoId?: unknown;
      angleSlot?: unknown;
      gameId?: unknown;
      teamId?: unknown;
      driveFileId?: unknown;
      fileName?: unknown;
      title?: unknown;
      organizeKind?: unknown;
      createdByName?: unknown;
      recordedStartTime?: unknown;
      durationSec?: unknown;
      sidecar?: unknown;
      privacyStatus?: unknown;
    } | null;

    const youtubeVideoId =
      typeof body?.youtubeVideoId === "string" ? body.youtubeVideoId.trim() : "";
    const gameId =
      typeof body?.gameId === "string" ? body.gameId.trim() : "";
    const teamId =
      typeof body?.teamId === "string" ? body.teamId.trim() : "";
    const driveFileId =
      typeof body?.driveFileId === "string" ? body.driveFileId.trim() : "";
    if (!youtubeVideoId) {
      return Response.json(
        { error: "youtubeVideoId is required." },
        { status: 400 },
      );
    }
    if (!isAngleSlot(body?.angleSlot)) {
      return Response.json({ error: "Invalid angleSlot." }, { status: 400 });
    }

    let uid: string;
    let canCoachTeam = false;
    if (gameId) {
      ({ uid } = await requireGameVaultContributor(request, gameId));
      if (teamId) {
        try {
          const actor = await requireVerifiedTeamActor(request, teamId);
          canCoachTeam = actor.canCoach;
        } catch {
          canCoachTeam = false;
        }
      }
    } else if (teamId) {
      const actor = await requireVerifiedTeamActor(request, teamId);
      uid = actor.uid;
      canCoachTeam = actor.canCoach;
    } else {
      uid = await requireBearerUid(request);
    }

    const result = await completeYouTubeUploadAdmin({
      uid,
      youtubeVideoId,
      angleSlot: body.angleSlot,
      canCoachTeam,
      ...(gameId ? { gameId } : {}),
      ...(teamId ? { teamId } : {}),
      ...(driveFileId ? { driveFileId } : {}),
      ...(typeof body?.fileName === "string" ? { fileName: body.fileName } : {}),
      ...(typeof body?.title === "string" ? { title: body.title } : {}),
      ...(parseOrganizeKind(body?.organizeKind)
        ? { organizeKind: parseOrganizeKind(body?.organizeKind) }
        : {}),
      ...(typeof body?.createdByName === "string"
        ? { createdByName: body.createdByName }
        : {}),
      ...(typeof body?.recordedStartTime === "string"
        ? { recordedStartTime: body.recordedStartTime }
        : {}),
      ...(typeof body?.durationSec === "number"
        ? { durationSec: body.durationSec }
        : {}),
      ...(body?.sidecar !== undefined ? { sidecar: body.sidecar } : {}),
      ...(parsePrivacy(body?.privacyStatus)
        ? { privacyStatus: parsePrivacy(body?.privacyStatus) }
        : {}),
    });

    const appBase = appBaseUrlFromRequest(request);
    const filmRoomUrl =
      result.filmRoomPath != null
        ? absoluteFilmRoomUrl(appBase, result.filmRoomPath)
        : undefined;

    return Response.json({
      ok: true,
      sourceId: result.sourceId,
      marksImported: result.marksImported,
      scope: result.scope,
      ...(result.gameId ? { gameId: result.gameId } : {}),
      ...(result.teamId ? { teamId: result.teamId } : {}),
      ...(filmRoomUrl ? { filmRoomUrl } : {}),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (
      msg === "INVALID_ANGLE_SLOT" ||
      msg === "INVALID_YOUTUBE_VIDEO_ID" ||
      msg === "TEAM_COACH_REQUIRED" ||
      msg === "TEAM_NOT_FOUND" ||
      msg === "GAME_NOT_FOUND" ||
      msg.startsWith("Sidecar")
    ) {
      const status =
        msg === "TEAM_COACH_REQUIRED" || msg === "TEAM_NOT_FOUND" ? 403 : 400;
      return Response.json({ error: msg }, { status });
    }
    return driveAuthErrorResponse(err);
  }
}
