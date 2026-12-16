import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  compareTeamFilm,
  formatGameDateLabel,
  teamFilmLabel,
} from "./team-film-label";

describe("team film labels", () => {
  it("formats an ISO game date", () => {
    assert.equal(formatGameDateLabel("2026-12-15"), "Dec 15, 2026");
    assert.equal(formatGameDateLabel(""), null);
  });

  it("labels a game with the team name and date", () => {
    assert.equal(
      teamFilmLabel("U14 Wolves", { date: "2026-03-02", title: "vs Hawks" }),
      "U14 Wolves · Mar 2, 2026",
    );
  });

  it("falls back to the stored title when there is no date", () => {
    assert.equal(
      teamFilmLabel("U14 Wolves", { title: "Scrimmage" }),
      "U14 Wolves · Scrimmage",
    );
  });

  it("sorts dated games newest first", () => {
    const games = [
      { date: "2026-01-01", updatedAt: null },
      { date: "2026-06-01", updatedAt: null },
    ];
    games.sort(compareTeamFilm);
    assert.deepEqual(
      games.map((g) => g.date),
      ["2026-06-01", "2026-01-01"],
    );
  });
});
