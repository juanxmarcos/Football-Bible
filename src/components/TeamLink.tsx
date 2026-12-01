import Link from "next/link";
import type { Locale } from "@/lib/i18n";
import { getNationalFlags, type TeamRef } from "@/lib/data/shared";
import { Flag } from "./Flag";
import { urls } from "@/lib/urls";

/** Team name linking to its club or national team page. National teams get their flag. */
export async function TeamLink({ team, locale, className = "" }: { team: TeamRef; locale: Locale; className?: string }) {
  const flag = team.kind === "national" ? (await getNationalFlags())[team.id] : null;
  return (
    <Link href={urls.team(locale, team)} className={`hover:underline ${className}`}>
      {flag && <><Flag code={flag} />{" "}</>}
      {team.name}
    </Link>
  );
}

/** Neutral initials badge used instead of a crest (no logos until licensing is settled). */
export function Initials({ name, size = "md" }: { name: string; size?: "md" | "lg" }) {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/).filter((w) => w.length > 0);
  const significant = words.filter((w) => w.length > 2 || words.length === 1);
  const letters = (significant.length >= 2 ? significant.slice(0, 2).map((w) => w[0]) : [(significant[0] ?? words[0] ?? "?").slice(0, 2)]).join("").toUpperCase();
  const box = size === "lg" ? "h-16 w-16 rounded-2xl text-xl" : "h-8 w-8 text-[11px]";
  return (
    <span aria-hidden="true" className={`${box} inline-flex shrink-0 items-center justify-center rounded-xl bg-ink font-bold tracking-tight text-on-ink ring-1 ring-ink-border`}>
      {letters}
    </span>
  );
}
