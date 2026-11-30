import { fetchWithRetry } from "./http";

let lastCall = 0;

/** GET from the football-data.org v4 API, spaced to stay under the free tier's 10 calls per minute. */
export async function footballData<T>(path: string): Promise<T> {
  const wait = lastCall + 6500 - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastCall = Date.now();
  const response = await fetchWithRetry(`https://api.football-data.org/v4${path}`, { headers: { "X-Auth-Token": process.env.FOOTBALL_DATA_API_KEY ?? "" } });
  return (await response.json()) as T;
}

export const MATCH_STATUS: Record<string, string> = {
  FINISHED: "finished", AWARDED: "awarded", POSTPONED: "postponed", SUSPENDED: "postponed", CANCELLED: "cancelled",
};
