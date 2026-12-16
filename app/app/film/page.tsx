"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import UserDriveConnect from "@/components/UserDriveConnect";
import UserYouTubeUploadConnect from "@/components/UserYouTubeUploadConnect";
import PersonalCreditsCard from "@/components/PersonalCreditsCard";
import { signInWithGoogle } from "@/lib/auth-google";
import {
  filmSourceThumbnailUrl,
  filmSourceYouTubeVideoId,
  getUserDrivePublic,
  getUserYouTubeUploadPublic,
  listMyFilmSources,
  setFilmSourceReviewGame,
  updateFilmSourceOrganize,
  type FilmOrganizeKind,
  type FilmSource,
  type UserDrivePublic,
  type UserYouTubeUploadPublic,
} from "@/lib/film-sources";
import {
  FILM_HIGHLIGHT_MAX_SEC,
  filterFilmSources,
  filmSourceDateMs,
  isFilmKnownLongerThan,
  isFilmReviewed,
  isFilmUnderTenMinutes,
  type FilmLengthFilter,
  type FilmReviewFilter,
} from "@/lib/film-source-filters";
import {
  addGameSourceFromDriveUpload,
  addGameSourceFromYouTubeUpload,
  createGame,
} from "@/lib/games";
import {
  createSeasonHighlightFromClips,
  filmSourceToSeasonClip,
  type SeasonSegmentFilter,
} from "@/lib/season-highlight-from-film";
import { isAngleSlot } from "@/lib/drive/angle-slots";
import { formatGameCapMogoDisplayName } from "@/lib/youtube/mogo-match";
import ShareFilmWithCoach from "@/components/ShareFilmWithCoach";
import InviteCoachToFilm from "@/components/InviteCoachToFilm";
import SharedFilmWithMe from "@/components/SharedFilmWithMe";
import { teamFilmRoomUrl } from "@/lib/team-routes";

const panelClass =
  "rounded-xl border border-white/[0.07] bg-zinc-950/45 p-5 shadow-lg shadow-black/35 ring-1 ring-white/[0.04]";

const ghostBtn =
  "rounded-lg border border-white/12 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-white/20 hover:bg-white/[0.08] disabled:opacity-50";

const primaryBtn =
  "rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-500 disabled:opacity-50";

const linkBack = "text-sm text-zinc-400 transition hover:text-zinc-100";

const inputClass =
  "w-full rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white placeholder:text-zinc-600";

type SyncMode = "all" | "under10";

function formatDurationShort(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    return `${h}h ${m % 60}m`;
  }
  return `${m}:${r.toString().padStart(2, "0")}`;
}

