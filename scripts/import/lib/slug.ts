/** "Atlético Madrid" -> "atletico-madrid" */
export function slugify(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ß/g, "ss")
    .replace(/[øØ]/g, "o")
    .replace(/[łŁ]/g, "l")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Makes slugs unique within one import batch by appending a suffix to later duplicates. */
export function uniqueSlugs<T>(rows: T[], base: (row: T) => string, suffix: (row: T) => string): Map<T, string> {
  const seen = new Set<string>();
  const out = new Map<T, string>();
  for (const row of rows) {
    let slug = base(row) || suffix(row);
    if (seen.has(slug)) slug = `${slug}-${suffix(row)}`;
    seen.add(slug);
    out.set(row, slug);
  }
  return out;
}
