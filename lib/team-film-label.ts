/** Display name for a team game: team name and game date. */

export function formatGameDateLabel(date?: string): string | null {
  const iso = date?.trim() ?? "";
  if (!iso) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return iso;
  const utc = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
  );
  if (Number.isNaN(utc.getTime())) return iso;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(utc);
}

export function teamFilmLabel(
  teamName: string,
  game: { date?: string; title?: string },
): string {
  const name = teamName.trim() || "Team";
  const date = formatGameDateLabel(game.date);
  if (date) return `${name} · ${date}`;
  const title = game.title?.trim();
  if (title) return `${name} · ${title}`;
  return name;
}

export function compareTeamFilm(
  a: { date?: string; updatedAt?: { toMillis?: () => number } | null },
  b: { date?: string; updatedAt?: { toMillis?: () => number } | null },
): number {
  const dateA = a.date?.trim() ?? "";
  const dateB = b.date?.trim() ?? "";
  if (dateA && dateB && dateA !== dateB) return dateB.localeCompare(dateA);
  if (dateA && !dateB) return -1;
  if (!dateA && dateB) return 1;
  return (b.updatedAt?.toMillis?.() ?? 0) - (a.updatedAt?.toMillis?.() ?? 0);
}
