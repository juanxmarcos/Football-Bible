import Link from "next/link";
import { notFound } from "next/navigation";
import { saveEntity, saveMarketValue } from "../../../../actions";
import { supabaseServer } from "@/lib/supabase/server";

const input = "w-full rounded-lg border border-border bg-surface px-2 py-1.5 text-sm outline-none focus:border-foreground";
const TEAM_FIELDS: [string, string, string][] = [["name", "Name", "text"], ["official_name", "Full name", "text"], ["city", "City", "text"], ["founded_year", "Founded (year)", "number"], ["website", "Official website", "url"]];
const PERSON_FIELDS: [string, string, string][] = [["name", "Name", "text"], ["birth_date", "Date of birth", "date"], ["birth_place", "Place of birth", "text"], ["position", "Position (GK, DF, MF, FW)", "text"], ["height_cm", "Height (cm)", "number"]];

export default async function AdminEntity({ params }: { params: Promise<{ type: string; id: string }> }) {
  const { type, id } = await params;
  if (!["club", "national_team", "player", "manager"].includes(type) || !/^\d+$/.test(id)) notFound();
  const isTeam = type === "club" || type === "national_team";
  const table = isTeam ? "teams" : "people";
  const supabase = await supabaseServer();
  const { data: entity } = await supabase.from(table).select("*").eq("id", Number(id)).maybeSingle();
  if (!entity) notFound();
  const { data: values } = type === "player" ? await supabase.from("market_values").select("*").eq("person_id", Number(id)).order("as_of", { ascending: false }).limit(10) : { data: null };
  const locked = new Set<string>(entity.locked_fields ?? []);

  return (
    <main>
      <p className="text-sm text-muted"><Link href="/admin" className="hover:underline">Find an entity</Link> / {type.replace("_", " ")}</p>
      <h1 className="display mb-1 text-3xl">{entity.name}: facts</h1>
      <p className="mb-5 text-sm text-muted">Fields you change are locked, so later data imports leave them alone. <Link href={`/admin/grades/${type}/${id}`} className="text-accent hover:underline">Edit grades →</Link></p>
      <form action={saveEntity} className="card grid gap-3 p-4 sm:grid-cols-2">
        <input type="hidden" name="table" value={table} /><input type="hidden" name="type" value={type} /><input type="hidden" name="id" value={id} />
        {(isTeam ? TEAM_FIELDS : PERSON_FIELDS).map(([field, label, kind]) => (
          <label key={field} className="text-xs font-medium text-muted">{label}{locked.has(field) && <span className="ml-1 text-accent">(locked)</span>}
            <input name={field} type={kind} defaultValue={entity[field] ?? ""} className={`${input} mt-1`} />
          </label>
        ))}
        <button type="submit" className="self-end justify-self-start rounded-full bg-ink px-5 py-1.5 text-sm font-semibold text-on-ink">Save facts</button>
      </form>

      {type === "player" && (
        <section className="mt-8">
          <h2 className="display mb-2 text-xl">Market value</h2>
          <p className="mb-3 text-sm text-muted">Enter a figure from a source you are allowed to quote, with a link to it. The site shows the value, the source and the date.</p>
          <form action={saveMarketValue} className="card grid gap-3 p-4 sm:grid-cols-5">
            <input type="hidden" name="id" value={id} />
            <label className="text-xs font-medium text-muted">Value<input name="value" type="number" min="0" step="1000" required className={`${input} mt-1 font-mono`} /></label>
            <label className="text-xs font-medium text-muted">Currency<input name="currency" defaultValue="EUR" maxLength={3} className={`${input} mt-1 font-mono`} /></label>
            <label className="text-xs font-medium text-muted">Source<input name="source" required className={`${input} mt-1`} /></label>
            <label className="text-xs font-medium text-muted">Link to source<input name="source_url" type="url" className={`${input} mt-1`} /></label>
            <label className="text-xs font-medium text-muted">Date<input name="as_of" type="date" className={`${input} mt-1`} /></label>
            <button type="submit" className="justify-self-start rounded-full bg-ink px-5 py-1.5 text-sm font-semibold text-on-ink">Add value</button>
          </form>
          {(values ?? []).length > 0 && (
            <ul className="card mt-3 divide-y divide-border text-sm">
              {(values ?? []).map((v) => <li key={v.id} className="flex justify-between gap-3 px-3 py-1.5"><span className="font-mono">{Number(v.value).toLocaleString("en-GB")} {v.currency}</span><span className="text-muted">{v.source} · {v.as_of}{v.is_current ? " · current" : ""}</span></li>)}
            </ul>
          )}
        </section>
      )}
    </main>
  );
}
