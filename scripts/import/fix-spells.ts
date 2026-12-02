/**
 * Two repairs to player careers as Wikidata records them. Safe to run again.
 *  - A spell that began before the player turned 15 is youth football, whatever the club is called.
 *  - A player who is not retired, has no current spell, and whose latest club spell is open-ended and began
 *    in the last six years is still at that club (it was missed because we hold no page for the club).
 * Usage: npm run fix:spells
 */
import { db, runJob, selectAll } from "./lib/db";

const THIS_YEAR = new Date().getUTCFullYear();

runJob("fix-spells", "computed", async () => {
  const people = await selectAll<{ id: number; birth_date: string | null; retired: boolean | null }>("people", "id, birth_date, retired");
  const spells = await selectAll<{ id: number; person_id: number; start_year: number | null; end_year: number | null; is_current: boolean; is_national: boolean; is_youth: boolean; source: string }>("player_spells", "id, person_id, start_year, end_year, is_current, is_national, is_youth, source");
  const byPerson = new Map<number, typeof spells>();
  for (const s of spells) byPerson.set(s.person_id, [...(byPerson.get(s.person_id) ?? []), s]);
  const youth: number[] = [], current: number[] = [];
  for (const p of people) {
    const mine = byPerson.get(p.id) ?? [];
    const born = p.birth_date ? Number(p.birth_date.slice(0, 4)) : null;
    if (born) for (const s of mine) if (!s.is_youth && s.start_year !== null && s.start_year < born + 15) youth.push(s.id);
    if (p.retired || mine.some((s) => s.is_current && !s.is_national)) continue;
    const club = mine.filter((s) => !s.is_national && !s.is_youth && s.start_year !== null && !youth.includes(s.id)).sort((a, b) => b.start_year! - a.start_year!);
    const latest = club[0];
    if (latest && latest.end_year === null && latest.start_year! >= THIS_YEAR - 6 && !club.some((s) => s.id !== latest.id && (s.end_year ?? 0) > latest.start_year!)) current.push(latest.id);
  }
  for (let i = 0; i < youth.length; i += 300) { const { error } = await db().from("player_spells").update({ is_youth: true }).in("id", youth.slice(i, i + 300)); if (error) throw new Error(error.message); }
  for (let i = 0; i < current.length; i += 300) { const { error } = await db().from("player_spells").update({ is_current: true }).in("id", current.slice(i, i + 300)); if (error) throw new Error(error.message); }
  return { marked_youth: youth.length, marked_current: current.length };
});
