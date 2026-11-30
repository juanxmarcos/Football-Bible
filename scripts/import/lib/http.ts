import { userAgent } from "./env";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** GET with a polite User-Agent, retrying on rate limits and transient server errors. */
export async function fetchWithRetry(url: string, init: RequestInit = {}, attempts = 5): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await fetch(url, {
        ...init,
        headers: { "User-Agent": userAgent(), ...(init.headers ?? {}) },
      });
      if (response.ok) return response;
      if (response.status !== 429 && response.status < 500) {
        throw Object.assign(new Error(`${response.status} ${response.statusText} for ${url}`), { fatal: true });
      }
      const retryAfter = Number(response.headers.get("retry-after"));
      await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 2000 * 2 ** (attempt - 1));
      lastError = new Error(`${response.status} for ${url}`);
    } catch (error) {
      if ((error as { fatal?: boolean }).fatal) throw error;
      lastError = error;
      await sleep(2000 * 2 ** (attempt - 1));
    }
  }
  throw lastError;
}
