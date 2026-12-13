"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import GameSourceDetail from "@/components/GameSourceDetail";
import RestoreFromDrive from "@/components/RestoreFromDrive";
import YouTubePlaybackIssuePanel from "@/components/YouTubePlaybackIssuePanel";
import { getYouTubeOAuthAccessToken } from "@/lib/auth-google";
import {
  addYouTubeSourceToGame,
  canContributeGameSources,
  fetchGameSources,
  isGameSourceIndexed,
  listGameSourcesByIds,
  updateGameSourceIndexVisibility,
  updateGameSourceSync,
  updateGameSourceYouTubeMetadata,
  type Game,
  type GameTeamRole,
  type GameVideoSource,
} from "@/lib/games";
import type { Team } from "@/lib/teams";
import {
  syncStatusBadgeClass,
  syncStatusLabel,
} from "@/lib/game-timeline";
import {
  canAutoApplyClockSync,
  youtubeClockSyncPatch,
} from "@/lib/youtube-clock-sync";
import { gameSourcesToAngles } from "@/lib/open-game-room";
import { teamFilmRoomRoute } from "@/lib/team-film-room";
import { filmRoomTvUrl, gameFilmUrl } from "@/lib/team-routes";
import { extractYouTubeVideoId } from "@/lib/youtube-id";
import { setYouTubeVideoEmbeddable } from "@/lib/youtube-embeddable";
import {
  diagnoseFromGameSource,
  diagnoseFromYouTubeMeta,
  diagnosePasteInput,
  playbackIssueBadgeClass,
  playbackIssueBadgeLabel,
} from "@/lib/youtube-playback-issue";
import {
  fetchYouTubeVideoMeta,
  fetchYouTubeVideoMetaWithRetry,
  metaToSourcePatch,
  type YouTubeVideoMeta,
} from "@/lib/youtube-video-meta-client";

export type GameSourcesProps = {
  game: Game;
  currentUid: string;
  /** Team when the game is team-scoped (restore titles / parent attach). */
  team?: Team | null;
  /** Team role when the game is team-scoped (enables parent source attach). */
  teamRole?: GameTeamRole | null;
  /** Show the paste-link attach form (default true). */
  showPasteForm?: boolean;
  /** Render attach form above the source list (default bottom). */
  pasteFormPlacement?: "top" | "bottom";
  /** Hide the empty-state line when the source list is empty. */
  suppressEmptyState?: boolean;
  /** Show the inner section header row (default true). */
  showHeader?: boolean;
  /** Override empty-state copy when the source list is empty. */
  emptyMessage?: string;
  /** Called after a source is added (parent may refresh counts). */
  onChanged?: () => void;
};

const LABEL_SUGGESTIONS = [
  "Main sideline",
  "Goal cam",
  "Parent cam",
  "End zone",
  "Opposite sideline",
] as const;

function kindLabel(kind: GameVideoSource["kind"]): string {
  switch (kind) {
    case "youtube":
      return "YouTube";
    case "youtube_live":
      return "YouTube Live";
    case "upload":
      return "Drive";
    case "external_url":
      return "External URL";
    default:
      return kind;
  }
}

function shortUid(uid?: string): string {
  if (!uid) return "—";
  return uid.length > 10 ? `${uid.slice(0, 6)}…${uid.slice(-2)}` : uid;
}

/** Prefer a human name for crediting a contributor; fall back to short uid. */
function contributorLabel(source: GameVideoSource): string {
  const name = source.createdByName?.trim();
  if (name) return name;
  return shortUid(source.createdBy);
}

