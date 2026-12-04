/**
 * Grade formulas. Every category in the grade_categories table names one of these by its formula_key.
 * Each formula takes plain numbers and returns a 0.0–10.0 value plus a short rationale in each language.
 * The same file feeds the public "How we grade" page, so the documentation cannot drift from the code.
 * A category's `params` column can override any number in DEFAULTS without a code change.
 */
/** Bumped whenever a formula, weight or eligibility rule changes; stored with every published snapshot. */
export const MODEL_VERSION = "3.6";

/** Names of youth, under-age and Olympic competitions in an honours list. Their titles are shown, but they are not senior trophies. */
export const YOUTH_TROPHY = /youth|under[- ]?\d|\bU-?\d\d\b|olympic|toulon|junior|juvenil|sub-\d|primavera/i;

export type Rationale = { en: string; es: string };
export type GradeResult = { value: number | null; rationale: Rationale; inputs: Record<string, unknown> };
type Params = Record<string, number>;

/** The top of the scale. No one is perfect, so nothing scores a full 10. */
export const MAX_GRADE = 9.9;
const clamp = (v: number) => Math.max(0, Math.min(MAX_GRADE, v));
const round1 = (v: number) => Math.round(v * 10) / 10;
/** 0 at zero, 10 at `max`, rising quickly at first and slowly near the top. */
const logScale = (x: number, max: number) => clamp((10 * Math.log(1 + Math.max(0, x))) / Math.log(1 + max));
/** 0 at zero, 10 at `max`, on a square-root curve: early points count more, but far less steeply than logScale. */
const rootScale = (x: number, max: number) => clamp(10 * Math.sqrt(Math.max(0, x) / max));
/** A flatter curve than the square root: the first honours count for most, and piling up more adds less and less. */
const powerScale = (x: number, max: number, exponent: number) => clamp(10 * Math.pow(Math.max(0, x) / max, exponent));
const none = (en: string, es: string): GradeResult => ({ value: null, rationale: { en, es }, inputs: {} });
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const ordinalEn = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
const list = (parts: string[]) => parts.filter(Boolean).join("; ");

export const DEFAULTS: Record<string, Params> = {
  club_strength: { seasons: 3, missingSeasonScore: 1, europeWeight: 0.25, noEurope: 3, secondTierFactor: 0.7, thirdTierFactor: 0.5 },
  club_history: { leagueTitle: 3, leagueRunnerUp: 1, domesticCup: 1, superCup: 0.5, pointsForTen: 170 },
  club_europe: { topTitle: 10, topFinal: 4, secondTitle: 4, secondFinal: 1.5, worldTitle: 3, superCup: 1, topSeason: 0.3, pointsForTen: 190 },
  club_squad: { players: 16 },
  club_legends: { players: 25, languagesForTen: 150, minPlayers: 5 },
  club_fanbase: { socialWeight: 0.35, pageviewsWeight: 0.2, attendanceWeight: 0.2, languagesWeight: 0.15, shirtWeight: 0.1, socialForTen: 400000000, pageviewsForTen: 5500000, attendanceForTen: 75000, capacityForTen: 80000, capacityDiscount: 0.9, languagesForTen: 160, shirtSalesForTen: 3000000 },
  national_performance: { worldCupWeight: 0.6, notQualified: 1.5 },
  national_history: { worldCupTitle: 20, worldCupFinal: 8, worldCupThird: 4, worldCupFourth: 3, worldCupAppearance: 0.5, continentalTitle: 4, continentalFinal: 1.5, minorTitle: 1.5, pointsForTen: 190, exponent: 0.35 },
  national_squad: { players: 16 },
  national_fanbase: { languagesForTen: 120 },
  player_form: { currentWeight: 2, previousWeight: 1, minApps: 5, assistWeight: 0.7, benchFW: 0.85, benchMF: 0.5, priorMatches: 6, priorRate: 0.4, regularityShare: 0.8, outputFW: 0.6, outputMF: 0.4, regularityWeight: 0.15, defenceWeight: 0.6, concededForTen: 0.6, concededForZero: 2.2, neutralTeam: 5, noStatsFactor: 0.85 },
  player_peak: { seasons: 3, minApps: 15, careerMinApps: 100, careerFactor: 0.9, oneBallonDor: 9.2, perExtraBallonDor: 0.15, goldenBall: 9, bothBonus: 0.2, century: 9.9, observedCap: 9, unobservedFactor: 0.85, unobservedCap: 7.5 },
  club_prime: { years: 5, leagueTitle: 3, topContinental: 6, secondContinental: 2.5, domesticCup: 1, worldTitle: 1.5, nationalTitle: 0, pointsForTen: 36 },
  manager_prime: { years: 5, leagueTitle: 3, topContinental: 6, secondContinental: 2.5, domesticCup: 1, worldTitle: 1.5, worldCup: 8, nationalTitle: 5, pointsForTen: 34 },
  player_honours: { appsPerPoint: 60, goalsPerPoint: 30, capsPerPoint: 10, intlGoalsPerPoint: 6, leagueTitle: 3, clTitle: 6, elTitle: 2, domesticCup: 1, clubWorld: 1, superCup: 0.5, otherTrophy: 0.5, worldCup: 12, continental: 4, ballonDor: 8, goldenBall: 6, century: 25, pointsForTen: 165, exponent: 0.25 },
  player_longevity: { appsForFull: 600, yearsForFull: 16, appsWeight: 0.6 },
  player_popularity: { socialWeight: 0.4, pageviewsWeight: 0.3, socialForTen: 700000000, pageviewsForTen: 15000000, languagesForTen: 150 },
  player_potential: { maxAge: 23 },
  manager_results: { ppgForZero: 0.8, ppgForTen: 2.4, relativeWeight: 0.4, relativeSlope: 8, priorMatches: 30, minMatches: 10 },
  manager_trophies: { leagueTitle: 3, clTitle: 6, elTitle: 2.5, domesticCup: 1, clubWorld: 1.5, otherTrophy: 0.5, worldCup: 8, continental: 5, pointsForTen: 90 },
  manager_record: { winPctForZero: 0.25, winPctForTen: 0.65, matchesForFull: 400, volumeShare: 0.3, minMatches: 20 },
  manager_current: { minMatches: 8 },
  manager_popularity: { socialWeight: 0.3, pageviewsWeight: 0.35, socialForTen: 60000000, pageviewsForTen: 4000000, languagesForTen: 90 },
};
const P = (key: string, params: Params = {}) => ({ ...DEFAULTS[key], ...params });

// ---------- clubs ----------
/** How far a club went in a continental competition, on the 0-10 scale. */
export const EUROPE_SCORES: Record<string, number> = { "Winner": 10, "Runner-up": 9, "Semi-finals": 8, "Quarter-finals": 7, "Round of 16": 6, "Knockout play-offs": 5, "Round of 32": 5 };
const EUROPE_ES: Record<string, string> = { "Winner": "campeón", "Runner-up": "finalista", "Semi-finals": "semifinales", "Quarter-finals": "cuartos de final", "Round of 16": "octavos de final", "Knockout play-offs": "play-off", "Round of 32": "dieciseisavos" };

