/** Shared settings for import scripts. Run scripts with `npm run import:<job>` so .env.local is loaded. */
export const env = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseSecretKey: process.env.SUPABASE_SECRET_KEY ?? "",
  contact: process.env.IMPORT_CONTACT ?? "",
  dryRun: process.argv.includes("--dry-run"),
};

/** Wikimedia requires a descriptive User-Agent with contact details for automated clients. */
export function userAgent(): string {
  const contact = env.contact ? ` (${env.contact})` : "";
  return `FootballReferenceImporter/0.1${contact} bot`;
}
