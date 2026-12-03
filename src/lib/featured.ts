import type { EntityType } from "@/lib/data/grades";

/** The match-ups readers ask about most, hand-picked. A pair is skipped if either side is missing. */
export const FEATURED_COMPARISONS: { type: EntityType; slugs: [string, string] }[] = [
  { type: "player", slugs: ["lionel-messi", "cristiano-ronaldo"] },
  { type: "club", slugs: ["real-madrid", "barcelona"] },
  { type: "national_team", slugs: ["brazil", "argentina"] },
  { type: "manager", slugs: ["pep-guardiola", "jose-mourinho"] },
  { type: "player", slugs: ["pele", "diego-maradona"] },
  { type: "club", slugs: ["manchester-united", "liverpool"] },
  { type: "player", slugs: ["lionel-messi", "diego-maradona"] },
  { type: "player", slugs: ["kylian-mbappe", "erling-haaland"] },
  { type: "club", slugs: ["ac-milan", "inter"] },
  { type: "national_team", slugs: ["germany", "italy"] },
  { type: "manager", slugs: ["pep-guardiola", "carlo-ancelotti"] },
  { type: "player", slugs: ["zinedine-zidane", "ronaldinho"] },
  { type: "club", slugs: ["bayern-munich", "borussia-dortmund"] },
  { type: "national_team", slugs: ["spain", "france"] },
  { type: "player", slugs: ["xavi-hernandez", "andres-iniesta"] },
  { type: "club", slugs: ["arsenal", "tottenham-hotspur"] },
  { type: "manager", slugs: ["alex-ferguson", "arsene-wenger"] },
  { type: "national_team", slugs: ["england", "germany"] },
  { type: "club", slugs: ["ca-boca-juniors", "ca-river-plate"] },
  { type: "player", slugs: ["johan-cruyff", "franz-beckenbauer"] },
];

/** Tournament editions worth setting side by side, earlier first. Offered in the sitemap and from the competition page. */
export const FEATURED_EDITIONS: { competition: string; editions: [string, string] }[] = [
  { competition: "world-cup", editions: ["2022", "2026"] },
];