export function clubStrength(i: {
  league: string; seasons: { label: string; position: number | null; teams: number; strength?: number; league?: string }[];
  europe: { label: string; competition: string; competitionEs: string; tier: 1 | 2 | 3; result: string | null }[];
  /** Labels of the last three completed continental seasons, newest first. */
  europeSeasons: string[];
}, params?: Params): GradeResult {
  const p = P("club_strength", params);
  const seasons = i.seasons.slice(0, p.seasons);
  if (seasons.every((s) => s.position === null)) return none("No top-flight season in the period graded.", "Sin temporadas en la máxima categoría en el periodo valorado.");
  const weights = seasons.map((_, idx) => p.seasons - idx);
  const total = weights.reduce((a, b) => a + b, 0);
  // A season's score is scaled by the strength of the league it was played in (1 for the strongest leagues).
  const scores = seasons.map((s) => (s.position === null ? p.missingSeasonScore : Math.max(p.missingSeasonScore, (10 - (9 * (s.position - 1)) / Math.max(1, s.teams - 1)) * (s.strength ?? 1))));
  const league = scores.reduce((sum, v, idx) => sum + v * weights[idx], 0) / total;
  // Europe: the best run in each of the same seasons; a season outside Europe scores low rather than zero.
  // `europe` holds the last three completed seasons, newest first (an unfinished campaign says nothing yet).
  const labels = [...new Set(i.europe.map((e) => e.label))];
  const run = (label: string) => i.europe.filter((e) => e.label === label).map((e) => ({ e, score: (EUROPE_SCORES[e.result ?? ""] ?? 4) * (e.tier === 1 ? 1 : e.tier === 2 ? p.secondTierFactor : p.thirdTierFactor) })).sort((a, b) => b.score - a.score)[0];
  const runs = [0, 1, 2].map((idx) => (i.europeSeasons[idx] && labels.includes(i.europeSeasons[idx]) ? run(i.europeSeasons[idx]) : undefined));
  const europeWeights = [3, 2, 1];
  const europe = runs.reduce((sum, r, idx) => sum + (r ? Math.max(r.score, p.noEurope) : p.noEurope) * europeWeights[idx], 0) / 6;
  const other = (s: { league?: string }) => (s.league && s.league !== i.league ? ` (${s.league})` : "");
  const positionsEn = seasons.map((s) => (s.position === null ? "—" : `${ordinalEn(s.position)}${other(s)}`)).join(", ");
  const positionsEs = seasons.map((s) => (s.position === null ? "—" : `${s.position}.º${other(s)}`)).join(", ");
  const best = runs.filter(Boolean).sort((a, b) => b!.score - a!.score)[0];
  return {
    value: round1(clamp((1 - p.europeWeight) * league + p.europeWeight * europe)),
    rationale: {
      en: list([`${i.league} finishes, newest first: ${positionsEn}`, best ? `best continental run in the last three completed seasons: ${best.e.competition} ${best.e.label}, ${(best.e.result ?? "group stage").toLowerCase()}` : "no continental football in the last three completed seasons"]),
      es: list([`Puestos en ${i.league}, del más reciente al más antiguo: ${positionsEs}`, best ? `mejor actuación continental en las tres últimas temporadas completas: ${best.e.competitionEs} ${best.e.label}, ${EUROPE_ES[best.e.result ?? ""] ?? "fase de grupos"}` : "sin competición continental en las tres últimas temporadas completas"]),
    },
    inputs: { ...i, league: round1(league), europe: round1(europe) },
  };
}

/** Standing in continental and world club football across the club's whole history. */
export function clubEurope(i: { topTitles: number; topFinals: number; secondTitles: number; secondFinals: number; worldTitles: number; superCups: number; topSeasons: number; topName?: Rationale }, params?: Params): GradeResult {
  const p = P("club_europe", params);
  const points = p.topTitle * i.topTitles + p.topFinal * i.topFinals + p.secondTitle * i.secondTitles + p.secondFinal * i.secondFinals + p.worldTitle * i.worldTitles + p.superCup * i.superCups + p.topSeason * i.topSeasons;
  const top = i.topName ?? { en: "European Cup / Champions League", es: "Copa de Europa / Liga de Campeones" };
  const en = list([i.topTitles ? `${i.topTitles} × ${top.en}` : "", i.topFinals ? plural(i.topFinals, "lost final", "lost finals") + " in it" : "", i.secondTitles ? plural(i.secondTitles, "other European trophy", "other European trophies") : "",
    i.worldTitles ? plural(i.worldTitles, "world club title", "world club titles") : "", i.superCups ? plural(i.superCups, "continental super cup", "continental super cups") : "", i.topSeasons ? `${plural(i.topSeasons, "season", "seasons")} in the top competition in our data` : ""]);
  const es = list([i.topTitles ? `${i.topTitles} × ${top.es}` : "", i.topFinals ? plural(i.topFinals, "final perdida", "finales perdidas") + " en ella" : "", i.secondTitles ? plural(i.secondTitles, "otro título europeo", "otros títulos europeos") : "",
    i.worldTitles ? plural(i.worldTitles, "título mundial de clubes", "títulos mundiales de clubes") : "", i.superCups ? plural(i.superCups, "supercopa continental", "supercopas continentales") : "", i.topSeasons ? `${plural(i.topSeasons, "temporada", "temporadas")} en la máxima competición en nuestros datos` : ""]);
  return { value: round1(logScale(points, p.pointsForTen)), rationale: { en: en || "No continental honours or seasons on record.", es: es || "Sin títulos ni participaciones continentales registradas." }, inputs: { ...i, points: round1(points) } };
}

/**
 * Domestic honours only: league titles and runner-up finishes, domestic cups and domestic super cups.
 * Continental and world trophies are graded once, under continental pedigree, so no trophy counts twice.
 */
export function clubHistory(i: { leagueTitles: number; leagueRunnerUp: number; domesticCups: number; superCups?: number }, params?: Params): GradeResult {
  const p = P("club_history", params);
  const points = p.leagueTitle * i.leagueTitles + p.leagueRunnerUp * i.leagueRunnerUp + p.domesticCup * i.domesticCups + p.superCup * (i.superCups ?? 0);
  const en = list([i.leagueTitles ? plural(i.leagueTitles, "league title", "league titles") : "", i.domesticCups ? plural(i.domesticCups, "domestic cup", "domestic cups") : "",
    i.superCups ? plural(i.superCups, "domestic super cup", "domestic super cups") : "", i.leagueRunnerUp ? plural(i.leagueRunnerUp, "league runner-up finish", "league runner-up finishes") : ""]);
  const es = list([i.leagueTitles ? plural(i.leagueTitles, "liga", "ligas") : "", i.domesticCups ? plural(i.domesticCups, "copa nacional", "copas nacionales") : "",
    i.superCups ? plural(i.superCups, "supercopa nacional", "supercopas nacionales") : "", i.leagueRunnerUp ? plural(i.leagueRunnerUp, "subcampeonato de liga", "subcampeonatos de liga") : ""]);
  return { value: round1(logScale(points, p.pointsForTen)), rationale: { en: en || "No domestic honours recorded.", es: es || "Sin títulos nacionales registrados." }, inputs: { ...i, points } };
}

