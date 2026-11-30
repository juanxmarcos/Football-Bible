import { fetchWithRetry } from "./http";

/** football.json by openfootball: public domain (CC0) fixtures and results. */
const BASE = "https://raw.githubusercontent.com/openfootball/football.json/master";

export type OpenFootballMatch = {
  round?: string;
  date: string;
  time?: string;
  team1: string;
  team2: string;
  group?: string;
  score?: { ft?: [number, number]; ht?: [number, number]; et?: [number, number]; p?: [number, number] };
  goals1?: { name: string; minute?: number; offset?: number; penalty?: boolean; owngoal?: boolean }[];
  goals2?: { name: string; minute?: number; offset?: number; penalty?: boolean; owngoal?: boolean }[];
};

export type OpenFootballSeason = { name: string; matches: OpenFootballMatch[] };

/** Example: fetchSeason("2026-27", "en.1") for the current Premier League season. */
export async function fetchSeason(seasonFolder: string, fileCode: string): Promise<OpenFootballSeason> {
  const response = await fetchWithRetry(`${BASE}/${seasonFolder}/${fileCode}.json`);
  return (await response.json()) as OpenFootballSeason;
}
