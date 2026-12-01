"use server";

import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { overall } from "@/lib/grading/formulas";
import { supabaseServer } from "@/lib/supabase/server";

const TAGS = ["grades", "clubs", "people", "national", "competitions"];
function refreshSite() {
  for (const tag of TAGS) updateTag(tag);
}

/** Every action checks the caller is an admin; the database enforces the same with row level security. */
async function adminClient() {
  const supabase = await supabaseServer();
  const { data } = await supabase.rpc("admin_status");
  if (!data?.is_admin) throw new Error("Not authorised");
  return supabase;
}

const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
const numberOrNull = (form: FormData, key: string) => (text(form, key) === "" ? null : Number(text(form, key)));

export async function signOut() {
  const supabase = await supabaseServer();
  await supabase.auth.signOut();
  redirect("/admin/login");
}

export async function claimAdmin(form: FormData) {
  const supabase = await supabaseServer();
  const { data } = await supabase.rpc("claim_admin", { setup_code: text(form, "code") });
  redirect(data ? "/admin" : "/admin?setup=failed");
}

/** Recomputes an entity's overall grade from its effective category grades (override if set, otherwise computed). */
async function recomputeOverall(supabase: Awaited<ReturnType<typeof supabaseServer>>, type: string, id: number) {
  const [{ data: categories }, { data: grades }] = await Promise.all([
    supabase.from("grade_categories").select("id, name, weight, is_overall, measure").eq("entity_type", type).eq("is_active", true),
    supabase.from("grades").select("category_id, value").eq("entity_type", type).eq("entity_id", id),
  ]);
  const overallCategory = (categories ?? []).find((c) => c.is_overall);
  if (!overallCategory) return;
  const { data: translations } = await supabase.from("translations").select("entity_id, name").eq("entity_type", "grade_category").eq("locale", "es").in("entity_id", (categories ?? []).map((c) => c.id));
  const result = overall((categories ?? []).filter((c) => !c.is_overall && c.measure === "career").map((c) => {
    const value = (grades ?? []).find((g) => g.category_id === c.id)?.value;
    return { name: { en: c.name, es: (translations ?? []).find((t) => t.entity_id === c.id)?.name ?? c.name }, weight: Number(c.weight), value: value === null || value === undefined ? null : Number(value) };
  }));
  await supabase.from("grades").upsert({
    entity_type: type, entity_id: id, category_id: overallCategory.id, computed_value: result.value, computed_rationale: result.rationale, inputs: result.inputs, computed_at: new Date().toISOString(),
  }, { onConflict: "entity_type,entity_id,category_id" });
}

/** Sets or clears a manual grade. An empty value clears the override and the computed grade shows again. */
export async function saveOverride(form: FormData) {
  const supabase = await adminClient();
  const type = text(form, "type");
  const id = Number(text(form, "id"));
  const categoryId = Number(text(form, "category_id"));
  const value = numberOrNull(form, "value");
  if (value !== null && (Number.isNaN(value) || value < 0 || value > 10)) throw new Error("Grade must be between 0 and 10");
  const { data: user } = await supabase.auth.getUser();
  const { error } = await supabase.from("grades").upsert({
    entity_type: type, entity_id: id, category_id: categoryId,
    override_value: value === null ? null : Math.round(value * 10) / 10,
    override_rationale: value === null ? null : { en: text(form, "rationale_en"), es: text(form, "rationale_es") || text(form, "rationale_en") },
    overridden_by: value === null ? null : user.user?.id ?? null, overridden_at: value === null ? null : new Date().toISOString(),
  }, { onConflict: "entity_type,entity_id,category_id" });
  if (error) throw new Error(error.message);
  if (form.get("is_overall") !== "true") await recomputeOverall(supabase, type, id);
  refreshSite();
  revalidatePath(`/admin/grades/${type}/${id}`);
}