export function squadQuality(key: "club_squad" | "national_squad", i: { grades: number[]; best: { name: string; grade: number } | null }, params?: Params): GradeResult {
  const p = P(key, params);
  const top = [...i.grades].sort((a, b) => b - a).slice(0, p.players);
  if (top.length < 11) return none("Fewer than 11 graded players in the squad.", "Menos de 11 jugadores valorados en la plantilla.");
  const mean = top.reduce((a, b) => a + b, 0) / top.length;
  return {
    value: round1(mean),
    rationale: {
      en: `Average grade of the ${top.length} best players: ${mean.toFixed(1)}${i.best ? ` (best: ${i.best.name}, ${i.best.grade.toFixed(1)})` : ""}`,
      es: `Nota media de los ${top.length} mejores jugadores: ${mean.toFixed(1)}${i.best ? ` (mejor: ${i.best.name}, ${i.best.grade.toFixed(1)})` : ""}`,
    },
    inputs: { players: top.length, best: i.best },
  };
}

/** Quality of the players who have played for the club: how widely known its best past players are. */
export function clubLegends(i: { players: { name: string; languages: number }[] }, params?: Params): GradeResult {
  const p = P("club_legends", params);
  const top = [...i.players].sort((a, b) => b.languages - a.languages).slice(0, p.players);
  if (top.length < p.minPlayers) return none("Too few past players on record.", "Muy pocos jugadores históricos registrados.");
  const mean = top.reduce((a, x) => a + logScale(x.languages, p.languagesForTen), 0) / top.length;
  const names = top.slice(0, 5).map((x) => x.name).join(", ");
  return {
    value: round1(mean),
    rationale: {
      en: `Based on the ${top.length} best-known former players, including ${names}`,
      es: `A partir de los ${top.length} exjugadores más conocidos, entre ellos ${names}`,
    },
    inputs: { players: top.length, best: top.slice(0, 10) },
  };
}

const millions = (n: number, locale: string) => (n >= 1e6 ? `${(n / 1e6).toLocaleString(locale, { maximumFractionDigits: 1 })} million` : n.toLocaleString(locale));

/**
 * How big a club's following is, from every signal we hold: social media followers, Wikipedia readership,
 * crowds (average attendance where we have it, otherwise stadium capacity at a discount), how many language
 * editions cover the club, and shirt sales where a figure is on record. Missing signals drop out and the
 * rest are rescaled.
 */
export function clubFanbase(i: { social: number | null; pageviews: number | null; attendance: number | null; capacity: number | null; languages: number | null; shirtSales: number | null }, params?: Params): GradeResult {
  const p = P("club_fanbase", params);
  const crowd = i.attendance !== null ? clamp((10 * i.attendance) / p.attendanceForTen) : i.capacity !== null ? clamp((10 * i.capacity) / p.capacityForTen) * p.capacityDiscount : null;
  const parts = [
    { weight: p.socialWeight, score: i.social === null ? null : logScale(i.social / 1000, p.socialForTen / 1000) },
    { weight: p.pageviewsWeight, score: i.pageviews === null ? null : logScale(i.pageviews / 1000, p.pageviewsForTen / 1000) },
    { weight: p.attendanceWeight, score: crowd },
    { weight: p.languagesWeight, score: i.languages === null ? null : logScale(i.languages, p.languagesForTen) },
    { weight: p.shirtWeight, score: i.shirtSales === null ? null : logScale(i.shirtSales / 1000, p.shirtSalesForTen / 1000) },
  ].filter((x): x is { weight: number; score: number } => x.score !== null);
  if (parts.length === 0) return none("No audience data.", "Sin datos de audiencia.");
  const value = parts.reduce((a, x) => a + x.weight * x.score, 0) / parts.reduce((a, x) => a + x.weight, 0);
  return {
    value: round1(value),
    rationale: {
      en: list([i.social !== null ? `${millions(i.social, "en-GB")} social media followers` : "", i.attendance !== null ? `average attendance ${i.attendance.toLocaleString("en-GB")}` : i.capacity !== null ? `stadium capacity ${i.capacity.toLocaleString("en-GB")}` : "",
        i.pageviews !== null ? `${millions(i.pageviews, "en-GB")} Wikipedia page views in the last 12 months` : "", i.languages !== null ? `article in ${i.languages} languages` : "", i.shirtSales !== null ? `${millions(i.shirtSales, "en-GB")} shirts sold a year` : ""]),
      es: list([i.social !== null ? `${millions(i.social, "es-ES").replace("million", "millones")} de seguidores en redes sociales` : "", i.attendance !== null ? `asistencia media: ${i.attendance.toLocaleString("es-ES")}` : i.capacity !== null ? `aforo del estadio: ${i.capacity.toLocaleString("es-ES")}` : "",
        i.pageviews !== null ? `${millions(i.pageviews, "es-ES").replace("million", "millones")} de visitas en Wikipedia en los últimos 12 meses` : "", i.languages !== null ? `artículo en ${i.languages} idiomas` : "", i.shirtSales !== null ? `${millions(i.shirtSales, "es-ES").replace("million", "millones")} de camisetas vendidas al año` : ""]),
    },
    inputs: i,
  };
}

// ---------- national teams ----------
export const STAGE_SCORES: Record<string, number> = { "Winner": 10, "Runner-up": 8.5, "Third place": 7.5, "Fourth place": 7, "Semi-finals": 7, "Quarter-finals": 6, "Round of 16": 5, "Round of 32": 4, "Group stage": 3 };
const STAGE_ES: Record<string, string> = { "Winner": "campeón", "Runner-up": "subcampeón", "Third place": "tercer puesto", "Fourth place": "cuarto puesto", "Semi-finals": "semifinales", "Quarter-finals": "cuartos de final", "Round of 16": "octavos de final", "Round of 32": "dieciseisavos", "Group stage": "fase de grupos" };

