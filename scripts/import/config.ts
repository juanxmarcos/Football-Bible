/** Which competitions are imported and where each one's data comes from. Add a row to cover another league. */
export type LeagueSource = {
  slug: string;
  /** File code in openfootball/football.json, e.g. "en.1". */
  openfootball: string;
  /** Competition code in the football-data.org API, used for the current season. */
  footballData: string;
  wikidata: string;
  countrySlug: string;
  /** Wikidata countries a club in this league may belong to (England's clubs are filed under the UK). */
  clubCountries: string[];
  pointsForWin: number;
  /** Languages of the club names used by the source (English plus the local language). */
  languages: string[];
};

export const LEAGUES: LeagueSource[] = [
  { slug: "premier-league", openfootball: "en.1", footballData: "PL", wikidata: "Q9448", countrySlug: "england", clubCountries: ["Q145", "Q21", "Q25"], pointsForWin: 3, languages: ["en"] },
  { slug: "la-liga", openfootball: "es.1", footballData: "PD", wikidata: "Q324867", countrySlug: "spain", clubCountries: ["Q29"], pointsForWin: 3, languages: ["en", "es"] },
  { slug: "serie-a", openfootball: "it.1", footballData: "SA", wikidata: "Q15804", countrySlug: "italy", clubCountries: ["Q38"], pointsForWin: 3, languages: ["en", "it"] },
  { slug: "bundesliga", openfootball: "de.1", footballData: "BL1", wikidata: "Q82595", countrySlug: "germany", clubCountries: ["Q183"], pointsForWin: 3, languages: ["en", "de"] },
  { slug: "ligue-1", openfootball: "fr.1", footballData: "FL1", wikidata: "Q13394", countrySlug: "france", clubCountries: ["Q142", "Q235"], pointsForWin: 3, languages: ["en", "fr"] },
];

/** Leagues whose recent seasons come from football-data.org; openfootball only fills in the older ones. */
export const EXTRA_LEAGUES: LeagueSource[] = [
  { slug: "championship", openfootball: "en.2", footballData: "ELC", wikidata: "", countrySlug: "england", clubCountries: ["Q145", "Q21", "Q25"], pointsForWin: 3, languages: ["en"] },
  { slug: "eredivisie", openfootball: "nl.1", footballData: "DED", wikidata: "", countrySlug: "netherlands", clubCountries: ["Q55", "Q29999"], pointsForWin: 3, languages: ["en", "nl"] },
  { slug: "primeira-liga", openfootball: "pt.1", footballData: "PPL", wikidata: "", countrySlug: "portugal", clubCountries: ["Q45"], pointsForWin: 3, languages: ["en", "pt"] },
];

/** First and last season folders to try in openfootball. */
export const FIRST_SEASON_START = 2010;
export const CURRENT_SEASON_START = 2026;

export function seasonSlug(startYear: number): string {
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`;
}

/**
 * Earlier names of a league, imported into the same competition so a country has one top-division history.
 * `untilYear` is the last season start year that counts under the old name.
 */
export const HISTORIC_LEAGUES = [
  { slug: "premier-league", wikidata: "Q754839", untilYear: 1991 }, // Football League First Division, 1888-1992
];