export default function MyFilmPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [drive, setDrive] = useState<UserDrivePublic | null>(null);
  const [youtube, setYoutube] = useState<UserYouTubeUploadPublic | null>(null);
  const [sources, setSources] = useState<FilmSource[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [listLoading, setListLoading] = useState(false);
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [lengthFilter, setLengthFilter] =
    useState<FilmLengthFilter>("all");
  const [reviewFilter, setReviewFilter] =
    useState<FilmReviewFilter>("unreviewed");
  const [searchQuery, setSearchQuery] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [syncMenuOpen, setSyncMenuOpen] = useState(false);
  /** Ordered selection for season highlight (YouTube clips only). */
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [buildingSeason, setBuildingSeason] = useState(false);
  const [seasonSegmentFilter, setSeasonSegmentFilter] =
    useState<SeasonSegmentFilter>("slomo");
  const [preview, setPreview] = useState<{
    videoId: string;
    title: string;
  } | null>(null);

  const loadList = useCallback(async () => {
    if (!user) return;
    const [d, yt, rows] = await Promise.all([
      getUserDrivePublic(user.uid),
      getUserYouTubeUploadPublic(user.uid),
      listMyFilmSources(user.uid),
    ]);
    setDrive(d);
    setYoutube(yt);
    setSources(rows.filter((s) => s.status !== "dismissed"));
    return yt;
  }, [user]);

  const syncChannel = useCallback(
    async (mode: SyncMode = "under10") => {
      if (!user) return;
      setSyncing(true);
      setSyncMenuOpen(false);
      setError(null);
      try {
        const token = await user.getIdToken();
        const res = await fetch("/api/youtube/sync-channel", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(
            mode === "under10"
              ? { maxDurationSec: FILM_HIGHLIGHT_MAX_SEC }
              : {},
          ),
        });
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          imported?: number;
          matched?: number;
          scanned?: number;
          skippedTooLong?: number;
          error?: string;
        } | null;
        if (!res.ok) {
          throw new Error(json?.error || "Could not sync YouTube channel.");
        }
        const imported = json?.imported ?? 0;
        const matched = json?.matched ?? 0;
        const skippedTooLong = json?.skippedTooLong ?? 0;
        if (mode === "under10") {
          // Show the shorts that sync just matched — clear date traps first.
          setSearchQuery("");
          setDateFrom("");
          setDateTo("");
          setReviewFilter("unreviewed");
          setLengthFilter("under10");
          setSyncNote(
            imported > 0
              ? `Pulled ${imported} highlight-length clip${imported === 1 ? "" : "s"} (under 10 min).`
              : matched > 0
                ? `Found ${matched} short clip${matched === 1 ? "" : "s"} — showing them below (dates cleared).`
                : `Scanned ${json?.scanned ?? 0} videos — no new under-10-min Game Cap matches${
                    skippedTooLong
                      ? ` (${skippedTooLong} longer game${skippedTooLong === 1 ? "" : "s"} skipped)`
                      : ""
                  }.`,
          );
        } else {
          setSyncNote(
            imported > 0
              ? `Pulled ${imported} new Game Cap upload${imported === 1 ? "" : "s"} (MOGO + Tripod).`
              : matched > 0
                ? `Found ${matched} Game Cap upload${matched === 1 ? "" : "s"} — already in your queue or cleared.`
                : `Scanned ${json?.scanned ?? 0} recent videos — no new MOGO/Tripod matches.`,
          );
        }
        await loadList();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Sync failed.");
      } finally {
        setSyncing(false);
      }
    },
    [user, loadList],
  );

  const refresh = useCallback(async () => {
    if (!user) return;
    setListLoading(true);
    setError(null);
    try {
      const yt = await loadList();
      if (yt?.connectedAt) {
        await syncChannel("under10");
      }
    } catch (e) {
      console.error("[my-film]", e);
      setError(e instanceof Error ? e.message : "Could not load My Film.");
    } finally {
      setListLoading(false);
    }
  }, [user, loadList, syncChannel]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!preview) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPreview(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [preview]);

  const filteredSources = useMemo(() => {
    const rows = filterFilmSources(sources, {
      query: searchQuery,
      dateFrom,
      dateTo,
      review: reviewFilter,
      length: lengthFilter,
    });
    return [...rows].sort((a, b) => {
      // Known-short first, then unknown length, then anything else.
      const rank = (s: typeof a) =>
        isFilmUnderTenMinutes(s) ? 0 : isFilmKnownLongerThan(s) ? 2 : 1;
      const ar = rank(a);
      const br = rank(b);
      if (ar !== br) return ar - br;
      return (filmSourceDateMs(b) ?? 0) - (filmSourceDateMs(a) ?? 0);
    });
  }, [sources, searchQuery, dateFrom, dateTo, reviewFilter, lengthFilter]);

  const shortCount = useMemo(
    () => sources.filter((s) => isFilmUnderTenMinutes(s)).length,
    [sources],
  );
  const unreviewedCount = useMemo(
    () => sources.filter((s) => !isFilmReviewed(s)).length,
    [sources],
  );
  const hiddenByLength = useMemo(() => {
    if (lengthFilter !== "under10") return 0;
    return filterFilmSources(sources, {
      query: searchQuery,
      dateFrom,
      dateTo,
      review: reviewFilter,
      length: "all",
    }).filter((s) => isFilmKnownLongerThan(s)).length;
  }, [sources, searchQuery, dateFrom, dateTo, reviewFilter, lengthFilter]);
  const hasActiveSearch =
    Boolean(searchQuery.trim()) ||
    Boolean(dateFrom) ||
    Boolean(dateTo) ||
    reviewFilter !== "all" ||
    lengthFilter !== "all";

  const selectableFiltered = useMemo(
    () => filteredSources.filter((s) => filmSourceToSeasonClip(s) != null),
    [filteredSources],
  );

  const selectedCount = selectedIds.length;
  const allVisibleSelected =
    selectableFiltered.length > 0 &&
    selectableFiltered.every((s) => selectedIds.includes(s.id));

  const clearSearch = () => {
    setSearchQuery("");
    setDateFrom("");
    setDateTo("");
    setReviewFilter("all");
    setLengthFilter("all");
  };

  const toggleSelect = (sourceId: string) => {
    setSelectedIds((prev) =>
      prev.includes(sourceId)
        ? prev.filter((id) => id !== sourceId)
        : [...prev, sourceId],
    );
  };

  const selectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = [...prev];
      for (const s of selectableFiltered) {
        if (!next.includes(s.id)) next.push(s.id);
      }
      return next;
    });
  };

  const clearSelection = () => setSelectedIds([]);

  const makeSeasonHighlight = async () => {
    if (!user || selectedIds.length === 0) return;
    setBuildingSeason(true);
    setBusyId("__season__");
    setError(null);
    try {
      const byId = new Map(sources.map((s) => [s.id, s]));
      const clips = [];
      for (const id of selectedIds) {
        const source = byId.get(id);
        if (!source) continue;
        const clip = filmSourceToSeasonClip(source);
        if (clip) clips.push(clip);
      }
      if (clips.length === 0) {
        throw new Error("Selected items need a YouTube video to include.");
      }
      const result = await createSeasonHighlightFromClips(user.uid, clips, {
        createdByName: user.displayName || undefined,
        segmentFilter: seasonSegmentFilter,
      });
      setSelectedIds([]);
      const filterNote =
        seasonSegmentFilter === "slomo"
          ? "slow-mo only"
          : seasonSegmentFilter === "live"
            ? "live only"
            : "live + slow-mo";
      setSyncNote(
        `Season session ready — ${result.clipCount} clip${
          result.clipCount === 1 ? "" : "s"
        }, ${result.playCount} plays (${result.markCount} ${filterNote} segments). Remove any you don’t want in the reel.`,
      );
      // Reel studio first so you can drop weak plays; Film Room stays linked.
      router.push(
        `/game/${result.gameId}/reel?draft=${encodeURIComponent(result.draftId)}&room=${encodeURIComponent(result.roomId)}`,
      );
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not build season highlight.",
      );
      setBuildingSeason(false);
      setBusyId(null);
    }
  };

  const setKind = async (source: FilmSource, organizeKind: FilmOrganizeKind) => {
    if (!user) return;
    setBusyId(source.id);
    try {
      await updateFilmSourceOrganize(user.uid, source.id, { organizeKind });
      await loadList();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update.");
    } finally {
      setBusyId(null);
    }
  };

  const clearItem = async (source: FilmSource) => {
    if (!user) return;
    setBusyId(source.id);
    setError(null);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/youtube/dismiss", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ sourceId: source.id }),
      });
      const json = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;
      if (!res.ok) throw new Error(json?.error || "Could not clear.");
      await loadList();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not clear.");
    } finally {
      setBusyId(null);
    }
  };

  const ensurePlayableGame = async (source: FilmSource): Promise<string> => {
    if (!user) throw new Error("Sign in to open this video.");
    const existing = source.gameId || source.reviewGameId;
    if (existing) return existing;
    const ytId = source.youtubeVideoId || source.videoId;
    const isYoutube = source.kind === "youtube" || Boolean(ytId);
    if (!isYoutube && !source.driveFileId) {
      throw new Error("This item has no playable source.");
    }
    const title =
      formatGameCapMogoDisplayName(source.label || "") ||
      source.label ||
      (source.organizeKind === "practice" ? "Practice" : "My Film");
    const gameId = await createGame(user.uid, { title });
    if (isYoutube && ytId) {
      await addGameSourceFromYouTubeUpload(gameId, user.uid, {
        videoId: ytId,
        label: formatGameCapMogoDisplayName(source.label) || source.label,
        youtubePrivacyStatus: "unlisted",
        ...(source.recordedStartTime
          ? { recordedStartTime: source.recordedStartTime }
          : {}),
        ...(typeof source.durationSec === "number"
          ? { durationSec: source.durationSec }
          : {}),
      });
    } else {
      const slot = isAngleSlot(source.angleSlot) ? source.angleSlot : "main";
      await addGameSourceFromDriveUpload(gameId, user.uid, {
        driveFileId: source.driveFileId!,
        label: formatGameCapMogoDisplayName(source.label) || source.label,
        angleSlot: slot,
        ...(source.recordedStartTime
          ? { recordedStartTime: source.recordedStartTime }
          : {}),
        ...(typeof source.durationSec === "number"
          ? { durationSec: source.durationSec }
          : {}),
      });
    }
    await setFilmSourceReviewGame(user.uid, source.id, gameId);
    try {
      const { copyInboxMarksToGame } = await import(
        "@/lib/copy-inbox-marks-to-game"
      );
      await copyInboxMarksToGame({
        uid: user.uid,
        filmSourceId: source.id,
        gameId,
      });
    } catch {
      // Room still opens; marks may be imported later via sidecar tools.
    }
    return gameId;
  };

  const filmDestination = (
    gameId: string,
    destination: "review" | "room" | "reel",
  ): string => {
    if (destination === "room") return teamFilmRoomUrl(gameId);
    if (destination === "reel") return `/game/${gameId}/reel`;
    return `/game/${gameId}/review`;
  };

  const openFromFilm = async (
    source: FilmSource,
    destination: "review" | "room" | "reel",
  ) => {
    if (!user) return;
    const existing = source.gameId || source.reviewGameId;
    if (existing) {
      router.push(filmDestination(existing, destination));
      return;
    }
    setBusyId(source.id);
    setError(null);
    try {
      const gameId = await ensurePlayableGame(source);
      router.push(filmDestination(gameId, destination));
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not open this video.",
      );
      setBusyId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-zinc-300">
        <p className="text-sm">Loading…</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center px-4 text-zinc-50">
        <h1 className="mb-3 text-2xl font-semibold">My Film</h1>
        <p className="mb-6 max-w-sm text-center text-sm text-zinc-400">
          Sign in to see Game Cap MOGO uploads from your YouTube channel.
        </p>
        <button
          type="button"
          className={primaryBtn}
          onClick={() => void signInWithGoogle().catch(() => {})}
        >
          Sign in with Google
        </button>
      </div>
    );
  }

  const renderSource = (source: FilmSource) => {
    const reviewed = isFilmReviewed(source);
    const whenMs = filmSourceDateMs(source);
    const seasonClip = filmSourceToSeasonClip(source);
    const selected = selectedIds.includes(source.id);
    const selectIndex = selected ? selectedIds.indexOf(source.id) + 1 : 0;
    const title =
      formatGameCapMogoDisplayName(source.label) || source.label;
    const ytId = filmSourceYouTubeVideoId(source);
    const thumbUrl = filmSourceThumbnailUrl(source);
    return (
    <li
      key={source.id}
      className={`rounded-lg border px-3 py-3 ${
        selected
          ? "border-blue-500/40 bg-blue-950/20"
          : "border-white/[0.06] bg-black/20"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          {seasonClip ? (
            <label className="mt-0.5 flex shrink-0 cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-white/30 bg-black/40 text-blue-500 focus:ring-blue-500/40"
                checked={selected}
                disabled={buildingSeason}
                onChange={() => toggleSelect(source.id)}
                aria-label={`Select ${title}`}
              />
              {selectIndex > 0 ? (
                <span className="min-w-[1.1rem] text-[10px] font-semibold tabular-nums text-blue-300">
                  {selectIndex}
                </span>
              ) : null}
            </label>
          ) : (
            <span
              className="mt-0.5 inline-block h-4 w-4 shrink-0"
              title="Drive uploads can’t join a YouTube season reel yet"
              aria-hidden
            />
          )}
          {thumbUrl && ytId ? (
            <button
              type="button"
              className="group relative shrink-0 overflow-hidden rounded-md border border-white/10 bg-black/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
              onClick={() => setPreview({ videoId: ytId, title })}
              aria-label={`Preview ${title}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={thumbUrl}
                alt=""
                className="h-16 w-[7.1rem] object-cover sm:h-[4.5rem] sm:w-32"
                loading="lazy"
              />
              <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35 transition group-hover:bg-black/45">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/90 shadow">
                  <span
                    className="ml-0.5 inline-block h-0 w-0 border-y-[5px] border-y-transparent border-l-[8px] border-l-zinc-950"
                    aria-hidden
                  />
                </span>
              </span>
              {typeof source.durationSec === "number" &&
              source.durationSec > 0 ? (
                <span className="pointer-events-none absolute bottom-1 right-1 rounded bg-black/75 px-1 py-0.5 text-[9px] font-medium tabular-nums text-white">
                  {formatDurationShort(source.durationSec)}
                </span>
              ) : null}
            </button>
          ) : null}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-white">
              {title}
            </p>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              {reviewed ? "reviewed" : "unreviewed"}
              {" · "}
              {source.organizeKind}
              {source.sharedFromUid ? " · shared with me" : ""}
              {source.captureDevice === "tripod"
                ? " · Tripod"
                : source.captureDevice === "mogo"
                  ? " · MOGO"
                  : ""}
              {source.filmKind === "highlight" || isFilmUnderTenMinutes(source)
                ? " · highlight"
                : ""}
              {typeof source.durationSec === "number" && source.durationSec > 0
                ? ` · ${formatDurationShort(source.durationSec)}`
                : " · length unknown"}
              {source.marksImported ? ` · ${source.marksImported} marks` : ""}
              {whenMs
                ? ` · ${new Date(whenMs).toLocaleString()}`
                : ""}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(["game", "practice", "other"] as const).map((k) => (
            <button
              key={k}
              type="button"
              className={`${ghostBtn} ${
                source.organizeKind === k
                  ? "border-blue-500/40 bg-blue-950/40 text-blue-100"
                  : ""
              }`}
              disabled={busyId === source.id || buildingSeason}
              onClick={() => void setKind(source, k)}
            >
              {k}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {ytId ? (
          <>
            <button
              type="button"
              className={ghostBtn}
              onClick={() => setPreview({ videoId: ytId, title })}
            >
              Preview
            </button>
            <a
              className={ghostBtn}
              href={`https://www.youtube.com/watch?v=${encodeURIComponent(ytId)}`}
              target="_blank"
              rel="noreferrer"
            >
              Open on YouTube
            </a>
          </>
        ) : source.url || source.driveFileId ? (
          <a
            className={ghostBtn}
            href={
              source.url ||
              `https://drive.google.com/file/d/${encodeURIComponent(source.driveFileId!)}/view`
            }
            target="_blank"
            rel="noreferrer"
          >
            Open in Drive
          </a>
        ) : null}
        <button
          type="button"
          className={primaryBtn}
          disabled={busyId === source.id}
          onClick={() => void openFromFilm(source, "room")}
        >
          {busyId === source.id ? "Opening…" : "Watch room"}
        </button>
        <button
          type="button"
          className={ghostBtn}
          disabled={busyId === source.id}
          onClick={() => void openFromFilm(source, "review")}
        >
          Mark
        </button>
        <button
          type="button"
          className={ghostBtn}
          disabled={busyId === source.id}
          onClick={() => void openFromFilm(source, "reel")}
        >
          Highlights
        </button>
        {user ? (
          <ShareFilmWithCoach
            uid={user.uid}
            source={source}
            busy={busyId === source.id}
            onBusy={(b) => setBusyId(b ? source.id : null)}
            onError={setError}
            onShared={async () => {
              setSyncNote("Shared onto the coach’s team.");
              await loadList();
            }}
          />
        ) : null}
        {!reviewed ? (
          <button
            type="button"
            className={ghostBtn}
            disabled={busyId === source.id}
            onClick={() => void clearItem(source)}
          >
            Clear
          </button>
        ) : null}
      </div>
      {source.clubId && source.gameId ? (
        <p className="mt-2 text-[11px] text-emerald-400/90">
          Shared onto a team game
        </p>
      ) : source.clubId && !source.gameId ? (
        <p className="mt-2 text-[11px] text-emerald-400/90">
          Shared with club coaches
        </p>
      ) : source.gameId ? (
        <p className="mt-2 text-[11px] text-emerald-400/90">
          Linked to a team game
        </p>
      ) : null}
      {!reviewed ? (
        <p className="mt-2 text-[11px] text-zinc-600">
          Work item — Review it or Clear (stays on YouTube, won’t reappear).
        </p>
      ) : null}
    </li>
    );
  };

  return (
    <div className="mx-auto min-h-screen max-w-2xl px-4 py-10 text-zinc-50">
      <div className="mb-6 flex items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-zinc-500">
            Film Room
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-white">
            My Film
          </h1>
          <p className="mt-1 text-sm text-zinc-400">Share your videos.</p>
        </div>
        <div className="flex flex-col items-end gap-2 text-sm">
          <Link href="/" className={linkBack}>
            Film Room
          </Link>
          <Link href="/app" className={linkBack}>
            Shared
          </Link>
        </div>
      </div>

      <div className="space-y-5">
        <UserYouTubeUploadConnect
          youtube={youtube}
          onChanged={() => void refresh()}
        />
        <PersonalCreditsCard />
        <UserDriveConnect drive={drive} onChanged={() => void refresh()} />

        <InviteCoachToFilm
          onMessage={setSyncNote}
          onError={setError}
        />
        <SharedFilmWithMe
          onMessage={setSyncNote}
          onError={setError}
          onSynced={() => void loadList()}
        />

        <section className={panelClass}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">
              Film library
              {filteredSources.length ? ` (${filteredSources.length})` : ""}
              {unreviewedCount ? ` · ${unreviewedCount} unreviewed` : ""}
              {shortCount ? ` · ${shortCount} under 10 min` : ""}
            </h2>
            <div className="flex flex-wrap gap-2">
              <div className="relative">
                <button
                  type="button"
                  className={primaryBtn}
                  disabled={syncing || !youtube}
                  onClick={() => setSyncMenuOpen((o) => !o)}
                >
                  {syncing ? "Syncing…" : "Sync YouTube ▾"}
                </button>
                {syncMenuOpen ? (
                  <div className="absolute right-0 z-20 mt-1 min-w-[14rem] rounded-lg border border-white/12 bg-zinc-950 p-1 shadow-xl">
                    <button
                      type="button"
                      className="block w-full rounded-md px-3 py-2 text-left text-xs text-zinc-100 hover:bg-white/[0.08]"
                      disabled={syncing}
                      onClick={() => void syncChannel("under10")}
                    >
                      Highlights only (under 10 min)
                    </button>
                    <button
                      type="button"
                      className="block w-full rounded-md px-3 py-2 text-left text-xs text-zinc-100 hover:bg-white/[0.08]"
                      disabled={syncing}
                      onClick={() => void syncChannel("all")}
                    >
                      All Game Cap (games + highlights)
                    </button>
                  </div>
                ) : null}
              </div>
              <button
                type="button"
                className={ghostBtn}
                disabled={listLoading}
                onClick={() => void refresh()}
              >
                {listLoading ? "Loading…" : "Refresh"}
              </button>
            </div>
          </div>

          <div className="mb-3 space-y-2 rounded-lg border border-white/[0.06] bg-black/25 p-3">
            <label className="block text-[11px] text-zinc-500">
              Search
              <input
                type="search"
                className={`${inputClass} mt-1`}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Title, Tripod, highlight…"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-[11px] text-zinc-500">
                From
                <input
                  type="date"
                  autoComplete="off"
                  className={`${inputClass} mt-1`}
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                />
              </label>
              <label className="block text-[11px] text-zinc-500">
                To
                <input
                  type="date"
                  autoComplete="off"
                  className={`${inputClass} mt-1`}
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                />
              </label>
            </div>
            {dateFrom || dateTo ? (
              <p className="text-[11px] text-amber-200/90">
                Date filter is on
                {dateFrom || dateTo
                  ? ` (${dateFrom || "…"} → ${dateTo || "…"})`
                  : ""}
                — season clips outside this range stay hidden.{" "}
                <button
                  type="button"
                  className="underline hover:text-amber-100"
                  onClick={() => {
                    setDateFrom("");
                    setDateTo("");
                  }}
                >
                  Clear dates
                </button>
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2 pt-1">
              {(
                [
                  ["unreviewed", "Unreviewed"],
                  ["reviewed", "Reviewed"],
                  ["all", "All status"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={`${ghostBtn} ${
                    reviewFilter === value
                      ? "border-blue-500/40 bg-blue-950/40 text-blue-100"
                      : ""
                  }`}
                  onClick={() => setReviewFilter(value)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={`${ghostBtn} ${
                  lengthFilter === "under10"
                    ? "border-blue-500/40 bg-blue-950/40 text-blue-100"
                    : ""
                }`}
                onClick={() => setLengthFilter("under10")}
              >
                Under 10 min
              </button>
              <button
                type="button"
                className={`${ghostBtn} ${
                  lengthFilter === "all"
                    ? "border-blue-500/40 bg-blue-950/40 text-blue-100"
                    : ""
                }`}
                onClick={() => setLengthFilter("all")}
              >
                Any length
              </button>
              {hasActiveSearch ? (
                <button
                  type="button"
                  className={ghostBtn}
                  onClick={clearSearch}
                >
                  Clear filters
                </button>
              ) : null}
            </div>
          </div>

          {error ? (
            <p className="mb-3 rounded-lg border border-rose-500/30 bg-rose-950/25 px-3 py-2 text-xs text-rose-200">
              {error}
            </p>
          ) : null}
          {syncNote ? (
            <p className="mb-3 rounded-lg border border-emerald-500/30 bg-emerald-950/25 px-3 py-2 text-xs text-emerald-200">
              {syncNote}
            </p>
          ) : null}

          {!youtube && sources.length === 0 ? (
            <p className="mb-3 text-sm text-zinc-500">
              Connect YouTube upload above to sync Game Cap uploads from your
              channel. Drive or Cap uploads already in My Film still show below
              once they exist.
            </p>
          ) : null}
          {filteredSources.length === 0 ? (
            <div className="space-y-2 text-sm text-zinc-500">
              <p>
                {sources.length === 0
                  ? youtube
                    ? "No film yet. Use Sync YouTube → Highlights only (under 10 min), or upload from Game Cap."
                    : "No film yet. Connect YouTube upload to sync, or upload from Game Cap."
                  : dateFrom || dateTo
                    ? `Nothing in ${dateFrom || "…"} → ${dateTo || "…"}. Your ${unreviewedCount} unreviewed clip${unreviewedCount === 1 ? "" : "s"} are on other days.`
                    : reviewFilter === "unreviewed" && unreviewedCount === 0
                      ? "Nothing unreviewed — try Reviewed or All status."
                      : hiddenByLength > 0
                        ? `${hiddenByLength} clip${hiddenByLength === 1 ? "" : "s"} look like full games (over 10 min). Switch to Any length to see them.`
                        : "No clips match these filters. Clear filters or widen the date range."}
              </p>
              {sources.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {dateFrom || dateTo ? (
                    <button
                      type="button"
                      className={primaryBtn}
                      onClick={() => {
                        setDateFrom("");
                        setDateTo("");
                        setLengthFilter("under10");
                        setReviewFilter("unreviewed");
                      }}
                    >
                      Clear dates & show shorts
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={ghostBtn}
                    onClick={clearSearch}
                  >
                    Show everything
                  </button>
                </div>
              ) : null}
            </div>
          ) : (
            <>
              {selectableFiltered.length > 0 ? (
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className={ghostBtn}
                    disabled={buildingSeason}
                    onClick={() =>
                      allVisibleSelected
                        ? clearSelection()
                        : selectAllVisible()
                    }
                  >
                    {allVisibleSelected
                      ? "Deselect visible"
                      : `Select visible (${selectableFiltered.length})`}
                  </button>
                  {selectedCount > 0 ? (
                    <button
                      type="button"
                      className={ghostBtn}
                      disabled={buildingSeason}
                      onClick={clearSelection}
                    >
                      Clear selection
                    </button>
                  ) : (
                    <p className="text-[11px] text-zinc-500">
                      Check clips to build a season highlight reel
                    </p>
                  )}
                </div>
              ) : null}
              <ul className="space-y-3 pb-20">
                {filteredSources.map((s) => renderSource(s))}
              </ul>
            </>
          )}
        </section>
      </div>

      {selectedCount > 0 ? (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-zinc-950/95 px-4 py-3 shadow-[0_-8px_30px_rgba(0,0,0,0.45)] backdrop-blur">
          <div className="mx-auto flex max-w-2xl flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-sm font-medium text-white">
                {selectedCount} clip{selectedCount === 1 ? "" : "s"} selected
              </p>
              <p className="text-[11px] text-zinc-500">
                Auto-breaks each clip into plays. Choose Live, Slow-mo, or
                both — then drop any you don’t want in the reel studio.
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {(
                  [
                    ["slomo", "Slow-mo only"],
                    ["live", "Live only"],
                    ["all", "Live + Slow-mo"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    disabled={buildingSeason}
                    className={`${ghostBtn} ${
                      seasonSegmentFilter === value
                        ? "border-blue-500/40 bg-blue-950/40 text-blue-100"
                        : ""
                    }`}
                    onClick={() => setSeasonSegmentFilter(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={ghostBtn}
                disabled={buildingSeason}
                onClick={clearSelection}
              >
                Cancel
              </button>
              <button
                type="button"
                className={primaryBtn}
                disabled={buildingSeason}
                onClick={() => void makeSeasonHighlight()}
              >
                {buildingSeason
                  ? "Building…"
                  : seasonSegmentFilter === "slomo"
                    ? "Make slow-mo reel"
                    : "Make season highlight"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {preview ? (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={`Preview ${preview.title}`}
          onClick={() => setPreview(null)}
        >
          <div
            className="w-full max-w-3xl overflow-hidden rounded-xl border border-white/10 bg-zinc-950 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
              <p className="min-w-0 truncate text-sm font-medium text-white">
                {preview.title}
              </p>
              <button
                type="button"
                className={ghostBtn}
                onClick={() => setPreview(null)}
              >
                Close
              </button>
            </div>
            <div className="aspect-video w-full bg-black">
              <iframe
                title={preview.title}
                src={`https://www.youtube.com/embed/${encodeURIComponent(preview.videoId)}?autoplay=1&rel=0`}
                className="h-full w-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
