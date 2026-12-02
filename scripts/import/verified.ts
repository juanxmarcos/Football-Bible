/**
 * Applies records that have been checked against an authoritative source (data/verified/*.json) on top of
 * whatever the imports brought in, and stamps them with that source. It runs before every grade recompute,
 * so a later import cannot silently undo a correction.
 *  - copa-america.json: the champion (and finalist, where there was a final) of every edition
 *  - people.json: corrections to individual careers and facts
 * Usage: npm run verified
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { db, runJob, selectAll } from "./lib/db";

const read = <T,>(file: string) => JSON.parse(readFileSync(join(process.cwd(), "data", "verified", file), "utf8")) as T;
type Editions = { competition: string; /** "club": winners are club slugs and seasons are league seasons. */ team_kind?: "club"; /** Seasons run within one calendar year. */ calendar_year?: boolean; /** Format given to a season this file has to create. */ format?: string; /** The file lists only some editions, so others we hold are not a problem. */ partial?: boolean; source: string; url: string; verified_at: string; retire_slugs?: string[]; editions: { slug: string; year: number; label: string; /** null: the title was not awarded. */ winner: string | null; runner_up?: string }[] };
type People = { people: { slug: string; source: string; url: string; verified_at: string; reason: string; set?: Record<string, unknown>;
  remove_manager_spells?: { team_wikidata_id: string; start_year: number }[]; add_manager_spells?: { team_slug: string; team_name: string; start_date: string; end_date: string | null }[];
  current_club?: { team_name: string; start_year: number } }[] };

