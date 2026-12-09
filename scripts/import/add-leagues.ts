/**
 * Adds top divisions and national cups listed in a seed file (name, country, Spanish name), without seasons: those come from
 * the table reader afterwards. A league already held is left alone. Safe to run again.
 * Usage: npm run import:add-leagues -- data/seed/leagues-3.json
 */
import { readFileSync } from "node:fs";
import { db, runJob } from "./lib/db";

type Seed = { slug: string; name: string; short_name?: string; kind?: "league" | "cup"; es_name: string; es_slug: string; country: string | null; confederation: string; founded_year: number; strength?: number; summary: string; es_summary: string; sort_order: number };
const file = process.argv.slice(2).find((a) => a.endsWith(".json"));

runJob("add-leagues", "manual", async () => {
  if (!file) throw new Error("give the seed file");
  const seeds = JSON.parse(readFileSync(file, "utf8")) as Seed[];
  const stats = { added: 0, held: 0 };
  const { data: countries } = await db().from("countries").select("id, slug");
  const countryId = new Map((countries ?? []).map((c) => [c.slug as string, c.id as number]));
  for (const s of seeds) {
    const { data: held } = await db().from("competitions").select("id").eq("slug", s.slug).maybeSingle();
    if (held) { stats.held++; continue; }
    // A continental competition has no country.
    const country = s.country === null ? null : countryId.get(s.country);
    if (country === undefined) throw new Error(`no country ${s.country}`);
    const { data: made, error } = await db().from("competitions").insert({ slug: s.slug, name: s.name, short_name: s.short_name ?? null, kind: s.kind ?? "league", team_kind: "club", country_id: country, confederation: s.confederation, tier: 1, founded_year: s.founded_year, format_summary: s.summary, sort_order: s.sort_order, ...(s.strength === undefined ? {} : { strength: s.strength }) }).select("id").single();
    if (error) throw new Error(`${s.slug}: ${error.message}`);
    const { error: failed } = await db().from("translations").insert({ entity_type: "competition", entity_id: made.id, locale: "es", name: s.es_name, slug: s.es_slug, description: s.es_summary });
    if (failed) throw new Error(`${s.slug} (es): ${failed.message}`);
    stats.added++;
  }
  return stats;
});