export function nationalPerformance(i: { worldCup: { label: string; result: string | null }; continental: { name: string; nameEs: string; label: string; result: string } | null }, params?: Params): GradeResult {
  const p = P("national_performance", params);
  const wc = i.worldCup.result ? STAGE_SCORES[i.worldCup.result] ?? 3 : p.notQualified;
  const cont = i.continental ? STAGE_SCORES[i.continental.result] ?? 3 : null;
  const value = cont === null ? wc : p.worldCupWeight * wc + (1 - p.worldCupWeight) * cont;
  return {
    value: round1(value),
    rationale: {
      en: list([`World Cup ${i.worldCup.label}: ${i.worldCup.result ? i.worldCup.result.toLowerCase() : "did not qualify"}`, i.continental ? `${i.continental.name} ${i.continental.label}: ${i.continental.result.toLowerCase()}` : ""]),
      es: list([`Mundial ${i.worldCup.label}: ${i.worldCup.result ? STAGE_ES[i.worldCup.result] ?? i.worldCup.result : "no se clasificó"}`, i.continental ? `${i.continental.nameEs} ${i.continental.label}: ${STAGE_ES[i.continental.result] ?? i.continental.result}` : ""]),
    },
    inputs: i,
  };
}

/**
 * A national team's record across history. The World Cup dominates: a title is worth five continental titles,
 * and third and fourth places and simply qualifying count for something. The curve is a square root, so a long
 * list of continental titles cannot by itself match several World Cups.
 */
/** How much a continental title counts, by the depth of the confederation that awards it. */
export const CONFEDERATION_WEIGHT: Record<string, number> = { "european-championship": 1, "copa-america": 1, "africa-cup-of-nations": 0.5, "asian-cup": 0.4, "gold-cup": 0.25 };

export function nationalHistory(i: { worldCupTitles: number; worldCupFinals: number; worldCupThirds?: number; worldCupFourths?: number; worldCupAppearances?: number; continentalTitles: number; continentalFinals: number; /** Titles and lost finals after weighting by confederation. */ continentalTitlesWeighted?: number; continentalFinalsWeighted?: number; /** Nations League and Confederations Cup titles. */ minorTitles?: number }, params?: Params): GradeResult {
  const p = P("national_history", params);
  const thirds = i.worldCupThirds ?? 0, fourths = i.worldCupFourths ?? 0, apps = i.worldCupAppearances ?? 0;
  const points = p.worldCupTitle * i.worldCupTitles + p.worldCupFinal * i.worldCupFinals + p.worldCupThird * thirds + p.worldCupFourth * fourths + p.worldCupAppearance * apps + p.continentalTitle * (i.continentalTitlesWeighted ?? i.continentalTitles) + p.continentalFinal * (i.continentalFinalsWeighted ?? i.continentalFinals) + p.minorTitle * (i.minorTitles ?? 0);
  const en = list([i.worldCupTitles ? plural(i.worldCupTitles, "World Cup", "World Cups") : "", i.worldCupFinals ? plural(i.worldCupFinals, "lost World Cup final", "lost World Cup finals") : "", thirds + fourths ? plural(thirds + fourths, "other World Cup semi-final", "other World Cup semi-finals") : "", apps ? plural(apps, "World Cup played", "World Cups played") : "", i.continentalTitles ? plural(i.continentalTitles, "continental title", "continental titles") : "", i.continentalFinals ? plural(i.continentalFinals, "lost continental final", "lost continental finals") : ""]);
  const es = list([i.worldCupTitles ? plural(i.worldCupTitles, "Mundial", "Mundiales") : "", i.worldCupFinals ? plural(i.worldCupFinals, "final de Mundial perdida", "finales de Mundial perdidas") : "", thirds + fourths ? plural(thirds + fourths, "otra semifinal de Mundial", "otras semifinales de Mundial") : "", apps ? plural(apps, "Mundial disputado", "Mundiales disputados") : "", i.continentalTitles ? plural(i.continentalTitles, "título continental", "títulos continentales") : "", i.continentalFinals ? plural(i.continentalFinals, "final continental perdida", "finales continentales perdidas") : ""]);
  const minorEn = i.minorTitles ? plural(i.minorTitles, "Nations League or Confederations Cup title", "Nations League or Confederations Cup titles") : "";
  const minorEs = i.minorTitles ? plural(i.minorTitles, "título de Liga de Naciones o Copa Confederaciones", "títulos de Liga de Naciones o Copa Confederaciones") : "";
  return { value: round1(powerScale(points, p.pointsForTen, p.exponent)), rationale: { en: list([en, minorEn]) || "No major titles or finals.", es: list([es, minorEs]) || "Sin títulos ni finales importantes." }, inputs: { ...i, points } };
}

export function nationalFanbase(i: { languages: number | null }, params?: Params): GradeResult {
  const p = P("national_fanbase", params);
  if (i.languages === null) return none("No Wikipedia data.", "Sin datos de Wikipedia.");
  return { value: round1(logScale(i.languages, p.languagesForTen)), rationale: { en: `Wikipedia article in ${i.languages} languages`, es: `Artículo de Wikipedia en ${i.languages} idiomas` }, inputs: i };
}

// ---------- players ----------
export type SeasonLine = {
  label: string; apps: number; goals: number; assists: number | null; strength: number; seasonMax: number; current: boolean;
  /** How the player's club finished in its league that season, 0-10 (already scaled by league strength). */
  team: number | null;
  /** Goals the club conceded per league match that season. */
  conceded: number | null;
  /** True when we hold no individual figures for the player that season, only his club's record. */
  teamOnly?: boolean;
};

/**
 * One season of a player on the 0-10 scale.
 * Defenders and goalkeepers: how few goals their club conceded and how the club finished. Our sources record
 * appearances only for players who scored, so there is no fair individual measure for them.
 * Forwards and midfielders: goals and assists per match (a short run of matches is damped towards an ordinary
 * rate), how regularly they played, and how the club finished; a midfielder's grade leans more on the club.
 * A forward or midfielder with no figures for the season is graded on the club alone, at a discount.
 */
export function seasonScore(position: string | null, s: SeasonLine, params?: Params): number {
  const p = P("player_form", params);
  const team = s.team ?? p.neutralTeam * s.strength;
  if (position === "DF" || position === "GK") {
    const defence = s.conceded === null ? p.neutralTeam : clamp((10 * (p.concededForZero - s.conceded)) / (p.concededForZero - p.concededForTen));
    return clamp(p.defenceWeight * defence * s.strength + (1 - p.defenceWeight) * team);
  }
  if (s.teamOnly) return clamp(p.noStatsFactor * team);
  // An unknown position is scored like a midfielder.
  const bench = position === "FW" ? p.benchFW : p.benchMF;
  const outputWeight = position === "FW" ? p.outputFW : p.outputMF;
  const regularity = 10 * Math.min(1, s.apps / Math.max(1, p.regularityShare * s.seasonMax));
  const perMatch = (s.goals + p.assistWeight * (s.assists ?? 0) + p.priorMatches * p.priorRate * bench) / (s.apps + p.priorMatches);
  const output = 2 + 8 * Math.min(1, perMatch / bench);
  return clamp((outputWeight * output + p.regularityWeight * regularity) * s.strength + (1 - outputWeight - p.regularityWeight) * team);
}

