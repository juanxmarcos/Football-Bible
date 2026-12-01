"use server";

import { redirect } from "next/navigation";
import { supabasePublic } from "@/lib/supabase/public";

const TYPES = new Set(["club", "national_team", "player", "manager", "competition", "season", "other"]);
const text = (form: FormData, key: string, max: number) => String(form.get(key) ?? "").trim().slice(0, max);

/** Stores a reader's correction for the editors. The database only lets the public insert, never read. */
export async function submitCorrection(form: FormData) {
  const lang = text(form, "lang", 2) === "es" ? "es" : "en";
  const type = text(form, "type", 20);
  const slug = text(form, "slug", 200);
  const back = `/${lang}/report-correction/${TYPES.has(type) ? type : "other"}/${encodeURIComponent(slug || "site")}`;
  // A hidden field people never see: anything in it is an automated submission.
  if (text(form, "website", 100)) redirect(`${back}?sent=1`);
  const fact = text(form, "fact", 300), correction = text(form, "correction", 2000), source = text(form, "source", 500);
  if (!TYPES.has(type) || !slug || fact.length < 3 || correction.length < 3 || (source && !/^https?:\/\//i.test(source))) redirect(`${back}?sent=0`);
  const { error } = await supabasePublic.from("correction_reports").insert({ entity_type: type, entity_slug: slug, page_url: text(form, "page", 500) || null, fact, correction, source_url: source || null });
  redirect(`${back}?sent=${error ? 0 : 1}`);
}