export async function saveCategory(form: FormData) {
  const supabase = await adminClient();
  let params: unknown = {};
  try { params = JSON.parse(text(form, "params") || "{}"); } catch { throw new Error("Parameters must be valid JSON, for example {\"seasons\": 4}"); }
  const row = { name: text(form, "name"), description: text(form, "description") || null, weight: Number(text(form, "weight") || 0), is_active: form.get("is_active") === "on", sort_order: Number(text(form, "sort_order") || 0), params };
  const id = text(form, "id");
  const { error } = id
    ? await supabase.from("grade_categories").update(row).eq("id", Number(id))
    : await supabase.from("grade_categories").insert({ ...row, entity_type: text(form, "entity_type"), key: text(form, "key"), formula_key: text(form, "formula_key") });
  if (error) throw new Error(error.message);
  if (id && text(form, "name_es")) {
    await supabase.from("translations").upsert({ entity_type: "grade_category", entity_id: Number(id), locale: "es", name: text(form, "name_es") }, { onConflict: "entity_type,entity_id,locale" });
  }
  refreshSite();
  revalidatePath("/admin/categories");
}

export async function saveLabel(form: FormData) {
  const supabase = await adminClient();
  const id = text(form, "id");
  if (form.get("delete") === "true" && id) {
    await supabase.from("grade_labels").delete().eq("id", Number(id));
  } else {
    const row = { min_score: Number(text(form, "min_score")), label: text(form, "label"), tone: text(form, "tone") || "neutral" };
    const { data, error } = id ? await supabase.from("grade_labels").update(row).eq("id", Number(id)).select("id").single() : await supabase.from("grade_labels").insert(row).select("id").single();
    if (error) throw new Error(error.message);
    if (text(form, "label_es")) await supabase.from("translations").upsert({ entity_type: "grade_label", entity_id: data.id, locale: "es", name: text(form, "label_es") }, { onConflict: "entity_type,entity_id,locale" });
  }
  refreshSite();
  revalidatePath("/admin/labels");
}

const TEAM_FIELDS = ["name", "official_name", "city", "founded_year", "website"] as const;
const PERSON_FIELDS = ["name", "birth_date", "birth_place", "position", "height_cm"] as const;
const NUMERIC = new Set(["founded_year", "height_cm"]);

/** Saves edited facts and locks the changed columns so later imports do not overwrite them. */
export async function saveEntity(form: FormData) {
  const supabase = await adminClient();
  const table = text(form, "table") === "teams" ? "teams" : "people";
  const id = Number(text(form, "id"));
  const fields = table === "teams" ? TEAM_FIELDS : PERSON_FIELDS;
  const { data: before, error: readError } = await supabase.from(table).select("*").eq("id", id).single();
  if (readError) throw new Error(readError.message);
  const patch: Record<string, unknown> = {};
  for (const field of fields) {
    const raw = text(form, field);
    const value = raw === "" ? null : NUMERIC.has(field) ? Number(raw) : raw;
    if (String(before[field] ?? "") !== String(value ?? "")) patch[field] = value;
  }
  if (Object.keys(patch).length > 0) {
    patch.locked_fields = [...new Set([...(before.locked_fields ?? []), ...Object.keys(patch)])];
    const { error } = await supabase.from(table).update(patch).eq("id", id);
    if (error) throw new Error(error.message);
  }
  refreshSite();
  revalidatePath(`/admin/entities/${text(form, "type")}/${id}`);
}

/** Records a market value with its source and date; the previous one is kept as history. */
export async function saveMarketValue(form: FormData) {
  const supabase = await adminClient();
  const personId = Number(text(form, "id"));
  await supabase.from("market_values").update({ is_current: false }).eq("person_id", personId).eq("is_current", true);
  const { error } = await supabase.from("market_values").insert({
    person_id: personId, value: Number(text(form, "value")), currency: text(form, "currency") || "EUR", source: text(form, "source"), source_url: text(form, "source_url") || null,
    as_of: text(form, "as_of") || new Date().toISOString().slice(0, 10), is_current: true,
  });
  if (error) throw new Error(error.message);
  refreshSite();
  revalidatePath(`/admin/entities/player/${personId}`);
}

/** Records the editor's decision on a reader's correction. */
export async function setCorrectionStatus(form: FormData) {
  const supabase = await adminClient();
  const status = text(form, "status");
  if (status !== "accepted" && status !== "rejected") throw new Error("Unknown status");
  const { error } = await supabase.from("correction_reports").update({ status, admin_note: text(form, "note") || null }).eq("id", Number(text(form, "id")));
  if (error) throw new Error(error.message);
  revalidatePath("/admin/corrections");
}