/** How the player's club is doing, quoted when the player himself cannot be graded. */
function clubContext(seasons: SeasonLine[]): Rationale | null {
  const c = seasons.find((s) => s.teamOnly && s.conceded !== null);
  return c ? { en: `his club conceded ${c.conceded!.toFixed(2)} goals a match in ${c.label}`, es: `su club encajó ${c.conceded!.toFixed(2).replace(".", ",")} goles por partido en ${c.label}` } : null;
}

/**
 * Current performance is an individual measure, so it is only given where we hold individual evidence:
 * a forward's or midfielder's own goals and assists. Defenders and goalkeepers are not graded here, because our
 * sources record appearances only for players who scored; their club's record is quoted as context instead.
 */
export function playerForm(i: { clubName: string | null; position: string | null; seasons: SeasonLine[] }, params?: Params): GradeResult {
  const p = P("player_form", params);
  if (i.clubName === null) return none("Not in a current squad we cover.", "No figura en ninguna plantilla actual que cubramos.");
  const context = clubContext(i.seasons);
  if (i.position === "DF" || i.position === "GK") {
    return { value: null, inputs: { position: i.position, club: i.clubName, withheld: "no individual evidence for this position" }, rationale: {
      en: `Not graded individually: our sources hold no individual figures for defenders and goalkeepers${context ? `. For context, ${context.en}` : ""}.`,
      es: `Sin nota individual: nuestras fuentes no tienen cifras individuales de defensas y porteros${context ? `. Como contexto, ${context.es}` : ""}.` } };
  }
  const usable = i.seasons.filter((s) => !s.teamOnly && s.apps >= p.minApps).slice(0, 2);
  if (usable.length === 0) {
    return { value: null, inputs: { position: i.position, club: i.clubName, withheld: "too few matches with goals or assists on record" }, rationale: {
      en: `Not graded: fewer than ${p.minApps} matches with goals or assists on record this season and last${context ? `. For context, ${context.en}` : ""}.`,
      es: `Sin nota: menos de ${p.minApps} partidos con goles o asistencias registrados esta temporada y la anterior${context ? `. Como contexto, ${context.es}` : ""}.` } };
  }
  const parts = usable.map((s) => ({ s, weight: s.current ? p.currentWeight : p.previousWeight, score: seasonScore(i.position, s, params) }));
  const value = parts.reduce((a, x) => a + x.weight * x.score, 0) / parts.reduce((a, x) => a + x.weight, 0);
  const line = (s: SeasonLine, score: number, es: boolean) => es
    ? `${s.label}: ${s.goals} goles${s.assists !== null ? ` y ${s.assists} asistencias` : ""} en ${s.apps} partidos (${score.toFixed(1)})`
    : `${s.label}: ${s.goals} goals${s.assists !== null ? ` and ${s.assists} assists` : ""} in ${s.apps} matches (${score.toFixed(1)})`;
  return {
    value: round1(clamp(value)),
    rationale: { en: list(parts.map((x) => line(x.s, x.score, false))), es: list(parts.map((x) => line(x.s, x.score, true))) },
    inputs: { position: i.position, club: i.clubName, seasons: parts.map((x) => ({ ...x.s, score: round1(x.score) })) },
  };
}

/**
 * Observed peak: the best seasons we actually hold for the player, or a forward's career scoring rate.
 * Nothing is inferred from honours (they are graded on their own), so no evidence is counted twice; where
 * there is nothing to observe the category is left out and says so.
 */
export function playerPeak(i: { position: string | null; seasons: SeasonLine[]; careerApps: number; careerGoals: number; awards?: { ballonDor: number[]; goldenBall: number[]; century: boolean } }, params?: Params): GradeResult {
  const p = P("player_peak", params);
  const f = P("player_form", params);
  // The game's highest individual awards are direct evidence of a peak, for any position and any era.
  const a = i.awards;
  // Each further Ballon d'Or adds a little; winning both it and a World Cup Golden Ball adds a little more.
  const fromBallons = a && a.ballonDor.length ? p.oneBallonDor + p.perExtraBallonDor * (a.ballonDor.length - 1) + (a.goldenBall.length ? p.bothBonus : 0) : 0;
  const recognised = a ? Math.min(MAX_GRADE, Math.max(a.century ? p.century : 0, fromBallons, a.goldenBall.length ? p.goldenBall : 0)) : 0;
  if (a && recognised > 0) {
    const en = list([a.ballonDor.length ? `Ballon d'Or ${a.ballonDor.join(", ")}` : "", a.goldenBall.length ? `World Cup Golden Ball ${a.goldenBall.join(", ")}` : "", a.century ? "FIFA Player of the Century" : ""]);
    const es = list([a.ballonDor.length ? `Balón de Oro ${a.ballonDor.join(", ")}` : "", a.goldenBall.length ? `Balón de Oro del Mundial ${a.goldenBall.join(", ")}` : "", a.century ? "Jugador del Siglo de la FIFA" : ""]);
    return { value: round1(recognised), rationale: { en, es }, inputs: { basis: "awards", ...a } };
  }
  if (i.position === "DF" || i.position === "GK") return none("Not graded individually: our sources hold no individual figures for defenders and goalkeepers.", "Sin nota individual: nuestras fuentes no tienen cifras individuales de defensas y porteros.");
  const scored = i.seasons.filter((s) => !s.teamOnly && s.apps >= p.minApps).map((s) => ({ s, score: seasonScore(i.position, s) })).sort((a, b) => b.score - a.score).slice(0, p.seasons);
  const best = scored.length ? scored.reduce((a, x) => a + x.score, 0) / scored.length : null;
  const career = i.position === "FW" && i.careerApps >= p.careerMinApps ? p.careerFactor * (2 + 8 * Math.min(1, i.careerGoals / i.careerApps / (f.benchFW * 0.7))) : null;
  if (best === null && career === null) return none("No season on record with enough matches to observe a peak. Our season-by-season statistics begin in 2023/24.", "Ninguna temporada registrada con suficientes partidos para observar su mejor nivel. Nuestras estadísticas por temporada empiezan en 2023/24.");
  const useCareer = career !== null && (best === null || career > best);
  return {
    // Seasons and scoring rates alone go no higher than the cap: the very top of the scale is for players the game itself singled out.
    value: round1(Math.min(p.observedCap, clamp(useCareer ? career! : best!))),
    rationale: {
      en: useCareer ? `Career league scoring rate: ${i.careerGoals} goals in ${i.careerApps} matches` : `Best ${plural(scored.length, "season", "seasons")} on record: ${scored.map((x) => `${x.s.label} (${x.score.toFixed(1)})`).join(", ")}`,
      es: useCareer ? `Promedio goleador en liga: ${i.careerGoals} goles en ${i.careerApps} partidos` : `${scored.length === 1 ? "Mejor temporada registrada" : `Mejores ${scored.length} temporadas registradas`}: ${scored.map((x) => `${x.s.label} (${x.score.toFixed(1)})`).join(", ")}`,
    },
    inputs: { basis: useCareer ? "career rate" : "seasons", best: best === null ? null : round1(best), career: career === null ? null : round1(career), seasons: scored.map((x) => ({ label: x.s.label, score: round1(x.score) })) },
  };
}

