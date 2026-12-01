import { supabaseServer } from "@/lib/supabase/server";
import { setCorrectionStatus } from "../../actions";

/** Corrections sent in by readers, newest first. Accepting or rejecting only records the decision; the fix itself is made on the entity. */
export default async function CorrectionsPage() {
  const supabase = await supabaseServer();
  const { data: reports } = await supabase.from("correction_reports").select("*").order("status").order("created_at", { ascending: false }).limit(200);
  return (
    <div>
      <h1 className="mb-3 text-2xl font-bold tracking-tight">Reader corrections</h1>
      {(reports ?? []).length === 0 && <p className="card p-4 text-sm text-muted">No corrections have been reported.</p>}
      <ul className="space-y-3">
        {(reports ?? []).map((r) => (
          <li key={r.id} className="card p-4 text-sm">
            <p className="text-xs text-muted">{r.status.toUpperCase()} · {r.entity_type} · <span className="font-mono">{r.entity_slug}</span> · {new Date(r.created_at).toISOString().slice(0, 10)}</p>
            <p className="mt-1 font-medium">{r.fact}</p>
            <p className="mt-1 whitespace-pre-wrap">{r.correction}</p>
            {r.source_url && <p className="mt-1 break-all"><a href={r.source_url} rel="noopener nofollow" className="text-accent hover:underline">{r.source_url}</a></p>}
            <form action={setCorrectionStatus} className="mt-3 flex flex-wrap items-center gap-2">
              <input type="hidden" name="id" value={r.id} />
              <input name="note" defaultValue={r.admin_note ?? ""} placeholder="Note (what was changed, or why not)" className="min-w-0 flex-1 rounded-xl border border-border bg-surface px-3 py-1.5" />
              <button name="status" value="accepted" className="rounded-full bg-ink px-3 py-1.5 font-semibold text-on-ink">Accepted</button>
              <button name="status" value="rejected" className="rounded-full border border-border px-3 py-1.5">Rejected</button>
            </form>
          </li>
        ))}
      </ul>
    </div>
  );
}
