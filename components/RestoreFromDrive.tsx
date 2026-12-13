"use client";

import { useCallback, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { getYouTubeOAuthAccessToken } from "@/lib/auth-google";
import { downloadDriveFileAsFile } from "@/lib/drive-download";
import {
  clearGameSourceDriveArchive,
  updateGameSourcePlaybackVideo,
  type Game,
  type GameVideoSource,
} from "@/lib/games";
import type { Team } from "@/lib/teams";
import {
  buildYouTubeUploadDescription,
  buildYouTubeUploadTitle,
  uploadVideoToYouTube,
} from "@/lib/youtube-upload";

const btn =
  "rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[9px] font-medium text-zinc-300 transition hover:bg-white/[0.08] disabled:opacity-40";

type Props = {
  game: Game;
  source: GameVideoSource;
  team?: Team | null;
  canEdit: boolean;
  onComplete?: () => void;
};

/**
 * Re-upload Drive archive as unlisted YouTube and set source.videoId for Film Room play.
 * Also offers prune (clear driveFileId metadata only — does not delete the Drive file).
 */
export default function RestoreFromDrive({
  game,
  source,
  team,
  canEdit,
  onComplete,
}: Props) {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const driveFileId = source.driveFileId?.trim() ?? "";

  const restore = useCallback(async () => {
    if (!user || !driveFileId) return;
    setBusy(true);
    setError(null);
    setStatus("Downloading from Drive…");
    try {
      const idToken = await user.getIdToken();
      const accessRes = await fetch("/api/drive/file-access", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${idToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ gameId: game.id, sourceId: source.id }),
      });
      const access = (await accessRes.json()) as {
        accessToken?: string;
        driveFileId?: string;
        fileName?: string;
        error?: string;
      };
      if (!accessRes.ok || !access.accessToken || !access.driveFileId) {
        throw new Error(access.error || "Could not access Drive file.");
      }

      const file = await downloadDriveFileAsFile({
        accessToken: access.accessToken,
        driveFileId: access.driveFileId,
        fileName: access.fileName || `${source.label || "angle"}.mp4`,
      });

      setStatus("Uploading unlisted YouTube…");
      const { accessToken: ytToken } = await getYouTubeOAuthAccessToken();
      const uploaded = await uploadVideoToYouTube({
        accessToken: ytToken,
        file,
        privacyStatus: "unlisted",
        metadata: {
          title: buildYouTubeUploadTitle(
            game.title,
            source.label || "Restored from Drive",
          ),
          description: buildYouTubeUploadDescription({
            teamName: team?.name,
            gameTitle: game.title,
            date: game.date,
          }),
        },
      });

      await updateGameSourcePlaybackVideo(game.id, source.id, {
        videoId: uploaded.videoId,
        youtubePrivacyStatus: "unlisted",
        youtubeEmbeddable: true,
      });
      setStatus("Restored — plays unlisted in Film Room.");
      onComplete?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Restore failed.");
    } finally {
      setBusy(false);
    }
  }, [user, driveFileId, game, source, team, onComplete]);

  const prune = useCallback(async () => {
    if (
      !confirm(
        "Remove the Drive archive link from this source? The YouTube video (if any) stays. You will not be able to restore from Drive afterward.",
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await clearGameSourceDriveArchive(game.id, source.id);
      setStatus("Drive archive link cleared.");
      onComplete?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Prune failed.");
    } finally {
      setBusy(false);
    }
  }, [game.id, source.id, onComplete]);

  if (!canEdit || !driveFileId) return null;

  return (
    <span
      role="presentation"
      className="inline-flex flex-wrap items-center gap-1"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        className={btn}
        disabled={busy}
        title="Re-upload Drive copy as unlisted YouTube for Film Room playback"
        onClick={() => void restore()}
      >
        {busy
          ? "Working…"
          : source.videoId
            ? "Re-restore from Drive"
            : "Publish from Drive"}
      </button>
      <button
        type="button"
        className={btn}
        disabled={busy}
        title="Drop Drive archive link (does not delete the file in Drive)"
        onClick={() => void prune()}
      >
        Prune Drive link
      </button>
      {status ? (
        <span className="text-[9px] text-emerald-400/90">{status}</span>
      ) : null}
      {error ? <span className="text-[9px] text-red-400">{error}</span> : null}
    </span>
  );
}
