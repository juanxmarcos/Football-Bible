import { saveLabel } from "../../actions";
import { supabaseServer } from "@/lib/supabase/server";

const input = "w-full rounded-lg border border-border bg-surface px-2 py-1.5 text-sm outline-none focus:border-foreground";
const TONES = ["elite", "strong", "average", "weak", "neutral"];

export default async function AdminLabels() {
  const supabase = await supabaseServer();
  const { data: labels } = await supabase.from("grade_labels").select("*").order("min_score", { ascending: false });
  const { data: translations } = await supabase.from("translations").select("entity_id, name").eq("entity_type", "grade_label").eq("locale", "es");
  const es = new Map((translations ?? []).map((t) => [t.entity_id, t.name]));
  const row = (l?: { id: number; min_score: number; label: string; tone: string }) => (
    <form key={l?.id ?? "new"} action={saveLabel} className="card grid gap-2 p-3 sm:grid-cols-[6rem_1fr_1fr_8rem_auto_auto]">
      {l && <input type="hidden" name="id" value={l.id} />}
      <label className="text-xs font-medium text-muted">From score<input name="min_score" type="number" step="0.1" min="0" max="10" required defaultValue={l ? Number(l.min_score) : ""} className={`${input} mt-1 font-mono`} /></label>
      <label className="text-xs font-medium text-muted">Label<input name="label" required defaultValue={l?.label ?? ""} className={`${input} mt-1`} /></label>
      <label className="text-xs font-medium text-muted">Label (Spanish)<input name="label_es" defaultValue={l ? es.get(l.id) ?? "" : ""} className={`${input} mt-1`} /></label>
      <label className="text-xs font-medium text-muted">Colour<select name="tone" defaultValue={l?.tone ?? "neutral"} className={`${input} mt-1`}>{TONES.map((t) => <option key={t}>{t}</option>)}</select></label>
      <button type="submit" className="self-end rounded-full bg-ink px-4 py-1.5 text-sm font-semibold text-on-ink">{l ? "Save" : "Add"}</button>
      {l && <button type="submit" name="delete" value="true" className="self-end rounded-full border border-border px-3 py-1.5 text-sm text-muted">Delete</button>}
    </form>
  );
  return (
    <main>
      <h1 className="display mb-1 text-3xl">Labels</h1>
      <p className="mb-5 text-sm text-muted">A grade gets the label with the highest “from score” it reaches. Keep one label starting at 0 so every grade has one.</p>
      <div className="space-y-2">{(labels ?? []).map((l) => row(l))}</div>
      <h2 className="display mb-2 mt-8 text-xl">Add a label</h2>
      {row()}
    </main>
  );
}
