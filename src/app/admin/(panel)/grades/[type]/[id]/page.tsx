import Link from "next/link";
import { notFound } from "next/navigation";
import { saveOverride } from "../../../../actions";
import { supabaseServer } from "@/lib/supabase/server";

const TYPES = ["club", "national_team", "player", "manager"];
const input = "w-full rounded-lg border border-border bg-surface px-2 py-1.5 text-sm outline-none focus:border-foreground";

export default async function AdminGrades({ params }: { params: Promise<{ type: string; id: string }> }) {
  const { type, id } = await params;
  if (!TYPES.includes(type) || !/^\d+$/.test(id)) notFound();
  const supabase = await supabaseServer();
  const isTeam = type === "club" || type === "national_team";
  const [{ data: entity }, { data: categories }, { data: grades }] = await Promise.all([
    supabase.from(isTeam ? "teams" : "people").select("id, name").eq("id", Number(id)).maybeSingle(),
    supabase.from("grade_categories").select("id, key, name, weight, is_overall").eq("entity_type", type).eq("is_active", true).order("sort_order"),
    supabase.from("grades").select("category_id, computed_value, computed_rationale, override_value, override_rationale, computed_at, overridden_at").eq("entity_type", type).eq("entity_id", Number(id)),
  ]);
  if (!entity) notFound();

  return (
    <main>
      <p className="text-sm text-muted"><Link href="/admin" className="hover:underline">Find an entity</Link> / {type.replace("_", " ")}</p>
      <h1 className="display mb-1 text-3xl">{entity.name}: grades</h1>
      <p className="mb-5 text-sm text-muted">Leave the manual grade empty to use the computed one. A manual grade is shown on the site marked “Manual” with your reasoning, and is never changed by a recompute. <Link href={`/admin/entities/${type}/${id}`} className="text-accent hover:underline">Edit facts →</Link></p>
      <div className="space-y-4">
        {(categories ?? []).map((c) => {
          const g = (grades ?? []).find((x) => x.category_id === c.id);
          const computed = g?.computed_rationale as Record<string, string> | null | undefined;
          const manual = g?.override_rationale as Record<string, string> | null | undefined;
          return (
            <form key={c.id} action={saveOverride} className="card p-4">
              <input type="hidden" name="type" value={type} /><input type="hidden" name="id" value={id} />
              <input type="hidden" name="category_id" value={c.id} /><input type="hidden" name="is_overall" value={String(c.is_overall)} />
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-semibold">{c.name} {c.is_overall ? <span className="text-xs font-normal text-muted">(weighted average)</span> : <span className="font-mono text-xs font-normal text-muted">weight {Number(c.weight)}</span>}</h2>
                <p className="text-sm">Computed: <span className="font-mono font-bold">{g?.computed_value ?? "–"}</span>{g?.override_value !== null && g?.override_value !== undefined && <span className="ml-2 rounded-full bg-accent/15 px-2 py-0.5 text-xs font-semibold text-accent">Manual {g.override_value}</span>}</p>
              </div>
              <p className="mt-1 text-xs text-muted">{computed?.en ?? "No computed rationale."}</p>
              <div className="mt-3 grid gap-2 sm:grid-cols-[7rem_1fr_1fr_auto]">
                <label className="text-xs font-medium text-muted">Manual grade<input name="value" type="number" min="0" max="10" step="0.1" defaultValue={g?.override_value ?? ""} className={`${input} mt-1 font-mono`} /></label>
                <label className="text-xs font-medium text-muted">Reasoning (English)<input name="rationale_en" defaultValue={manual?.en ?? ""} className={`${input} mt-1`} /></label>
                <label className="text-xs font-medium text-muted">Reasoning (Spanish)<input name="rationale_es" defaultValue={manual?.es ?? ""} className={`${input} mt-1`} /></label>
                <button type="submit" className="self-end rounded-full bg-ink px-4 py-1.5 text-sm font-semibold text-on-ink">Save</button>
              </div>
            </form>
          );
        })}
      </div>
    </main>
  );
}