/** Stand-in for a peak we hold no direct evidence of: a little under the player's honours grade and capped, so team trophies alone never outrank the game's highest individual awards. */
export function playerPeakEstimate(honours: number, params?: Params): GradeResult {
  const p = P("player_peak", params);
  const value = round1(Math.min(p.unobservedCap, honours * p.unobservedFactor));
  return {
    value,
    rationale: { en: `Not observed directly: no top individual award and no season statistics on record. Estimated from career honours (${honours.toFixed(1)} × ${p.unobservedFactor}, at most ${p.unobservedCap}).`, es: `Sin observación directa: ningún gran premio individual ni estadísticas por temporada registradas. Estimado a partir del palmarés (${honours.toFixed(1)} × ${p.unobservedFactor}, como máximo ${p.unobservedCap}).` },
    inputs: { basis: "estimate", honours },
  };
}

export type PrimeWin = { year: number; kind: "league" | "top" | "second" | "cup" | "world" | "worldCup" | "national" };

/**
 * The best stretch of consecutive years in a club's history or a manager's career: the trophies won in the
 * strongest window, scored on their own. It says how dominant the side was at its height, whatever came before or after.
 */
export function primeEra(key: "club_prime" | "manager_prime", wins: PrimeWin[], params?: Params): GradeResult {
  const p = P(key, params);
  const worth = (w: PrimeWin) => (w.kind === "league" ? p.leagueTitle : w.kind === "top" ? p.topContinental : w.kind === "second" ? p.secondContinental : w.kind === "cup" ? p.domesticCup : w.kind === "world" ? p.worldTitle : w.kind === "worldCup" ? p.worldCup ?? 0 : p.nationalTitle);
  if (wins.length === 0) return { value: 1, rationale: { en: "No trophies on record, so no prime era to measure.", es: "Sin títulos registrados, por lo que no hay una mejor etapa que medir." }, inputs: { points: 0 } };
  let best = { from: 0, points: -1, wins: [] as PrimeWin[] };
  for (const start of new Set(wins.map((w) => w.year))) {
    const inside = wins.filter((w) => w.year >= start && w.year < start + p.years);
    const points = inside.reduce((a, w) => a + worth(w), 0);
    if (points > best.points || (points === best.points && start > best.from)) best = { from: start, points, wins: inside };
  }
  const n = (kind: PrimeWin["kind"]) => best.wins.filter((w) => w.kind === kind).length;
  const to = Math.max(...best.wins.map((w) => w.year));
  const span = best.from === to ? String(to) : `${best.from}–${to}`;
  const en = list([n("worldCup") ? plural(n("worldCup"), "World Cup", "World Cups") : "", n("national") ? plural(n("national"), "continental title with a national team", "continental titles with a national team") : "", n("top") ? plural(n("top"), "top continental title", "top continental titles") : "", n("league") ? plural(n("league"), "league title", "league titles") : "", n("second") ? plural(n("second"), "other continental trophy", "other continental trophies") : "", n("cup") ? plural(n("cup"), "domestic cup", "domestic cups") : "", n("world") ? plural(n("world"), "world club title", "world club titles") : ""]);
  const es = list([n("worldCup") ? plural(n("worldCup"), "Mundial", "Mundiales") : "", n("national") ? plural(n("national"), "título continental con una selección", "títulos continentales con una selección") : "", n("top") ? plural(n("top"), "máximo título continental", "máximos títulos continentales") : "", n("league") ? plural(n("league"), "liga", "ligas") : "", n("second") ? plural(n("second"), "otro trofeo continental", "otros trofeos continentales") : "", n("cup") ? plural(n("cup"), "copa nacional", "copas nacionales") : "", n("world") ? plural(n("world"), "título mundial de clubes", "títulos mundiales de clubes") : ""]);
  return { value: round1(rootScale(best.points, p.pointsForTen)), rationale: { en: `Best ${p.years}-year stretch, ${span}: ${en}`, es: `Mejor etapa de ${p.years} años, ${span}: ${es}` }, inputs: { from: best.from, to, points: round1(best.points), league: n("league"), top: n("top"), second: n("second"), cup: n("cup"), world: n("world"), worldCup: n("worldCup"), national: n("national") } };
}

export function playerHonours(i: { clubApps: number; clubGoals: number; caps: number; intlGoals: number; leagueTitles: number; clTitles: number; elTitles: number; domesticCups: number; clubWorld: number; worldCups: number; continentalTitles: number; superCups?: number; /** Team trophies in competitions we hold no matches for. */ otherTrophies?: number; ballonsDor?: number; goldenBalls?: number; century?: boolean }, params?: Params): GradeResult {
  const p = P("player_honours", params);
  const trophies = p.leagueTitle * i.leagueTitles + p.clTitle * i.clTitles + p.elTitle * i.elTitles + p.domesticCup * i.domesticCups + p.clubWorld * i.clubWorld + p.worldCup * i.worldCups + p.continental * i.continentalTitles;
  const awards = p.ballonDor * (i.ballonsDor ?? 0) + p.goldenBall * (i.goldenBalls ?? 0) + (i.century ? p.century : 0);
  const points = trophies + p.superCup * (i.superCups ?? 0) + p.otherTrophy * (i.otherTrophies ?? 0) + awards + i.clubApps / p.appsPerPoint + i.clubGoals / p.goalsPerPoint + i.caps / p.capsPerPoint + i.intlGoals / p.intlGoalsPerPoint;
  // A player with nothing on record scores low rather than being left out, so a blank career cannot lift an overall grade.
  if (points === 0) return { value: 1, rationale: { en: "No honours or career totals on record.", es: "Sin títulos ni cifras de trayectoria registrados." }, inputs: { ...i, points: 0 } };
  const en = list([i.worldCups ? plural(i.worldCups, "World Cup", "World Cups") : "", i.continentalTitles ? plural(i.continentalTitles, "continental title with the national team", "continental titles with the national team") : "", i.clTitles ? plural(i.clTitles, "top continental club title (Champions League or Libertadores)", "top continental club titles (Champions League or Libertadores)") : "",
    i.leagueTitles ? plural(i.leagueTitles, "league title", "league titles") : "", i.elTitles ? plural(i.elTitles, "Europa League", "Europa Leagues") : "", i.domesticCups ? plural(i.domesticCups, "domestic cup", "domestic cups") : "", i.clubWorld ? plural(i.clubWorld, "world club title", "world club titles") : "", i.superCups ? plural(i.superCups, "super cup", "super cups") : "", i.otherTrophies ? plural(i.otherTrophies, "other trophy", "other trophies") : "", i.ballonsDor ? plural(i.ballonsDor, "Ballon d'Or", "Ballons d'Or") : "", i.goldenBalls ? plural(i.goldenBalls, "World Cup Golden Ball", "World Cup Golden Balls") : "", i.century ? "FIFA Player of the Century" : "",
    i.caps ? `${i.caps} caps, ${i.intlGoals} international goals` : "", `${i.clubApps} league appearances, ${i.clubGoals} goals`]);
  const es = list([i.worldCups ? plural(i.worldCups, "Mundial", "Mundiales") : "", i.continentalTitles ? plural(i.continentalTitles, "título continental con la selección", "títulos continentales con la selección") : "", i.clTitles ? plural(i.clTitles, "máximo título continental de clubes (Liga de Campeones o Libertadores)", "máximos títulos continentales de clubes (Liga de Campeones o Libertadores)") : "",
    i.leagueTitles ? plural(i.leagueTitles, "liga", "ligas") : "", i.elTitles ? plural(i.elTitles, "Liga Europa", "Ligas Europa") : "", i.domesticCups ? plural(i.domesticCups, "copa nacional", "copas nacionales") : "", i.clubWorld ? plural(i.clubWorld, "título mundial de clubes", "títulos mundiales de clubes") : "", i.superCups ? plural(i.superCups, "supercopa", "supercopas") : "", i.otherTrophies ? plural(i.otherTrophies, "trofeo más", "trofeos más") : "", i.ballonsDor ? plural(i.ballonsDor, "Balón de Oro", "Balones de Oro") : "", i.goldenBalls ? plural(i.goldenBalls, "Balón de Oro del Mundial", "Balones de Oro del Mundial") : "", i.century ? "Jugador del Siglo de la FIFA" : "",
    i.caps ? `${i.caps} internacionalidades, ${i.intlGoals} goles con la selección` : "", `${i.clubApps} partidos de liga, ${i.clubGoals} goles`]);
  return { value: round1(powerScale(points, p.pointsForTen, p.exponent)), rationale: { en, es }, inputs: { ...i, trophies: round1(trophies), points: round1(points) } };
}

