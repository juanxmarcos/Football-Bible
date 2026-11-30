import { fetchWithRetry } from "./http";

const ENDPOINT = "https://query.wikidata.org/sparql";

type Binding = Record<string, { type: string; value: string }>;

/**
 * Runs a SPARQL query against the Wikidata Query Service (data is CC0).
 * Queries run one at a time: the service allows 5 parallel queries and a 60 second timeout,
 * so keep each query narrow and page large result sets.
 */
export async function sparql(query: string): Promise<Record<string, string>[]> {
  const response = await fetchWithRetry(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/sparql-results+json" },
    body: new URLSearchParams({ query }).toString(),
  });
  const json = (await response.json()) as { results: { bindings: Binding[] } };
  return json.results.bindings.map((binding) =>
    Object.fromEntries(Object.entries(binding).map(([key, cell]) => [key, cell.value])),
  );
}

/** "http://www.wikidata.org/entity/Q9448" -> "Q9448" */
export function qid(uri: string): string {
  return uri.slice(uri.lastIndexOf("/") + 1);
}
