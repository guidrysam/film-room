import {
  driveAuthErrorResponse,
  requireGameVaultContributor,
} from "@/lib/drive/auth";
import { completeVaultUploadAdmin } from "@/lib/drive/complete-vault-upload";
import {
  completeInboxUploadAdmin,
  type FilmOrganizeKind,
} from "@/lib/drive/complete-inbox-upload";
import { isAngleSlot } from "@/lib/drive/angle-slots";
import { requireBearerUid } from "@/lib/ai/auth";
import { appBaseUrlFromRequest } from "@/lib/drive/app-url";
import { requireVerifiedTeamActor } from "@/lib/firebase-admin";
import {
  absoluteFilmRoomUrl,
  resolvePrivateTeamGameForCap,
} from "@/lib/mac/private-team-game";

export const runtime = "nodejs";

function parseOrganizeKind(raw: unknown): FilmOrganizeKind | undefined {
  if (raw === "game" || raw === "practice" || raw === "other") return raw;
  return undefined;
}

/**
 * After Mac/browser uploads bytes to Drive, attach the source.
 *
 * Body: { driveFileId, angleSlot, gameId?, teamId?, fileName?, title?,
 *         organizeKind?, createdByName?, recordedStartTime?, durationSec?,
 *         sidecar?, youtubeVideoId? }
 * - With gameId → attach under games/{gameId}/sources.
 * - With teamId (coach) and no gameId → create private team game, then attach.
 * - Without gameId/teamId → users/{uid}/filmSources inbox item.
 *
 * Response: { ok, sourceId, marksImported, scope, gameId?, teamId?, filmRoomUrl? }
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as {
      gameId?: unknown;
      teamId?: unknown;
      angleSlot?: unknown;
      driveFileId?: unknown;
      fileName?: unknown;
      title?: unknown;
      organizeKind?: unknown;
      createdByName?: unknown;
      recordedStartTime?: unknown;
      durationSec?: unknown;
      sidecar?: unknown;
      youtubeVideoId?: unknown;
    } | null;

    const gameIdIn =
      typeof body?.gameId === "string" ? body.gameId.trim() : "";
    const teamId =
      typeof body?.teamId === "string" ? body.teamId.trim() : "";
    const driveFileId =
      typeof body?.driveFileId === "string" ? body.driveFileId.trim() : "";
    const youtubeVideoId =
      typeof body?.youtubeVideoId === "string"
        ? body.youtubeVideoId.trim()
        : "";
    if (!driveFileId) {
      return Response.json(
        { error: "driveFileId is required." },
        { status: 400 },
      );
    }
    if (!isAngleSlot(body?.angleSlot)) {
      return Response.json({ error: "Invalid angleSlot." }, { status: 400 });
    }

    const shared = {
      angleSlot: body.angleSlot as string,
      driveFileId,
      ...(typeof body?.fileName === "string"
        ? { fileName: body.fileName }
        : {}),
      ...(typeof body?.title === "string" ? { title: body.title } : {}),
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
      ...(youtubeVideoId ? { youtubeVideoId } : {}),
    };

    const titleLabel =
      (typeof body?.title === "string" && body.title.trim()
        ? body.title.trim()
        : "") ||
      (typeof body?.fileName === "string" && body.fileName.trim()
        ? body.fileName.trim()
        : "") ||
      undefined;

    let uid: string;
    let canCoachTeam = false;
    let gameId = gameIdIn;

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

    if (!gameId && teamId) {
      const resolved = await resolvePrivateTeamGameForCap({
        uid,
        teamId,
        title: titleLabel,
        canCoachTeam,
      });
      if (!resolved) {
        return Response.json(
          { error: "TEAM_COACH_REQUIRED" },
          { status: 403 },
        );
      }
      gameId = resolved.gameId;
    }

    if (gameId) {
      const result = await completeVaultUploadAdmin({
        gameId,
        uid,
        ...shared,
      });
      const appBase = appBaseUrlFromRequest(request);
      const filmRoomPath = `/game/${gameId}/room`;
      return Response.json({
        ok: true,
        scope: "game",
        ...result,
        gameId,
        ...(teamId ? { teamId } : {}),
        filmRoomUrl: absoluteFilmRoomUrl(appBase, filmRoomPath),
      });
    }

    const result = await completeInboxUploadAdmin({
      uid,
      ...shared,
      ...(parseOrganizeKind(body?.organizeKind)
        ? { organizeKind: parseOrganizeKind(body?.organizeKind) }
        : {}),
    });
    return Response.json({ ok: true, scope: "inbox", ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (
      msg === "INVALID_ANGLE_SLOT" ||
      msg === "MISSING_DRIVE_FILE_ID" ||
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