export function playerLongevity(i: { apps: number; years: number | null }, params?: Params): GradeResult {
  const p = P("player_longevity", params);
  if (i.apps === 0 && i.years === null) return { value: 1, rationale: { en: "No senior career on record.", es: "Sin trayectoria profesional registrada." }, inputs: i };
  const years = i.years ?? 0;
  const value = 10 * (p.appsWeight * Math.min(1, i.apps / p.appsForFull) + (1 - p.appsWeight) * Math.min(1, years / p.yearsForFull));
  return { value: round1(clamp(value)), rationale: { en: `${i.apps} senior appearances (league and international) over ${plural(years, "year", "years")}`, es: `${i.apps} partidos como profesional (liga y selección) en ${plural(years, "año", "años")}` }, inputs: i };
}

/** Public profile: social media following, how often the Wikipedia article is read, and in how many languages it exists. */
export function popularity(key: "player_popularity" | "manager_popularity", i: { social: number | null; pageviews: number | null; languages: number | null }, params?: Params): GradeResult {
  const p = P(key, params);
  const parts = [
    { weight: p.socialWeight, score: i.social === null ? null : logScale(i.social / 1000, p.socialForTen / 1000) },
    { weight: p.pageviewsWeight, score: i.pageviews === null ? null : logScale(i.pageviews / 1000, p.pageviewsForTen / 1000) },
    { weight: 1 - p.socialWeight - p.pageviewsWeight, score: i.languages === null ? null : logScale(i.languages, p.languagesForTen) },
  ].filter((x): x is { weight: number; score: number } => x.score !== null);
  if (parts.length === 0) return none("No audience data.", "Sin datos de audiencia.");
  const value = parts.reduce((a, x) => a + x.weight * x.score, 0) / parts.reduce((a, x) => a + x.weight, 0);
  return {
    value: round1(value),
    rationale: {
      en: list([i.social !== null ? `${millions(i.social, "en-GB")} social media followers` : "", i.pageviews !== null ? `${millions(i.pageviews, "en-GB")} Wikipedia page views in the last 12 months` : "", i.languages !== null ? `article in ${i.languages} languages` : ""]),
      es: list([i.social !== null ? `${millions(i.social, "es-ES").replace("million", "millones")} de seguidores en redes sociales` : "", i.pageviews !== null ? `${millions(i.pageviews, "es-ES").replace("million", "millones")} de visitas en Wikipedia en los últimos 12 meses` : "", i.languages !== null ? `artículo en ${i.languages} idiomas` : ""]),
    },
    inputs: i,
  };
}

/** Points added to the current form of a young player to estimate a ceiling. */
export const AGE_BONUS: [maxAge: number, bonus: number][] = [[19, 2], [21, 1.5], [23, 1]];

/** Only young players have a potential grade; for everyone else the category is left out of the overall grade. */
export function playerPotential(i: { current: number | null; age: number | null }, params?: Params): GradeResult {
  const p = P("player_potential", params);
  if (i.age === null) return none("Needs a date of birth.", "Requiere fecha de nacimiento.");
  if (i.age > p.maxAge) return none(`Only graded for players aged ${p.maxAge} or under.`, `Solo se valora en jugadores de ${p.maxAge} años o menos.`);
  if (i.current === null) return none("Needs a current form grade.", "Requiere nota de forma actual.");
  const bonus = AGE_BONUS.find(([max]) => i.age! <= max)?.[1] ?? 0;
  return {
    value: round1(clamp(i.current + bonus)),
    rationale: { en: `Aged ${i.age}: current form ${i.current.toFixed(1)} plus ${bonus.toFixed(1)} for room to grow`, es: `${i.age} años: forma actual ${i.current.toFixed(1)} más ${bonus.toFixed(1)} por margen de mejora` },
    inputs: { ...i, bonus },
  };
}

