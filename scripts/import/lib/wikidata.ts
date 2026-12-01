import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fetchWithRetry } from "./http";

const ENDPOINT = "https://query.wikidata.org/sparql";

type Binding = Record<string, { type: string; value: string }>;

/**
 * Runs a SPARQL query against the Wikidata Query Service (data is CC0).
 * Queries run one at a time: the service allows 5 parallel queries and a 60 second timeout,
 * so keep each query narrow and page large result sets.
 */
export async function sparql(query: string): Promise<Record<string, string>[]> {
  // With IMPORT_CACHE=1, results are kept in data/out/sparql-cache so a re-run after a failure is fast.
  const cacheDir = join(process.cwd(), "data", "out", "sparql-cache");
  const cacheFile = join(cacheDir, `${createHash("sha1").update(query).digest("hex")}.json`);
  if (process.env.IMPORT_CACHE === "1" && existsSync(cacheFile)) return JSON.parse(readFileSync(cacheFile, "utf8"));
  const rows = await runQuery(query);
  if (process.env.IMPORT_CACHE === "1") {
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(cacheFile, JSON.stringify(rows));
  }
  return rows;
}

async function runQuery(query: string): Promise<Record<string, string>[]> {
  // A long answer is sometimes cut off mid-transfer, which shows up as broken JSON: ask again.
  for (let attempt = 1; ; attempt++) {
    const response = await fetchWithRetry(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/sparql-results+json" },
      body: new URLSearchParams({ query }).toString(),
    });
    try {
      const json = JSON.parse(await response.text()) as { results: { bindings: Binding[] } };
      return json.results.bindings.map((binding) =>
        Object.fromEntries(Object.entries(binding).map(([key, cell]) => [key, cell.value])),
      );
    } catch (error) {
      if (attempt >= 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 5000 * attempt));
    }
  }
}

/** "http://www.wikidata.org/entity/Q9448" -> "Q9448" */
export function qid(uri: string): string {
  return uri.slice(uri.lastIndexOf("/") + 1);
}
