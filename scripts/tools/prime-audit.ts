/** What players' Prime grades rest on, by position and generation: npx tsx --env-file=.env.local scripts/tools/prime-audit.ts */
import { db, selectAll } from "../import/lib/db";
(async () => {
  const { data: cats } = await db().from("grade_categories").select("id, key").eq("entity_type", "player");
  const id = (key: string) => cats!.find((c) => c.key === key)!.id;
  const people = new Map((await selectAll<{ id: number; position: string | null; birth_date: string | null }>("people", "id, position, birth_date")).map((p) => [p.id, p]));
  const read = async (category: number) => {
    const out: { entity_id: number; value: number | null; basis: string | null }[] = [];
    for (let after = 0; ; ) {
      const { data, error } = await db().from("grades").select("entity_id, value, basis:inputs->>basis").eq("entity_type", "player").eq("category_id", category).gt("entity_id", after).order("entity_id").limit(1000);
      if (error) throw error;
      out.push(...(data as unknown as typeof out));
      if (!data || data.length < 1000) break;
      after = data[data.length - 1].entity_id as number;
    }
    return out;
  };
  const [peak, honours, longevity] = await Promise.all([read(id("peak")), read(id("honours")), read(id("longevity"))]);
  const has = (list: typeof peak) => new Set(list.filter((g) => g.value !== null).map((g) => g.entity_id));
  const hasHonours = has(honours), hasLongevity = has(longevity);
  const era = (b: string | null) => { const y = b ? Number(b.slice(0, 4)) : null; return y === null ? "unknown" : y < 1945 ? "born <1945" : y < 1965 ? "1945-64" : y < 1985 ? "1965-84" : "1985+"; };
  const table = new Map<string, Map<string, number>>();
  const add = (row: string, col: string) => table.set(row, (table.get(row) ?? new Map()).set(col, ((table.get(row) ?? new Map()).get(col) ?? 0) + 1));
  let single = 0, graded = 0;
  for (const g of peak) {
    const p = people.get(g.entity_id);
    const basis = g.value === null ? "none" : g.basis ?? "other";
    add(`position ${p?.position ?? "?"}`, basis); add(`era ${era(p?.birth_date ?? null)}`, basis); add("all", basis);
    const parts = [g.value !== null, hasHonours.has(g.entity_id), hasLongevity.has(g.entity_id)].filter(Boolean).length;
    if (parts > 0) graded++;
    if (parts === 1) single++;
  }
  for (const [row, cols] of [...table].sort()) console.log(row.padEnd(18), [...cols].sort().map(([c, n]) => `${c} ${n}`).join(" | "));
  console.log(`graded players: ${graded}; with only one of the three career parts: ${single}`);
})();
