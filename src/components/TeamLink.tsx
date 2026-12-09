import Link from "next/link";
import type { Locale } from "@/lib/i18n";
import { siteConfig } from "../../site.config";
import { getHiddenTeamIds, getNationalFlags, getTeamCrests, type TeamRef } from "@/lib/data/shared";
import { Flag } from "./Flag";
import { Photo } from "./Photo";
import { urls } from "@/lib/urls";

const BADGE = { sm: 20, md: 32, lg: 64 } as const;

/**
 * A team's badge: its crest when we have one (and crests are switched on), otherwise the flag for a
 * national team, otherwise initials. The box size is fixed so nothing shifts while the image loads.
 */
export async function TeamBadge({ team, size = "md" }: { team: { id: number; name: string; kind: string }; size?: keyof typeof BADGE }) {
  const px = BADGE[size];
  const crest = siteConfig.images.crests ? (await getTeamCrests())[team.id] : undefined;
  if (crest) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={crest} alt="" width={px} height={px} loading="lazy" decoding="async" className={`crest inline-block shrink-0 object-contain ${size === "sm" ? "align-[-4px]" : ""}`} style={{ width: px, height: px }} />
    );
  }
  const flag = team.kind === "national" ? (await getNationalFlags())[team.id] : null;
  if (flag) return <Flag code={flag} size={size === "lg" ? "lg" : "sm"} />;
  // No crest on record: a small neutral chip with the first letter, so lists keep their alignment and nothing looks broken.
  if (size === "sm") return <span aria-hidden="true" className="inline-flex shrink-0 items-center justify-center rounded-[5px] bg-surface-2 align-[-4px] text-[10px] font-semibold uppercase text-muted" style={{ width: px, height: px }}>{team.name.replace(/^(?:FC|CF|AC|AS|SC|CD|SD|UD|RC|SK|FK|IF|BK)\s+/i, "").charAt(0)}</span>;
  return <Initials name={team.name} size={size === "lg" ? "lg" : "md"} />;
}

/** Team name linking to its club or national team page, with a small crest or flag in front. */
export async function TeamLink({ team, locale, className = "" }: { team: TeamRef; locale: Locale; className?: string }) {
  // A club outside the site's scope has no page: its name is shown as plain text.
  if ((await getHiddenTeamIds()).includes(team.id)) {
    return (
      <span className={className}>
        <TeamBadge team={team} size="sm" />{" "}
        {team.name}
      </span>
    );
  }
  return (
    <Link href={urls.team(locale, team)} className={`hover:underline ${className}`}>
      <TeamBadge team={team} size="sm" />{" "}
      {team.name}
    </Link>
  );
}

/** A person's photo (when we have one and photos are switched on), otherwise initials. */
export function PersonBadge({ name, photo, size = "lg" }: { name: string; photo: string | null | undefined; size?: "sm" | "lg" }) {
  if (!photo || !siteConfig.images.photos) return size === "sm" ? null : <Initials name={name} size="lg" />;
  const px = size === "lg" ? 64 : 24;
  // Wikimedia serves thumbnails at set widths. A 64px badge needs the 120px one, not the 330px one stored (a quarter of the bytes); the sharpest screens get 250px.
  const step = (width: number) => photo.replace(/\/(\d+)px-(?=[^/]+$)/, (all, w) => (Number(w) > width ? `/${width}px-` : all));
  const thumb = size === "lg" && photo.includes("upload.wikimedia.org") && photo.includes("/thumb/");
  return (
    <Photo src={thumb ? step(120) : photo} srcSet={thumb ? `${step(120)} 2x, ${step(250)} 3x` : undefined} size={px} fallback={size === "sm" ? null : <Initials name={name} size="lg" />}
      className={`inline-block shrink-0 bg-surface-2 object-cover object-top ${size === "lg" ? "rounded-2xl" : "rounded-full align-[-6px]"}`} />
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