// ---------- managers ----------
/** Points per match, judged both on its own and against what the same clubs averaged without this manager. */
export function managerResults(i: { played: number; won: number; drawn: number; lost: number; expectedPpg: number | null }, params?: Params): GradeResult {
  const p = P("manager_results", params);
  if (i.played < p.minMatches) return none(`Fewer than ${p.minMatches} matches in our data.`, `Menos de ${p.minMatches} partidos en nuestros datos.`);
  const ppg = (3 * i.won + i.drawn) / i.played;
  const absolute = clamp((10 * (ppg - p.ppgForZero)) / (p.ppgForTen - p.ppgForZero));
  const relative = i.expectedPpg === null ? null : clamp(5 + p.relativeSlope * (ppg - i.expectedPpg));
  const raw = relative === null ? absolute : (1 - p.relativeWeight) * absolute + p.relativeWeight * relative;
  const value = (i.played * raw + p.priorMatches * 5) / (i.played + p.priorMatches); // small samples pull towards 5
  const diff = i.expectedPpg === null ? null : ppg - i.expectedPpg;
  return {
    value: round1(value),
    rationale: {
      en: list([`${ppg.toFixed(2)} points per match over ${i.played} matches (${i.won} wins, ${i.drawn} draws, ${i.lost} defeats)`, diff !== null ? `${Math.abs(diff).toFixed(2)} ${diff >= 0 ? "above" : "below"} what the same clubs averaged in the years around` : ""]),
      es: list([`${ppg.toFixed(2).replace(".", ",")} puntos por partido en ${i.played} partidos (${i.won} victorias, ${i.drawn} empates, ${i.lost} derrotas)`, diff !== null ? `${Math.abs(diff).toFixed(2).replace(".", ",")} ${diff >= 0 ? "por encima" : "por debajo"} de la media de esos mismos clubes en los años cercanos` : ""]),
    },
    inputs: { ...i, ppg: Math.round(ppg * 100) / 100, absolute: round1(absolute), relative: relative === null ? null : round1(relative) },
  };
}

export function managerTrophies(i: { leagueTitles: number; clTitles: number; elTitles: number; domesticCups: number; clubWorld: number; worldCups: number; continentalTitles: number; /** Trophies in his honours list beyond the ones counted above (super cups, competitions we do not hold). */ otherTrophies?: number }, params?: Params): GradeResult {
  const p = P("manager_trophies", params);
  const points = p.leagueTitle * i.leagueTitles + p.clTitle * i.clTitles + p.elTitle * i.elTitles + p.domesticCup * i.domesticCups + p.clubWorld * i.clubWorld + p.worldCup * i.worldCups + p.continental * i.continentalTitles + p.otherTrophy * (i.otherTrophies ?? 0);
  const en = list([i.worldCups ? plural(i.worldCups, "World Cup", "World Cups") : "", i.continentalTitles ? plural(i.continentalTitles, "continental title with a national team", "continental titles with a national team") : "", i.clTitles ? plural(i.clTitles, "Champions League", "Champions Leagues") : "", i.leagueTitles ? plural(i.leagueTitles, "league title", "league titles") : "", i.elTitles ? plural(i.elTitles, "Europa League", "Europa Leagues") : "", i.domesticCups ? plural(i.domesticCups, "domestic cup", "domestic cups") : "", i.clubWorld ? plural(i.clubWorld, "world club title", "world club titles") : ""]);
  const es = list([i.worldCups ? plural(i.worldCups, "Mundial", "Mundiales") : "", i.continentalTitles ? plural(i.continentalTitles, "título continental con una selección", "títulos continentales con una selección") : "", i.clTitles ? plural(i.clTitles, "Liga de Campeones", "Ligas de Campeones") : "", i.leagueTitles ? plural(i.leagueTitles, "liga", "ligas") : "", i.elTitles ? plural(i.elTitles, "Liga Europa", "Ligas Europa") : "", i.domesticCups ? plural(i.domesticCups, "copa nacional", "copas nacionales") : "", i.clubWorld ? plural(i.clubWorld, "título mundial de clubes", "títulos mundiales de clubes") : ""]);
  const moreEn = i.otherTrophies ? plural(i.otherTrophies, "other trophy", "other trophies") : "", moreEs = i.otherTrophies ? plural(i.otherTrophies, "trofeo más", "trofeos más") : "";
  return { value: round1(rootScale(points, p.pointsForTen)), rationale: { en: list([en, moreEn]) || "No major trophies in the competitions we cover.", es: list([es, moreEs]) || "Sin títulos en las competiciones que cubrimos." }, inputs: { ...i, points } };
}

/** The manager's current job: points per match there, against what the club averaged in the five years before. */
export function managerCurrent(i: { teamName: string | null; played: number; won: number; drawn: number; lost: number; expectedPpg: number | null }, params?: Params): GradeResult {
  const p = P("manager_current", params);
  if (i.teamName === null) return none("Not currently in a job at a team we cover.", "No dirige actualmente a un equipo que cubramos.");
  if (i.played < p.minMatches) return none(`Fewer than ${p.minMatches} matches on record in the current job at ${i.teamName}.`, `Menos de ${p.minMatches} partidos registrados en su puesto actual en ${i.teamName}.`);
  const r = managerResults({ played: i.played, won: i.won, drawn: i.drawn, lost: i.lost, expectedPpg: i.expectedPpg }, { minMatches: p.minMatches });
  return { value: r.value, rationale: { en: `At ${i.teamName}: ${r.rationale.en}`, es: `En ${i.teamName}: ${r.rationale.es}` }, inputs: { ...i } };
}

/** Career win rate, weighted by the strength of the competitions, with credit for the number of matches. */
export function managerRecord(i: { played: number; won: number; strength: number; teams: number }, params?: Params): GradeResult {
  const p = P("manager_record", params);
  if (i.played < p.minMatches) return none(`Fewer than ${p.minMatches} matches in our data.`, `Menos de ${p.minMatches} partidos en nuestros datos.`);
  const pct = i.won / i.played;
  const rate = clamp((10 * (pct - p.winPctForZero)) / (p.winPctForTen - p.winPctForZero)) * i.strength;
  const volume = 10 * Math.min(1, i.played / p.matchesForFull);
  return {
    value: round1(clamp((1 - p.volumeShare) * rate + p.volumeShare * volume)),
    rationale: {
      en: `Won ${(100 * pct).toFixed(1)}% of ${i.played} matches with ${plural(i.teams, "team", "teams")} in our data`,
      es: `Ganó el ${(100 * pct).toFixed(1).replace(".", ",")} % de ${i.played} partidos con ${plural(i.teams, "equipo", "equipos")} en nuestros datos`,
    },
    inputs: { ...i, winPct: Math.round(pct * 1000) / 10, rate: round1(rate), volume: round1(volume) },
  };
}

/** Weighted average of the category grades that exist. Needs at least half of the total weight to be present. */
export function overall(parts: { name: Rationale; weight: number; value: number | null }[]): GradeResult {
  const total = parts.reduce((a, x) => a + x.weight, 0);
  const present = parts.filter((x) => x.value !== null && x.weight > 0);
  const weight = present.reduce((a, x) => a + x.weight, 0);
  if (total === 0 || weight < total / 2) return none("Not enough category grades to compute an overall grade.", "No hay suficientes notas por categoría para calcular la nota general.");
  const value = present.reduce((a, x) => a + x.value! * x.weight, 0) / weight;
  const describe = (lang: "en" | "es") => present.map((x) => `${x.name[lang]} ${x.value!.toFixed(1)} (${Math.round((100 * x.weight) / weight)}%)`).join(", ");
  return { value: round1(value), rationale: { en: `Weighted average: ${describe("en")}`, es: `Media ponderada: ${describe("es")}` }, inputs: { weightUsed: weight, weightTotal: total } };
}
