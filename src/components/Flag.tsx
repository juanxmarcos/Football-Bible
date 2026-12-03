import flagCodes from "@/lib/data/flag-codes.json";

/**
 * Country flag from the MIT-licensed flag-icons set (files in public/flags).
 * `code` is our countries.iso2 value, e.g. "ES" or "GB-ENG". Renders nothing when there is no code.
 */
export function Flag({ code, size = "sm" }: { code: string | null | undefined; size?: "sm" | "lg" }) {
  // Three territories (Ascension, Tristan da Cunha, Sark) have a code but no flag in the set: show none rather than a broken image.
  if (!code || !(flagCodes as string[]).includes(code.toLowerCase())) return null;
  const [w, h] = size === "lg" ? [64, 48] : [20, 15];
  return (
    // Decorative: the country or team name is always written next to it.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`/flags/${code.toLowerCase()}.svg`} alt="" width={w} height={h} loading="lazy" decoding="async"
      className={`inline-block shrink-0 border border-border object-cover ${size === "lg" ? "rounded-lg" : "rounded-[3px] align-[-2px]"}`} />
  );
}