function formatDuration(sec?: number): string | null {
  if (typeof sec !== "number" || !Number.isFinite(sec) || sec <= 0) return null;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function isYouTubeKind(kind: GameVideoSource["kind"]): boolean {
  return kind === "youtube" || kind === "youtube_live";
}

/**
 * Sources panel for a Game: lists attached YouTube sources, lets editors/owners
 * attach more, and opens the Game in the existing Film Room (single → clip,
 * multi → sync/multi-angle). Viewers see a read-only list but can still open.
 */
export default function GameSources({
  game,
  currentUid,
  team,
  teamRole,
  showPasteForm = true,
  pasteFormPlacement = "bottom",
  suppressEmptyState = false,
  showHeader = true,
  emptyMessage,
  onChanged,
}: GameSourcesProps) {
  const router = useRouter();
  const canEdit = canContributeGameSources(game, currentUid, teamRole);

  const [sources, setSources] = useState<GameVideoSource[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [urlOrId, setUrlOrId] = useState("");
  const [label, setLabel] = useState("");
  const [offset, setOffset] = useState("");
  const [adding, setAdding] = useState(false);
  const [opening, setOpening] = useState(false);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pasteMeta, setPasteMeta] = useState<YouTubeVideoMeta | null>(null);
  const [pasteChecking, setPasteChecking] = useState(false);
  const [repairingSourceId, setRepairingSourceId] = useState<string | null>(
    null,
  );
  const [repairErrorBySource, setRepairErrorBySource] = useState<
    Record<string, string>
  >({});
  const [repairFixedSourceIds, setRepairFixedSourceIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [showHidden, setShowHidden] = useState(false);
  const [hidingId, setHidingId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setSources(await fetchGameSources(game.id, game, currentUid));
    } catch (e) {
      console.error("[GameSources] fetch sources failed", {
        gameId: game.id,
        currentUid,
        err: e,
      });
    } finally {
      setLoading(false);
    }
  }, [game, currentUid]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const playableCount = useMemo(
    () => gameSourcesToAngles(sources).length,
    [sources],
  );

  const hiddenCount = useMemo(
    () => sources.filter((s) => !isGameSourceIndexed(s)).length,
    [sources],
  );

  const visibleSources = useMemo(
    () => (showHidden ? sources : sources.filter(isGameSourceIndexed)),
    [sources, showHidden],
  );

  const contributorCount = useMemo(() => {
    const ids = new Set<string>();
    for (const s of sources) {
      ids.add(s.createdByName?.trim() || s.createdBy || s.id);
    }
    return ids.size;
  }, [sources]);

  const handleToggleIndexVisibility = useCallback(
    async (source: GameVideoSource) => {
      if (!canEdit) return;
      const next = isGameSourceIndexed(source) ? "hidden" : "visible";
      setHidingId(source.id);
      try {
        await updateGameSourceIndexVisibility(game.id, source.id, next);
        await refresh();
        onChanged?.();
      } catch (e) {
        setError(
          e instanceof Error ? e.message : "Could not update Film Room visibility.",
        );
      } finally {
        setHidingId(null);
      }
    },
    [canEdit, game.id, refresh, onChanged],
  );

  const isTeamPool = Boolean(game.teamId);

  const pasteDiagnosis = useMemo(() => {
    if (!urlOrId.trim()) return null;
    return diagnosePasteInput(urlOrId, pasteMeta);
  }, [urlOrId, pasteMeta]);

  useEffect(() => {
    const videoId = extractYouTubeVideoId(urlOrId.trim());
    if (!videoId) {
      setPasteMeta(null);
      setPasteChecking(false);
      return;
    }
    setPasteChecking(true);
    const timer = window.setTimeout(() => {
      void fetchYouTubeVideoMeta(videoId)
        .then((meta) => setPasteMeta(meta))
        .catch(() => setPasteMeta(null))
        .finally(() => setPasteChecking(false));
    }, 400);
    return () => window.clearTimeout(timer);
  }, [urlOrId]);

  const unplayableSources = useMemo(
    () =>
      sources
        .map((s) => ({ source: s, diagnosis: diagnoseFromGameSource(s) }))
        .filter((row) => row.diagnosis != null),
    [sources],
  );

  /**
   * Best-effort: line up a linked YouTube source from its metadata (live
   * broadcast start / recording date) against the game's kickoff. No-op when the
   * game has no scheduled kickoff, the video has no usable recording time, or the
   * source was already manually aligned.
   */
  const autoAlignYouTube = useCallback(
    async (src: GameVideoSource): Promise<boolean> => {
      if (!src.videoId || !game.scheduledStartAt) return false;
      if (!canAutoApplyClockSync(src)) return false;
      try {
        const meta = await fetchYouTubeVideoMetaWithRetry(src.videoId);
        if (!meta) return false;
        const patch = youtubeClockSyncPatch(
          { scheduledStartAt: game.scheduledStartAt },
          meta,
        );
        if (!patch) return false;
        await updateGameSourceSync(game.id, src.id, patch);
        return true;
      } catch (e) {
        console.warn("[GameSources] auto-align failed", { id: src.id, err: e });
        return false;
      }
    },
    [game.id, game.scheduledStartAt],
  );

  const handleAdd = useCallback(async () => {
    if (!urlOrId.trim()) {
      setError("Paste a YouTube URL or video ID.");
      return;
    }
    setAdding(true);
    setError(null);
    try {
      const off = offset.trim() === "" ? 0 : Number(offset);
      const videoId = extractYouTubeVideoId(urlOrId.trim());
      const sourceId = await addYouTubeSourceToGame(game.id, currentUid, {
        urlOrId,
        label,
        offsetFromGameTime: Number.isFinite(off) ? off : 0,
      }, { game, teamRole });
      if (videoId) {
        const meta = await fetchYouTubeVideoMeta(videoId);
        if (meta) {
          const patch = metaToSourcePatch(meta);
          if (Object.keys(patch).length > 0) {
            await updateGameSourceYouTubeMetadata(game.id, sourceId, patch);
          }
        }
      }
      console.info("[GameSources] source attached", {
        gameId: game.id,
        sourceId,
        currentUid,
      });
      setUrlOrId("");
      setLabel("");
      setOffset("");
      const added = await listGameSourcesByIds(game.id, [sourceId]);
      if (added.length > 0) {
        setSources((prev) => {
          const seen = new Set(prev.map((s) => s.id));
          const merged = [...prev];
          for (const s of added) {
            if (!seen.has(s.id)) merged.push(s);
          }
          merged.sort(
            (a, b) =>
              (a.createdAt?.toMillis?.() ?? 0) - (b.createdAt?.toMillis?.() ?? 0),
          );
          return merged;
        });
      } else {
        await refresh();
      }
      onChanged?.();
      // Try to auto-line-up the new source from YouTube metadata (best-effort).
      if (added[0]) {
        void autoAlignYouTube(added[0]).then((aligned) => {
          if (aligned) {
            void refresh();
            onChanged?.();
          }
        });
      }
    } catch (e) {
      console.error("[GameSources] add source failed", {
        gameId: game.id,
        currentUid,
        err: e,
      });
      setError(e instanceof Error ? e.message : "Could not add source.");
    } finally {
      setAdding(false);
    }
  }, [
    urlOrId,
    label,
    offset,
    game,
    currentUid,
    teamRole,
    refresh,
    onChanged,
    autoAlignYouTube,
  ]);

  const handleOpenFilm = useCallback(() => {
    if (playableCount === 0) return;
    setOpening(true);
    setError(null);
    router.push(gameFilmUrl(game.id));
  }, [game.id, playableCount, router]);

  const handleWatchTogether = useCallback(() => {
    if (playableCount === 0) return;
    setOpening(true);
    setError(null);
    router.push(teamFilmRoomRoute(game.id));
  }, [game.id, playableCount, router]);

  const handleFilmRoomTv = useCallback(() => {
    if (playableCount === 0) return;
    setOpening(true);
    setError(null);
    router.push(filmRoomTvUrl(game.id));
  }, [game.id, playableCount, router]);

  const handleRefreshMetadata = useCallback(
    async (source: GameVideoSource) => {
      if (!source.videoId) return;
      setRefreshingId(source.id);
      setError(null);
      try {
        const meta = await fetchYouTubeVideoMeta(source.videoId);
        if (!meta) {
          setError("Could not fetch YouTube metadata. Try again in a moment.");
          return;
        }
        let changed = false;
        const patch = metaToSourcePatch(meta);
        if (Object.keys(patch).length > 0) {
          await updateGameSourceYouTubeMetadata(game.id, source.id, patch);
          changed = true;
        }
        // Auto-line-up from the broadcast/recording time when possible.
        if (game.scheduledStartAt && canAutoApplyClockSync(source)) {
          const syncPatch = youtubeClockSyncPatch(
            { scheduledStartAt: game.scheduledStartAt },
            meta,
          );
          if (syncPatch) {
            await updateGameSourceSync(game.id, source.id, syncPatch);
            changed = true;
          }
        }
        if (!changed) {
          setError("No new metadata available yet.");
          return;
        }
        await refresh();
        onChanged?.();
      } catch (e) {
        setError(
          e instanceof Error ? e.message : "Could not refresh metadata.",
        );
      } finally {
        setRefreshingId(null);
      }
    },
    [game.id, game.scheduledStartAt, refresh, onChanged],
  );

  const handleAutoFixSource = useCallback(
    async (source: GameVideoSource) => {
      if (!source.videoId) return;
      setRepairingSourceId(source.id);
      setRepairErrorBySource((prev) => {
        const next = { ...prev };
        delete next[source.id];
        return next;
      });
      try {
        const { accessToken } = await getYouTubeOAuthAccessToken();
        const updated = await setYouTubeVideoEmbeddable({
          accessToken,
          videoId: source.videoId,
          privacyStatus: source.youtubePrivacyStatus ?? "unlisted",
        });
        let confirmed = updated.embeddable;
        if (confirmed !== true) {
          const meta = await fetchYouTubeVideoMeta(source.videoId);
          if (typeof meta?.embeddable === "boolean") confirmed = meta.embeddable;
        }
        const nowEmbeddable = confirmed === true;
        await updateGameSourceYouTubeMetadata(game.id, source.id, {
          youtubeEmbeddable: nowEmbeddable,
        });
        if (nowEmbeddable) {
          setRepairFixedSourceIds((prev) => new Set(prev).add(source.id));
          await refresh();
          onChanged?.();
        } else {
          setRepairErrorBySource((prev) => ({
            ...prev,
            [source.id]:
              "Still blocked — your channel may be set to Made for Kids. Fix in YouTube Studio, then Re-check.",
          }));
        }
      } catch (e) {
        setRepairErrorBySource((prev) => ({
          ...prev,
          [source.id]:
            e instanceof Error
              ? e.message
              : "Couldn't update the embed setting.",
        }));
      } finally {
        setRepairingSourceId(null);
      }
    },
    [game.id, refresh, onChanged],
  );

  const handleRecheckSource = useCallback(
    async (source: GameVideoSource) => {
      if (!source.videoId) return;
      setRepairingSourceId(source.id);
      setRepairErrorBySource((prev) => {
        const next = { ...prev };
        delete next[source.id];
        return next;
      });
      try {
        const meta = await fetchYouTubeVideoMeta(source.videoId);
        if (meta) {
          await updateGameSourceYouTubeMetadata(
            game.id,
            source.id,
            metaToSourcePatch(meta),
          );
          if (meta.embeddable === true) {
            setRepairFixedSourceIds((prev) => new Set(prev).add(source.id));
          } else {
            setRepairFixedSourceIds((prev) => {
              const next = new Set(prev);
              next.delete(source.id);
              return next;
            });
          }
        }
        await refresh();
        onChanged?.();
      } finally {
        setRepairingSourceId(null);
      }
    },
    [game.id, refresh, onChanged],
  );

  const pasteForm =
    canEdit && showPasteForm ? (
      <div className="mt-2.5 rounded-md border border-white/[0.07] bg-white/[0.02] p-2">
        <p className="mb-1.5 text-[10px] font-medium text-zinc-400">
          Attach YouTube source
        </p>
        <input
          type="text"
          value={urlOrId}
          onChange={(e) => setUrlOrId(e.target.value)}
          placeholder="YouTube URL or video ID"
          className="mb-1.5 w-full rounded-md border border-white/10 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200 placeholder:text-zinc-600 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-blue-500/50"
        />
        <div className="mb-1.5 flex flex-wrap gap-1">
          {LABEL_SUGGESTIONS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setLabel(s)}
              className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[9px] text-zinc-300 transition hover:bg-white/[0.09]"
            >
              {s}
            </button>
          ))}
        </div>
        <div className="mb-1.5 flex gap-1.5">
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Label (e.g. Main sideline)"
            maxLength={60}
            className="min-w-0 flex-1 rounded-md border border-white/10 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200 placeholder:text-zinc-600 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-blue-500/50"
          />
          <input
            type="number"
            value={offset}
            onChange={(e) => setOffset(e.target.value)}
            placeholder="Offset s"
            title="Seconds added to game time to reach this source (default 0)"
            className="w-20 rounded-md border border-white/10 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200 placeholder:text-zinc-600 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-blue-500/50"
          />
        </div>
        {pasteChecking ? (
          <p className="mb-1.5 text-[10px] text-zinc-500">Checking YouTube…</p>
        ) : null}
        {pasteDiagnosis && pasteDiagnosis.code !== "ok" ? (
          <div className="mb-1.5">
            <YouTubePlaybackIssuePanel diagnosis={pasteDiagnosis} compact />
          </div>
        ) : pasteDiagnosis?.code === "ok" ? (
          <p className="mb-1.5 text-[10px] text-emerald-200/80">
            {pasteDiagnosis.headline}
          </p>
        ) : null}
        <button
          type="button"
          onClick={() => void handleAdd()}
          disabled={adding}
          className="rounded-md border border-emerald-500/40 bg-emerald-950/45 px-2.5 py-1 text-[11px] font-semibold text-emerald-100 transition hover:bg-emerald-900/55 disabled:opacity-40"
        >
          {adding ? "Adding…" : "Add source"}
        </button>
        <p className="mt-1.5 text-[10px] leading-snug text-zinc-500">
          Unlisted + embeddable works best. Upload via Game Cap if you need help
          setting permissions.
        </p>
      </div>
    ) : null;

  return (
    <div>
      {showHeader ? (
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
          Videos
        </p>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => void handleOpenFilm()}
            disabled={opening || playableCount === 0}
            className="rounded-md border border-blue-500/40 bg-blue-950/50 px-2.5 py-1 text-[11px] font-semibold text-blue-100 transition hover:bg-blue-900/55 disabled:opacity-40"
            title={
              playableCount === 0
                ? "Add a YouTube source first"
                : "Tag, edit, sync, and watch angles"
            }
          >
            {opening ? "Opening…" : "Open film"}
          </button>
          {playableCount > 0 ? (
            <button
              type="button"
              onClick={() => void handleWatchTogether()}
              disabled={opening}
              className="rounded-md border border-white/12 bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-zinc-200 transition hover:bg-white/[0.08] disabled:opacity-40"
              title="Share a synced viewer link"
            >
              Watch together
            </button>
          ) : null}
          {playableCount > 0 ? (
            <button
              type="button"
              onClick={() => void handleFilmRoomTv()}
              disabled={opening}
              className="rounded-md border border-white/12 bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-zinc-200 transition hover:bg-white/[0.08] disabled:opacity-40"
              title="Lean-back TV for invited team members"
            >
              Film Room TV
            </button>
          ) : null}
          {canEdit && hiddenCount > 0 ? (
            <button
              type="button"
              onClick={() => setShowHidden((v) => !v)}
              className="rounded-md border border-white/12 bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-zinc-400 transition hover:bg-white/[0.08]"
            >
              {showHidden ? "Hide hidden" : `Show hidden (${hiddenCount})`}
            </button>
          ) : null}
        </div>
      </div>
      ) : (
        <div className="mb-2 flex flex-wrap justify-end gap-1.5">
          <button
            type="button"
            onClick={() => void handleOpenFilm()}
            disabled={opening || playableCount === 0}
            className="rounded-md border border-blue-500/40 bg-blue-950/50 px-2.5 py-1 text-[11px] font-semibold text-blue-100 transition hover:bg-blue-900/55 disabled:opacity-40"
            title={
              playableCount === 0
                ? "Add a YouTube source first"
                : "Tag, edit, sync, and watch angles"
            }
          >
            {opening ? "Opening…" : "Open film"}
          </button>
          {playableCount > 0 ? (
            <button
              type="button"
              onClick={() => void handleWatchTogether()}
              disabled={opening}
              className="rounded-md border border-white/12 bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-zinc-200 transition hover:bg-white/[0.08] disabled:opacity-40"
              title="Share a synced viewer link"
            >
              Watch together
            </button>
          ) : null}
          {playableCount > 0 ? (
            <button
              type="button"
              onClick={() => void handleFilmRoomTv()}
              disabled={opening}
              className="rounded-md border border-white/12 bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-zinc-200 transition hover:bg-white/[0.08] disabled:opacity-40"
              title="Lean-back TV for invited team members"
            >
              Film Room TV
            </button>
          ) : null}
          {canEdit && hiddenCount > 0 ? (
            <button
              type="button"
              onClick={() => setShowHidden((v) => !v)}
              className="rounded-md border border-white/12 bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-zinc-400 transition hover:bg-white/[0.08]"
            >
              {showHidden ? "Hide hidden" : `Show hidden (${hiddenCount})`}
            </button>
          ) : null}
        </div>
      )}

      {isTeamPool && sources.length > 0 ? (
        <p className="mb-2 rounded-md border border-white/[0.06] bg-white/[0.02] px-2.5 py-1.5 text-[10px] leading-snug text-zinc-400">
          Shared team pool — {sources.length}{" "}
          {sources.length === 1 ? "clip" : "clips"}
          {contributorCount > 1 ? ` from ${contributorCount} contributors` : ""}
          {hiddenCount > 0 ? ` · ${hiddenCount} hidden from index` : ""}.
          Parents host on YouTube; Film Room controls who can open it.
        </p>
      ) : null}

      {pasteFormPlacement === "top" ? pasteForm : null}

      {sources.length > 0 && playableCount === 0 ? (
        <div className="mb-2">
          <YouTubePlaybackIssuePanel
            diagnosis={{
              code: "not_embeddable",
              severity: "warning",
              headline: "No playable angles yet",
              detail:
                unplayableSources.length > 0
                  ? "Sources are attached but YouTube is blocking playback in Film Room. Fix each angle below."
                  : "Attach a YouTube source with Unlisted visibility and embedding allowed.",
              steps: [
                "Set each video to Unlisted (not Private) in YouTube Studio.",
                "Enable embedding and turn off Made for Kids audience where appropriate.",
                "Use Game Cap upload if you want Film Room to set permissions for you.",
              ],
              canAutoFix: false,
            }}
          />
        </div>
      ) : null}

      {loading ? (
        <p className="text-[11px] text-zinc-500">Loading sources…</p>
      ) : sources.length === 0 ? (
        suppressEmptyState ? null : (
        <p className="text-[10px] leading-snug text-zinc-500">
          {emptyMessage ??
            (canEdit
              ? "No sources yet. Attach a YouTube video below."
              : "No sources yet. An editor can attach a YouTube video.")}
        </p>
        )
      ) : visibleSources.length === 0 ? (
        <p className="rounded-md border border-dashed border-amber-500/20 bg-amber-950/20 px-3 py-3 text-center text-[11px] text-amber-100/80">
          All clips are hidden from the Film Room index.
          {canEdit ? (
            <>
              {" "}
              <button
                type="button"
                className="underline"
                onClick={() => setShowHidden(true)}
              >
                Show hidden
              </button>{" "}
              to restore one. YouTube files stay on the parent channel.
            </>
          ) : null}
        </p>
      ) : (
        <ul className="space-y-1.5">
          {visibleSources.map((s) => {
            const duration = formatDuration(s.durationSec);
            const open = selectedId === s.id;
            const storedIssue = diagnoseFromGameSource(s);
            const issueLabel = storedIssue
              ? playbackIssueBadgeLabel(storedIssue.code)
              : null;
            const autoFixFailed = Boolean(repairErrorBySource[s.id]);
            const liveDiagnosis =
              storedIssue && s.videoId
                ? diagnoseFromYouTubeMeta(
                    {
                      videoId: s.videoId,
                      privacyStatus: s.youtubePrivacyStatus,
                      embeddable: s.youtubeEmbeddable,
                    },
                    { videoId: s.videoId, autoFixFailed },
                  )
                : storedIssue;
            return (
            <li
              key={s.id}
              className="rounded-md border border-white/[0.06] bg-black/25 px-2.5 py-2"
            >
              <button
                type="button"
                onClick={() => setSelectedId(open ? null : s.id)}
                className="w-full text-left"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="truncate text-[12px] font-medium text-zinc-200">
                    {s.label}
                  </span>
                  <div className="flex items-center gap-1">
                    <span
                      className={`rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${syncStatusBadgeClass(s.syncStatus)}`}
                    >
                      {syncStatusLabel(s.syncStatus)}
                    </span>
                    <span className="rounded-full border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[9px] font-semibold text-zinc-300">
                      {kindLabel(s.kind)}
                    </span>
                    {issueLabel && liveDiagnosis ? (
                      <span
                        className={`rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${playbackIssueBadgeClass(liveDiagnosis.code)}`}
                      >
                        {issueLabel}
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-zinc-500">
                  {s.videoId ? (
                    <span className="font-mono">{s.videoId}</span>
                  ) : null}
                  {s.driveFileId ? (
                    <a
                      href={`https://drive.google.com/file/d/${encodeURIComponent(s.driveFileId)}/view`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-blue-300 hover:underline"
                      onClick={(e) => e.stopPropagation()}
                    >
                      Open in Drive
                    </a>
                  ) : null}
                  {s.driveFileId ? (
                    <RestoreFromDrive
                      game={game}
                      source={s}
                      team={team}
                      canEdit={canEdit}
                      onComplete={onChanged}
                    />
                  ) : null}
                  {canEdit ? (
                    <button
                      type="button"
                      className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[9px] font-medium text-zinc-300 transition hover:bg-white/[0.08] disabled:opacity-40"
                      disabled={hidingId === s.id}
                      title={
                        isGameSourceIndexed(s)
                          ? "Hide from Film Room index, Watch together, and TV. YouTube stays."
                          : "Show again in Film Room index"
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleToggleIndexVisibility(s);
                      }}
                    >
                      {hidingId === s.id
                        ? "…"
                        : isGameSourceIndexed(s)
                          ? "Hide from Film Room"
                          : "Show in Film Room"}
                    </button>
                  ) : null}
                  {!isGameSourceIndexed(s) ? (
                    <span className="rounded-full border border-amber-500/30 bg-amber-950/40 px-1.5 py-0.5 text-[9px] font-semibold text-amber-100/90">
                      Hidden
                    </span>
                  ) : null}
                  {s.angleSlot ? (
                    <span className="uppercase tracking-wide text-zinc-400">
                      {s.angleSlot.replace("_", " ")}
                    </span>
                  ) : null}
                  {duration ? <span>{duration}</span> : null}
                  <span>offset {s.offsetFromGameTime ?? 0}s</span>
                  <span>by {contributorLabel(s)}</span>
                  {canEdit && isYouTubeKind(s.kind) && s.videoId ? (
                    <span
                      role="presentation"
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => void handleRefreshMetadata(s)}
                        disabled={refreshingId === s.id}
                        title="Refresh YouTube info and auto-line-up from the broadcast/recording time (needs a game kickoff time)"
                        className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[9px] font-medium text-zinc-300 transition hover:bg-white/[0.08] disabled:opacity-40"
                      >
                        {refreshingId === s.id
                          ? "Syncing…"
                          : "Sync from YouTube"}
                      </button>
                    </span>
                  ) : null}
                  <span className="text-zinc-400">
                    {open ? "▲ Hide" : "▼ Line up"}
                  </span>
                </div>
              </button>
              {liveDiagnosis && liveDiagnosis.code !== "ok" ? (
                <div className="mt-2">
                  <YouTubePlaybackIssuePanel
                    diagnosis={
                      repairFixedSourceIds.has(s.id)
                        ? {
                            ...liveDiagnosis,
                            code: "ok",
                            severity: "ok",
                            headline: "Fixed — plays inside Film Room",
                            steps: [],
                            canAutoFix: false,
                          }
                        : liveDiagnosis
                    }
                    compact
                    onAutoFix={
                      canEdit && liveDiagnosis.canAutoFix
                        ? () => void handleAutoFixSource(s)
                        : undefined
                    }
                    onRecheck={
                      canEdit ? () => void handleRecheckSource(s) : undefined
                    }
                    repairing={repairingSourceId === s.id}
                    repairError={repairErrorBySource[s.id] ?? null}
                    repairFixed={repairFixedSourceIds.has(s.id)}
                  />
                </div>
              ) : null}
              {open ? (
                <GameSourceDetail
                  game={game}
                  source={s}
                  canEdit={canEdit}
                  onSaved={() => {
                    void refresh();
                    onChanged?.();
                  }}
                  onClose={() => setSelectedId(null)}
                />
              ) : null}
            </li>
            );
          })}
        </ul>
      )}

      {pasteFormPlacement === "bottom" ? pasteForm : null}

      {error ? (
        <p className="mt-2 text-[10px] leading-snug text-rose-300">{error}</p>
      ) : null}
    </div>
  );
}
