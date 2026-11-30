import { saveCategory } from "../../actions";
import { DEFAULTS } from "@/lib/grading/formulas";
import { supabaseServer } from "@/lib/supabase/server";

const input = "w-full rounded-lg border border-border bg-surface px-2 py-1.5 text-sm outline-none focus:border-foreground";
const TYPES = ["club", "national_team", "player", "manager"];

export default async function AdminCategories() {
  const supabase = await supabaseServer();
  const { data: categories } = await supabase.from("grade_categories").select("*").order("entity_type").order("sort_order");
  const { data: translations } = await supabase.from("translations").select("entity_id, name").eq("entity_type", "grade_category").eq("locale", "es");
  const es = new Map((translations ?? []).map((t) => [t.entity_id, t.name]));

  return (
    <main>
      <h1 className="display mb-1 text-3xl">Categories and weights</h1>
      <p className="mb-5 text-sm text-muted">Weights are relative within a type: 0.3 and 0.2 mean 60% and 40%. Parameters override a formula’s default numbers (shown as placeholders). After changing weights or parameters, run <code className="font-mono">npm run grades</code> to recompute.</p>
      {TYPES.map((type) => (
        <section key={type} className="mb-8">
          <h2 className="display mb-2 text-xl capitalize">{type.replace("_", " ")}</h2>
          <div className="space-y-2">
            {(categories ?? []).filter((c) => c.entity_type === type).map((c) => (
              <form key={c.id} action={saveCategory} className="card grid gap-2 p-3 sm:grid-cols-[1fr_1fr_5rem_4rem_auto]">
                <input type="hidden" name="id" value={c.id} /><input type="hidden" name="description" value={c.description ?? ""} />
                <label className="text-xs font-medium text-muted">Name <span className="font-mono">({c.key})</span><input name="name" defaultValue={c.name} required className={`${input} mt-1`} /></label>
                <label className="text-xs font-medium text-muted">Name (Spanish)<input name="name_es" defaultValue={es.get(c.id) ?? ""} className={`${input} mt-1`} /></label>
                <label className="text-xs font-medium text-muted">Weight<input name="weight" type="number" step="0.01" min="0" defaultValue={Number(c.weight)} disabled={c.is_overall} className={`${input} mt-1 font-mono`} /></label>
                <label className="text-xs font-medium text-muted">Order<input name="sort_order" type="number" defaultValue={c.sort_order} className={`${input} mt-1 font-mono`} /></label>
                <label className="flex items-center gap-1.5 self-end pb-1.5 text-xs font-medium text-muted"><input name="is_active" type="checkbox" defaultChecked={c.is_active} /> Active</label>
                <label className="text-xs font-medium text-muted sm:col-span-4">Parameters (JSON) for <span className="font-mono">{c.formula_key}</span>
                  <input name="params" defaultValue={JSON.stringify(c.params ?? {})} placeholder={JSON.stringify(DEFAULTS[c.formula_key] ?? {})} className={`${input} mt-1 font-mono text-xs`} />
                  <span className="mt-1 block font-mono text-[10px]">Defaults: {JSON.stringify(DEFAULTS[c.formula_key] ?? {})}</span>
                </label>
                <button type="submit" className="self-center rounded-full bg-ink px-4 py-1.5 text-sm font-semibold text-on-ink">Save</button>
              </form>
            ))}
          </div>
        </section>
      ))}

      <section>
        <h2 className="display mb-2 text-xl">Add a category</h2>
        <form action={saveCategory} className="card grid gap-2 p-3 sm:grid-cols-3">
          <input type="hidden" name="params" value="{}" /><input type="hidden" name="is_active" value="on" />
          <label className="text-xs font-medium text-muted">Type<select name="entity_type" className={`${input} mt-1`}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
          <label className="text-xs font-medium text-muted">Key (lowercase, no spaces)<input name="key" required pattern="[a-z_]+" className={`${input} mt-1 font-mono`} /></label>
          <label className="text-xs font-medium text-muted">Name<input name="name" required className={`${input} mt-1`} /></label>
          <label className="text-xs font-medium text-muted">Formula<select name="formula_key" className={`${input} mt-1 font-mono`}>{Object.keys(DEFAULTS).map((k) => <option key={k}>{k}</option>)}</select></label>
          <label className="text-xs font-medium text-muted">Weight<input name="weight" type="number" step="0.01" min="0" defaultValue="0.1" className={`${input} mt-1 font-mono`} /></label>
          <button type="submit" className="self-end rounded-full bg-ink px-4 py-1.5 text-sm font-semibold text-on-ink">Add</button>
          <p className="text-xs text-muted sm:col-span-3">A new category reuses one of the existing formulas. A category with a brand-new formula needs that formula added in <code className="font-mono">src/lib/grading/formulas.ts</code> first.</p>
        </form>
      </section>
    </main>
  );
}
