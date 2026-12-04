import type { Locale } from "@/lib/i18n";

/** One place that knows the URL of every page. */
export const urls = {
  home: (l: Locale) => `/${l}`,
  competitions: (l: Locale) => `/${l}/competitions`,
  competition: (l: Locale, slug: string) => `/${l}/competitions/${slug}`,
  season: (l: Locale, slug: string, season: string) => `/${l}/competitions/${slug}/${season}`,
  competitionWinners: (l: Locale, slug: string) => `/${l}/competitions/${slug}/winners`,
  editions: (l: Locale, slug: string, a: string, b: string) => `/${l}/competitions/${slug}/compare/${a}-vs-${b}`,
  clubs: (l: Locale) => `/${l}/clubs`,
  club: (l: Locale, slug: string) => `/${l}/clubs/${slug}`,
  nationalTeams: (l: Locale) => `/${l}/national-teams`,
  nationalTeam: (l: Locale, slug: string) => `/${l}/national-teams/${slug}`,
  team: (l: Locale, team: { kind: string; slug: string }) => (team.kind === "club" ? `/${l}/clubs/${team.slug}` : `/${l}/national-teams/${team.slug}`),
  player: (l: Locale, slug: string) => `/${l}/players/${slug}`,
  manager: (l: Locale, slug: string) => `/${l}/managers/${slug}`,
  howWeGrade: (l: Locale) => `/${l}/how-we-grade`,
  coverage: (l: Locale) => `/${l}/coverage`,
  lists: (l: Locale, type = "players") => `/${l}/lists/${type}`,
  list: (l: Locale, type: string, slugs: string[]) => `/${l}/lists/${type}/${slugs.join(".")}`,
  search: (l: Locale, q?: string, type?: string) => `/${l}/search${q ? `?q=${encodeURIComponent(q)}${type ? `&type=${type}` : ""}` : ""}`,
  reportCorrection: (l: Locale, type = "other", slug = "site") => `/${l}/report-correction/${type}/${encodeURIComponent(slug)}`,
  rankings: (l: Locale, type = "clubs", category?: string, competition?: string | null) =>
    `/${l}/rankings/${type}${competition ? `/${category ?? "overall"}/${competition}` : category && category !== "overall" ? `/${category}` : ""}`,
  compare: (l: Locale, type?: string, slugs?: string[]) => `/${l}/compare${type ? `/${type}` : ""}${slugs && slugs.length ? `/${slugs.join("-vs-")}` : ""}`,
  entity: (l: Locale, type: string, slug: string) =>
    type === "club" ? `/${l}/clubs/${slug}` : type === "national_team" ? `/${l}/national-teams/${slug}` : type === "player" ? `/${l}/players/${slug}` : `/${l}/managers/${slug}`,
};

/** URL segment for each gradable type, e.g. /rankings/national-teams. */
export const TYPE_SEGMENTS = { clubs: "club", "national-teams": "national_team", players: "player", managers: "manager" } as const;
export type TypeSegment = keyof typeof TYPE_SEGMENTS;
export const segmentOf = (type: string) => (Object.entries(TYPE_SEGMENTS).find(([, v]) => v === type)?.[0] ?? "clubs") as TypeSegment;
