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
  /** Usually an object; some files give the full-time score as a bare [home, away] pair. */
  score?: { ft?: [number, number]; ht?: [number, number]; et?: [number, number]; p?: [number, number] } | [number, number];
  goals1?: { name: string; minute?: number; offset?: number; penalty?: boolean; owngoal?: boolean }[];
  goals2?: { name: string; minute?: number; offset?: number; penalty?: boolean; owngoal?: boolean }[];
};

export type OpenFootballSeason = { name: string; matches: OpenFootballMatch[] };

/** Example: fetchSeason("2026-27", "en.1") for the current Premier League season. */
export async function fetchSeason(seasonFolder: string, fileCode: string): Promise<OpenFootballSeason> {
  const response = await fetchWithRetry(`${BASE}/${seasonFolder}/${fileCode}.json`);
  return (await response.json()) as OpenFootballSeason;
}

type Pair = [number, number];

/** Normalises the two score shapes the source uses. */
export function readScore(match: OpenFootballMatch): { ft?: Pair; ht?: Pair; et?: Pair; p?: Pair } {
  const score = match.score;
  if (!score) return {};
  if (Array.isArray(score)) return score.length === 2 && score.every((n) => Number.isInteger(n)) ? { ft: score } : {};
  return score;
}