runJob("verified", "verified", async () => {
  const stats = { editions: 0, edition_fixes: 0, people: 0, problems: 0 };
  const problems: string[] = [];
  const teams = await selectAll<{ id: number; kind: string; name: string; slug: string }>("teams", "id, kind, name, slug");
  const nation = new Map(teams.filter((t) => t.kind === "national").map((t) => [t.name, t.id]));
  const club = new Map(teams.filter((t) => t.kind === "club").map((t) => [t.slug, t.id]));

  // ---------- Tournament editions ----------
  for (const file of ["copa-america.json", "primeira-liga.json", "brasileirao.json", "european-championship.json", "gold-cup.json", "serie-a.json", "ligue-1.json", "coppa-italia.json", "europa-league.json", "copa-libertadores.json", "eredivisie.json", "uefa-super-cup.json", "intercontinental-cup.json", "supercoppa-italiana.json", "taca-de-portugal.json", "supercopa-de-espana.json"]) {
    const v = read<Editions>(file);
    const { data: competition } = await db().from("competitions").select("id").eq("slug", v.competition).single();
    if (!competition) { problems.push(`${file}: competition ${v.competition} not found`); continue; }
    for (const e of v.editions) {
      const byName = v.team_kind === "club" ? club : nation;
      if (e.winner === null) {
        // Not awarded: the season stays, with no champion.
        const { data: none } = await db().from("seasons").select("id, winner_team_id").eq("competition_id", competition.id).eq("slug", e.slug).maybeSingle();
        if (!none) { problems.push(`${file} ${e.slug}: season not found`); continue; }
        if (none.winner_team_id !== null) stats.edition_fixes++;
        await db().from("seasons").update({ winner_team_id: null, verified_source: v.source, verified_url: v.url, verified_at: v.verified_at }).eq("id", none.id);
        await db().from("season_teams").update({ stage_reached: null }).eq("season_id", none.id).eq("stage_reached", "Winner");
        stats.editions++;
        continue;
      }
      const winner = byName.get(e.winner), runnerUp = e.runner_up ? byName.get(e.runner_up) : undefined;
      if (!winner || (e.runner_up && !runnerUp)) { problems.push(`${file} ${e.slug}: team not found`); continue; }
      const { data: season } = await db().from("seasons").select("id, winner_team_id, runner_up_team_id").eq("competition_id", competition.id).eq("slug", e.slug).maybeSingle();
      const stamp = { verified_source: v.source, verified_url: v.url, verified_at: v.verified_at };
      if (!season) {
        const { error } = await db().from("seasons").insert({ competition_id: competition.id, slug: e.slug, label: e.label, start_year: e.year, end_year: v.team_kind === "club" && !v.calendar_year ? e.year + 1 : e.year, is_current: false, format: v.format ?? (v.team_kind === "club" ? "league" : "groups_knockout"), detail_level: "summary", source: "verified", winner_team_id: winner, runner_up_team_id: runnerUp ?? null, ...stamp });
        if (error) problems.push(`${file} ${e.slug}: ${error.message}`); else stats.edition_fixes++;
      } else {
        // Where there was no final, a runner-up recorded elsewhere is kept unless it is the champion itself.
        const keepRunnerUp = runnerUp ?? (season.runner_up_team_id === winner ? null : season.runner_up_team_id);
        if (season.winner_team_id !== winner || season.runner_up_team_id !== keepRunnerUp) stats.edition_fixes++;
        await db().from("seasons").update({ label: e.label, winner_team_id: winner, runner_up_team_id: keepRunnerUp, ...stamp }).eq("id", season.id);
        await db().from("season_teams").update({ stage_reached: "Winner" }).eq("season_id", season.id).eq("team_id", winner);
        await db().from("season_teams").update({ stage_reached: null }).eq("season_id", season.id).eq("stage_reached", "Winner").neq("team_id", winner);
        if (runnerUp) await db().from("season_teams").update({ stage_reached: "Runner-up" }).eq("season_id", season.id).eq("team_id", runnerUp);
        await db().from("season_teams").update({ stage_reached: null }).eq("season_id", season.id).eq("stage_reached", "Runner-up").neq("team_id", keepRunnerUp ?? -1);
      }
      stats.editions++;
    }
    // An edition that was split into properly identified ones (two tournaments in one year) is retired.
    const slugs = new Set(v.editions.map((e) => e.slug));
    for (const old of v.retire_slugs ?? []) if (!slugs.has(old)) await db().from("seasons").delete().eq("competition_id", competition.id).eq("slug", old);
    // Editions we hold that the official roll does not list are a sign of a bad import.
    const { data: held } = await db().from("seasons").select("slug").eq("competition_id", competition.id);
    for (const s of v.partial ? [] : held ?? []) if (!slugs.has(s.slug as string)) problems.push(`${file}: edition ${s.slug} is in the database but not in the verified list`);
  }

  // ---------- People ----------
  for (const p of read<People>("people.json").people) {
    const { data: person } = await db().from("people").select("id, locked_fields").eq("slug", p.slug).maybeSingle();
    if (!person) { problems.push(`people.json: ${p.slug} not found`); continue; }
    const stamp = { verified_source: p.source, verified_url: p.url, verified_at: p.verified_at };
    // Verified fields are locked so the importers leave them alone.
    const locked = [...new Set([...(person.locked_fields as string[] ?? []), ...Object.keys(p.set ?? {})])];
    await db().from("people").update({ ...(p.set ?? {}), ...stamp, locked_fields: locked }).eq("id", person.id);
    for (const r of p.remove_manager_spells ?? []) await db().from("manager_spells").delete().eq("person_id", person.id).eq("team_wikidata_id", r.team_wikidata_id).eq("start_year", r.start_year).neq("source", "verified");
    for (const a of p.add_manager_spells ?? []) {
      const teamId = club.get(a.team_slug);
      if (!teamId) { problems.push(`people.json ${p.slug}: club ${a.team_slug} not found`); continue; }
      const { error } = await db().from("manager_spells").upsert({ person_id: person.id, team_id: teamId, team_name: a.team_name, is_national: false, start_year: Number(a.start_date.slice(0, 4)), end_year: a.end_date ? Number(a.end_date.slice(0, 4)) : null,
        start_date: a.start_date, end_date: a.end_date, is_current: !a.end_date, source: "verified", source_key: `v:${p.slug}:${a.team_slug}:${a.start_date}`, verified_url: p.url }, { onConflict: "source,source_key" });
      if (error) problems.push(`people.json ${p.slug}: ${error.message}`);
    }
    if (p.current_club) {
      // The current club as confirmed by the club itself, even when it is not one of the clubs we cover.
      await db().from("player_spells").update({ is_current: false }).eq("person_id", person.id).eq("is_current", true).eq("is_national", false);
      const { data: spell } = await db().from("player_spells").select("id").eq("person_id", person.id).eq("team_name", p.current_club.team_name).eq("start_year", p.current_club.start_year).limit(1).maybeSingle();
      if (spell) await db().from("player_spells").update({ is_current: true, is_loan: false, end_year: null, end_date: null, verified_url: p.url }).eq("id", spell.id);
      else await db().from("player_spells").upsert({ person_id: person.id, team_id: null, team_name: p.current_club.team_name, is_national: false, start_year: p.current_club.start_year, is_current: true, is_youth: false, source: "verified", source_key: `v:${p.slug}:current`, verified_url: p.url }, { onConflict: "source,source_key" });
    }
    stats.people++;
  }

  // ---------- Individual awards ----------
  type Awards = { awards: { award: string; source: string; url: string; winners: { year: number; name: string; born: number }[] }[] };
  const everyone = await selectAll<{ id: number; name: string; birth_date: string | null }>("people", "id, name, birth_date");
  const plain = (n: string) => n.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
  const awardRows: Record<string, unknown>[] = [];
  for (const a of read<Awards>("awards.json").awards) {
    for (const w of a.winners) {
      // The same name and birth year; failing that, the same surname and birth year.
      const born = everyone.filter((p) => p.birth_date?.startsWith(String(w.born)));
      const person = born.find((p) => plain(p.name) === plain(w.name)) ?? born.filter((p) => plain(p.name).split(" ").at(-1) === plain(w.name).split(" ").at(-1)).find((_, i, list) => list.length === 1);
      if (!person) { problems.push(`awards.json: ${w.name} (${a.award} ${w.year}) is not in the database`); continue; }
      awardRows.push({ person_id: person.id, award: a.award, year: w.year, source: a.source, source_url: a.url });
    }
  }
  if (awardRows.length) {
    await db().from("person_awards").delete().gte("year", 0);
    const { error } = await db().from("person_awards").insert(awardRows);
    if (error) problems.push(`awards: ${error.message}`);
  }
  (stats as Record<string, number>).awards = awardRows.length;

  stats.problems = problems.length;
  for (const line of problems) console.log(`verified: CHECK ${line}`);
  return stats;
});
