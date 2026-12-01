/**
 * Grade formulas. Every category in the grade_categories table names one of these by its formula_key.
 * Each formula takes plain numbers and returns a 0.0–10.0 value plus a short rationale in each language.
 * The same file feeds the public "How we grade" page, so the documentation cannot drift from the code.
 * A category's `params` column can override any number in DEFAULTS without a code change.
 */
export type Rationale = { en: string; es: string };
export type GradeResult = { value: number | null; rationale: Rationale; inputs: Record<string, unknown> };
type Params = Record<string, number>;

const clamp = (v: number) => Math.max(0, Math.min(10, v));
const round1 = (v: number) => Math.round(v * 10) / 10;
/** 0 at zero, 10 at `max`, rising quickly at first and slowly near the top. */
const logScale = (x: number, max: number) => clamp((10 * Math.log(1 + Math.max(0, x))) / Math.log(1 + max));
const none = (en: string, es: string): GradeResult => ({ value: null, rationale: { en, es }, inputs: {} });
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const ordinalEn = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
const list = (parts: string[]) => parts.filter(Boolean).join("; ");

export const DEFAULTS: Record<string, Params> = {
  club_performance: { seasons: 5, missingSeasonScore: 1, clTitleBonus: 0.5, clFinalBonus: 0.25, maxBonus: 1, yearsForBonus: 10 },
  club_history: { leagueTitle: 3, leagueRunnerUp: 1, clTitle: 6, clFinal: 2, elTitle: 2.5, elFinal: 1, domesticCup: 1, otherContinental: 1.5, worldTitle: 1.5, pointsForTen: 280 },
  club_squad: { players: 16 },
  club_legends: { players: 25, languagesForTen: 150, minPlayers: 5 },
  club_fanbase: { pageviewsWeight: 0.5, capacityWeight: 0.25, languagesWeight: 0.25, pageviewsForTen: 5500000, capacityForTen: 80000, languagesForTen: 160 },
  club_marketability: { languagesForTen: 160, reachWeight: 0.5, starWeight: 0.3, europeWeight: 0.2, clParticipation: 6, clTitle: 2, clFinal: 1 },
  national_performance: { worldCupWeight: 0.6, notQualified: 1.5 },
  national_history: { worldCupTitle: 10, worldCupFinal: 4, continentalTitle: 4, continentalFinal: 1.5, pointsForTen: 80 },
  national_squad: { players: 16 },
  national_fanbase: { languagesForTen: 120 },
  player_current: { levelWeight: 0.6, neutralOutput: 5, assistWeight: 0.7, minApps: 5, benchFW: 0.8, benchMF: 0.5, benchDF: 0.25, unprovenApps: 30, unprovenPenalty: 1 },
  player_career: { appsPerPoint: 40, goalsPerPoint: 20, capsPerPoint: 8, intlGoalsPerPoint: 5, leagueTitle: 2, clTitle: 4, worldCup: 6, continental: 3, pointsForTen: 120 },
  player_marketability: { languagesForTen: 150 },
  player_potential: { declineFrom: 30, declinePerYear: 0.3 },
  manager_results: { ppgForZero: 0.8, ppgForTen: 2.4, priorMatches: 20, minMatches: 10 },
  manager_trophies: { leagueTitle: 3, clTitle: 6, elTitle: 2.5, worldCup: 8, continental: 5, pointsForTen: 60 },
  manager_longevity: { careerYearsForFull: 25, tenureYearsForFull: 10, careerWeight: 0.6 },
  manager_development: { base: 3, perPlayer: 1.2, maxAge: 23, minApps: 20 },
};
const P = (key: string, params: Params = {}) => ({ ...DEFAULTS[key], ...params });

// ---------- clubs ----------
export function clubPerformance(i: { league: string; seasons: { label: string; position: number | null; teams: number; strength?: number; league?: string }[]; clTitles: number; clFinals: number }, params?: Params): GradeResult {
  const p = P("club_performance", params);
  const seasons = i.seasons.slice(0, p.seasons);
  if (seasons.every((s) => s.position === null)) return none("No top-flight season in the period graded.", "Sin temporadas en la máxima categoría en el periodo valorado.");
  const weights = seasons.map((_, idx) => p.seasons - idx);
  // A season's score is scaled by the strength of the league it was played in (1 for the strongest leagues).
  const scores = seasons.map((s) => (s.position === null ? p.missingSeasonScore : Math.max(p.missingSeasonScore, (10 - (9 * (s.position - 1)) / Math.max(1, s.teams - 1)) * (s.strength ?? 1))));
  const base = scores.reduce((sum, v, idx) => sum + v * weights[idx], 0) / weights.reduce((a, b) => a + b, 0);
  const bonus = Math.min(p.maxBonus, p.clTitleBonus * i.clTitles + p.clFinalBonus * i.clFinals);
  const other = (s: { league?: string }) => (s.league && s.league !== i.league ? ` (${s.league})` : "");
  const positionsEn = seasons.map((s) => (s.position === null ? "—" : `${ordinalEn(s.position)}${other(s)}`)).join(", ");
  const positionsEs = seasons.map((s) => (s.position === null ? "—" : `${s.position}.º${other(s)}`)).join(", ");
  return {
    value: round1(clamp(base + bonus)),
    rationale: {
      en: list([`${i.league} finishes, newest first: ${positionsEn}`, i.clTitles ? plural(i.clTitles, "Champions League title", "Champions League titles") + ` in the last ${p.yearsForBonus} years` : "", i.clFinals ? plural(i.clFinals, "lost final", "lost finals") : ""]),
      es: list([`Puestos en ${i.league}, del más reciente al más antiguo: ${positionsEs}`, i.clTitles ? plural(i.clTitles, "Liga de Campeones", "Ligas de Campeones") + ` en los últimos ${p.yearsForBonus} años` : "", i.clFinals ? plural(i.clFinals, "final perdida", "finales perdidas") : ""]),
    },
    inputs: { ...i, base: round1(base), bonus },
  };
}

/**
 * `clTitles` counts the top continental trophy (European Cup / Champions League, or Copa Libertadores);
 * `elTitles` the second one (UEFA Cup / Europa League, Cup Winners' Cup).
 */
export function clubHistory(i: {
  leagueTitles: number; leagueRunnerUp: number; clTitles: number; clFinals: number; elTitles: number; elFinals: number;
  domesticCups: number; otherContinental: number; worldTitles: number; topTrophyName?: Rationale;
}, params?: Params): GradeResult {
  const p = P("club_history", params);
  const points = p.leagueTitle * i.leagueTitles + p.leagueRunnerUp * i.leagueRunnerUp + p.clTitle * i.clTitles + p.clFinal * i.clFinals + p.elTitle * i.elTitles + p.elFinal * i.elFinals
    + p.domesticCup * i.domesticCups + p.otherContinental * i.otherContinental + p.worldTitle * i.worldTitles;
  const top = i.topTrophyName ?? { en: "European Cup / Champions League", es: "Copa de Europa / Liga de Campeones" };
  const en = list([
    i.leagueTitles ? plural(i.leagueTitles, "league title", "league titles") : "", i.clTitles ? `${i.clTitles} × ${top.en}` : "", i.clFinals ? plural(i.clFinals, "lost final", "lost finals") + " in it" : "",
    i.elTitles ? plural(i.elTitles, "second-tier European trophy", "second-tier European trophies") : "", i.domesticCups ? plural(i.domesticCups, "domestic cup", "domestic cups") : "",
    i.worldTitles ? plural(i.worldTitles, "Club World Cup", "Club World Cups") : "", i.leagueRunnerUp ? plural(i.leagueRunnerUp, "league runner-up finish", "league runner-up finishes") : "",
  ]);
  const es = list([
    i.leagueTitles ? plural(i.leagueTitles, "liga", "ligas") : "", i.clTitles ? `${i.clTitles} × ${top.es}` : "", i.clFinals ? plural(i.clFinals, "final perdida", "finales perdidas") + " en ella" : "",
    i.elTitles ? plural(i.elTitles, "título europeo de segundo nivel", "títulos europeos de segundo nivel") : "", i.domesticCups ? plural(i.domesticCups, "copa nacional", "copas nacionales") : "",
    i.worldTitles ? plural(i.worldTitles, "Mundial de Clubes", "Mundiales de Clubes") : "", i.leagueRunnerUp ? plural(i.leagueRunnerUp, "subcampeonato de liga", "subcampeonatos de liga") : "",
  ]);
  return { value: round1(logScale(points, p.pointsForTen)), rationale: { en: en || "No major honours recorded.", es: es || "Sin títulos importantes registrados." }, inputs: { ...i, points } };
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

export function clubFanbase(i: { pageviews: number | null; capacity: number | null; languages: number | null }, params?: Params): GradeResult {
  const p = P("club_fanbase", params);
  // Each signal that exists contributes with its weight; missing ones drop out and the rest are rescaled.
  const parts = [
    { weight: p.pageviewsWeight, score: i.pageviews === null ? null : logScale(i.pageviews / 1000, p.pageviewsForTen / 1000) },
    { weight: p.capacityWeight, score: i.capacity === null ? null : clamp((10 * i.capacity) / p.capacityForTen) },
    { weight: p.languagesWeight, score: i.languages === null ? null : logScale(i.languages, p.languagesForTen) },
  ].filter((x): x is { weight: number; score: number } => x.score !== null);
  if (parts.length === 0) return none("No audience data.", "Sin datos de audiencia.");
  const value = parts.reduce((a, x) => a + x.weight * x.score, 0) / parts.reduce((a, x) => a + x.weight, 0);
  const millions = (n: number, locale: string) => (n >= 1e6 ? `${(n / 1e6).toLocaleString(locale, { maximumFractionDigits: 1 })} million` : n.toLocaleString(locale));
  return {
    value: round1(value),
    rationale: {
      en: list([i.pageviews !== null ? `${millions(i.pageviews, "en-GB")} Wikipedia page views in the last 12 months` : "", i.languages !== null ? `article in ${i.languages} languages` : "", i.capacity !== null ? `stadium capacity ${i.capacity.toLocaleString("en-GB")}` : ""]),
      es: list([i.pageviews !== null ? `${millions(i.pageviews, "es-ES").replace("million", "millones")} de visitas en Wikipedia en los últimos 12 meses` : "", i.languages !== null ? `artículo en ${i.languages} idiomas` : "", i.capacity !== null ? `aforo del estadio: ${i.capacity.toLocaleString("es-ES")}` : ""]),
    },
    inputs: i,
  };
}

export function clubMarketability(i: { languages: number | null; inChampionsLeague: boolean; clTitles: number; clFinals: number; stars: { name: string; grade: number }[] }, params?: Params): GradeResult {
  const p = P("club_marketability", params);
  if (i.languages === null) return none("No Wikipedia data.", "Sin datos de Wikipedia.");
  const reach = logScale(i.languages, p.languagesForTen);
  const star = i.stars.length ? i.stars.reduce((a, s) => a + s.grade, 0) / i.stars.length : 0;
  const europe = clamp((i.inChampionsLeague ? p.clParticipation : 0) + p.clTitle * i.clTitles + p.clFinal * i.clFinals);
  const names = i.stars.map((s) => s.name).join(", ");
  return {
    value: round1(p.reachWeight * reach + p.starWeight * star + p.europeWeight * europe),
    rationale: {
      en: list([`Wikipedia article in ${i.languages} languages`, names ? `most marketable players: ${names}` : "", i.inChampionsLeague ? "in this season's Champions League" : "not in this season's Champions League"]),
      es: list([`Artículo de Wikipedia en ${i.languages} idiomas`, names ? `jugadores más mediáticos: ${names}` : "", i.inChampionsLeague ? "juega la Liga de Campeones esta temporada" : "no juega la Liga de Campeones esta temporada"]),
    },
    inputs: { ...i, reach: round1(reach), star: round1(star), europe: round1(europe) },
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

export function nationalHistory(i: { worldCupTitles: number; worldCupFinals: number; continentalTitles: number; continentalFinals: number }, params?: Params): GradeResult {
  const p = P("national_history", params);
  const points = p.worldCupTitle * i.worldCupTitles + p.worldCupFinal * i.worldCupFinals + p.continentalTitle * i.continentalTitles + p.continentalFinal * i.continentalFinals;
  const en = list([i.worldCupTitles ? plural(i.worldCupTitles, "World Cup", "World Cups") : "", i.worldCupFinals ? plural(i.worldCupFinals, "lost World Cup final", "lost World Cup finals") : "", i.continentalTitles ? plural(i.continentalTitles, "continental title", "continental titles") : "", i.continentalFinals ? plural(i.continentalFinals, "lost continental final", "lost continental finals") : ""]);
  const es = list([i.worldCupTitles ? plural(i.worldCupTitles, "Mundial", "Mundiales") : "", i.worldCupFinals ? plural(i.worldCupFinals, "final de Mundial perdida", "finales de Mundial perdidas") : "", i.continentalTitles ? plural(i.continentalTitles, "título continental", "títulos continentales") : "", i.continentalFinals ? plural(i.continentalFinals, "final continental perdida", "finales continentales perdidas") : ""]);
  return { value: round1(logScale(points, p.pointsForTen)), rationale: { en: en || "No major titles or finals.", es: es || "Sin títulos ni finales importantes." }, inputs: { ...i, points } };
}

export function nationalFanbase(i: { languages: number | null }, params?: Params): GradeResult {
  const p = P("national_fanbase", params);
  if (i.languages === null) return none("No Wikipedia data.", "Sin datos de Wikipedia.");
  return { value: round1(logScale(i.languages, p.languagesForTen)), rationale: { en: `Wikipedia article in ${i.languages} languages`, es: `Artículo de Wikipedia en ${i.languages} idiomas` }, inputs: i };
}

// ---------- players ----------
export function playerCurrent(i: { clubName: string | null; clubPerformance: number | null; position: string | null; apps: number | null; goals: number | null; assists: number | null; careerApps: number }, params?: Params): GradeResult {
  const p = P("player_current", params);
  if (i.clubName === null) return none("Not in a current squad we cover.", "No figura en ninguna plantilla actual que cubramos.");
  const level = i.clubPerformance ?? 5;
  let output = p.neutralOutput;
  const hasStats = i.apps !== null && i.apps >= p.minApps && i.goals !== null;
  if (hasStats) {
    const bench = i.position === "FW" ? p.benchFW : i.position === "MF" ? p.benchMF : p.benchDF;
    const perMatch = ((i.goals ?? 0) + p.assistWeight * (i.assists ?? 0)) / i.apps!;
    output = clamp(4 + 6 * Math.min(1, perMatch / bench));
  }
  const unproven = i.careerApps < p.unprovenApps;
  const value = clamp(p.levelWeight * level + (1 - p.levelWeight) * output - (unproven ? p.unprovenPenalty : 0));
  return {
    value: round1(value),
    rationale: {
      en: list([`Plays for ${i.clubName} (club performance ${level.toFixed(1)})`, hasStats ? `${i.goals} goals${i.assists !== null ? ` and ${i.assists} assists` : ""} in ${i.apps} matches this season` : "no scoring data this season, so output is rated neutral", unproven ? `fewer than ${p.unprovenApps} senior league appearances` : ""]),
      es: list([`Juega en ${i.clubName} (rendimiento del club: ${level.toFixed(1)})`, hasStats ? `${i.goals} goles${i.assists !== null ? ` y ${i.assists} asistencias` : ""} en ${i.apps} partidos esta temporada` : "sin datos de goles esta temporada, por lo que su producción se valora como neutra", unproven ? `menos de ${p.unprovenApps} partidos de liga como profesional` : ""]),
    },
    inputs: { ...i, level: round1(level), output: round1(output) },
  };
}

export function playerCareer(i: { clubApps: number; clubGoals: number; caps: number; intlGoals: number; leagueTitles: number; clTitles: number; worldCups: number; continentalTitles: number }, params?: Params): GradeResult {
  const p = P("player_career", params);
  const points = i.clubApps / p.appsPerPoint + i.clubGoals / p.goalsPerPoint + i.caps / p.capsPerPoint + i.intlGoals / p.intlGoalsPerPoint
    + p.leagueTitle * i.leagueTitles + p.clTitle * i.clTitles + p.worldCup * i.worldCups + p.continental * i.continentalTitles;
  if (points === 0) return none("No career data recorded.", "Sin datos de trayectoria registrados.");
  const en = list([`${i.clubApps} league appearances, ${i.clubGoals} goals`, i.caps ? `${i.caps} caps, ${i.intlGoals} international goals` : "", i.leagueTitles ? plural(i.leagueTitles, "league title", "league titles") : "", i.clTitles ? plural(i.clTitles, "Champions League", "Champions Leagues") : "", i.worldCups ? plural(i.worldCups, "World Cup", "World Cups") : "", i.continentalTitles ? plural(i.continentalTitles, "continental title", "continental titles") : ""]);
  const es = list([`${i.clubApps} partidos de liga, ${i.clubGoals} goles`, i.caps ? `${i.caps} internacionalidades, ${i.intlGoals} goles con la selección` : "", i.leagueTitles ? plural(i.leagueTitles, "liga", "ligas") : "", i.clTitles ? plural(i.clTitles, "Liga de Campeones", "Ligas de Campeones") : "", i.worldCups ? plural(i.worldCups, "Mundial", "Mundiales") : "", i.continentalTitles ? plural(i.continentalTitles, "título continental", "títulos continentales") : ""]);
  return { value: round1(logScale(points, p.pointsForTen)), rationale: { en, es }, inputs: { ...i, points: round1(points) } };
}

export function playerMarketability(i: { languages: number | null }, params?: Params): GradeResult {
  const p = P("player_marketability", params);
  if (i.languages === null) return none("No Wikipedia data.", "Sin datos de Wikipedia.");
  return { value: round1(logScale(i.languages, p.languagesForTen)), rationale: { en: `Wikipedia article in ${i.languages} languages`, es: `Artículo de Wikipedia en ${i.languages} idiomas` }, inputs: i };
}

/** Points added to (or taken from) the current grade to estimate a ceiling. */
export const AGE_BONUS: [maxAge: number, bonus: number][] = [[19, 2], [21, 1.5], [23, 1], [25, 0.5], [29, 0]];

export function playerPotential(i: { current: number | null; age: number | null }, params?: Params): GradeResult {
  const p = P("player_potential", params);
  if (i.current === null || i.age === null) return none("Needs a current performance grade and a date of birth.", "Requiere nota de rendimiento actual y fecha de nacimiento.");
  const bonus = AGE_BONUS.find(([max]) => i.age! <= max)?.[1] ?? -p.declinePerYear * (i.age - p.declineFrom + 1);
  return {
    value: round1(clamp(i.current + bonus)),
    rationale: {
      en: `Aged ${i.age}: current performance ${i.current.toFixed(1)} ${bonus >= 0 ? `plus ${bonus.toFixed(1)} for room to grow` : `minus ${Math.abs(bonus).toFixed(1)} for age`}`,
      es: `${i.age} años: rendimiento actual ${i.current.toFixed(1)} ${bonus >= 0 ? `más ${bonus.toFixed(1)} por margen de mejora` : `menos ${Math.abs(bonus).toFixed(1)} por edad`}`,
    },
    inputs: { ...i, bonus: round1(bonus) },
  };
}

// ---------- managers ----------
export function managerResults(i: { played: number; won: number; drawn: number; lost: number }, params?: Params): GradeResult {
  const p = P("manager_results", params);
  if (i.played < p.minMatches) return none(`Fewer than ${p.minMatches} league matches in our data.`, `Menos de ${p.minMatches} partidos de liga en nuestros datos.`);
  const ppg = (3 * i.won + i.drawn) / i.played;
  const raw = clamp((10 * (ppg - p.ppgForZero)) / (p.ppgForTen - p.ppgForZero));
  const value = (i.played * raw + p.priorMatches * 5) / (i.played + p.priorMatches); // small samples pull towards 5
  const pct = ((100 * i.won) / i.played).toFixed(1);
  return {
    value: round1(value),
    rationale: { en: `${i.won} wins, ${i.drawn} draws, ${i.lost} defeats in ${i.played} league matches (${pct}% won, ${ppg.toFixed(2)} points per match)`, es: `${i.won} victorias, ${i.drawn} empates y ${i.lost} derrotas en ${i.played} partidos de liga (${pct.replace(".", ",")} % de victorias, ${ppg.toFixed(2).replace(".", ",")} puntos por partido)` },
    inputs: { ...i, ppg: Math.round(ppg * 100) / 100 },
  };
}

export function managerTrophies(i: { leagueTitles: number; clTitles: number; elTitles: number; worldCups: number; continentalTitles: number }, params?: Params): GradeResult {
  const p = P("manager_trophies", params);
  const points = p.leagueTitle * i.leagueTitles + p.clTitle * i.clTitles + p.elTitle * i.elTitles + p.worldCup * i.worldCups + p.continental * i.continentalTitles;
  const en = list([i.leagueTitles ? plural(i.leagueTitles, "league title", "league titles") : "", i.clTitles ? plural(i.clTitles, "Champions League", "Champions Leagues") : "", i.elTitles ? plural(i.elTitles, "Europa League", "Europa Leagues") : "", i.worldCups ? plural(i.worldCups, "World Cup", "World Cups") : "", i.continentalTitles ? plural(i.continentalTitles, "continental title", "continental titles") : ""]);
  const es = list([i.leagueTitles ? plural(i.leagueTitles, "liga", "ligas") : "", i.clTitles ? plural(i.clTitles, "Liga de Campeones", "Ligas de Campeones") : "", i.elTitles ? plural(i.elTitles, "Liga Europa", "Ligas Europa") : "", i.worldCups ? plural(i.worldCups, "Mundial", "Mundiales") : "", i.continentalTitles ? plural(i.continentalTitles, "título continental", "títulos continentales") : ""]);
  return { value: round1(logScale(points, p.pointsForTen)), rationale: { en: en || "No major trophies in the competitions we cover.", es: es || "Sin títulos en las competiciones que cubrimos." }, inputs: { ...i, points } };
}

export function managerLongevity(i: { careerYears: number | null; longestTenureYears: number | null; longestTenureTeam: string | null }, params?: Params): GradeResult {
  const p = P("manager_longevity", params);
  if (i.careerYears === null) return none("No dated managerial spells recorded.", "Sin etapas como entrenador con fechas registradas.");
  const tenure = i.longestTenureYears ?? 0;
  const value = 10 * (p.careerWeight * Math.min(1, i.careerYears / p.careerYearsForFull) + (1 - p.careerWeight) * Math.min(1, tenure / p.tenureYearsForFull));
  return {
    value: round1(clamp(value)),
    rationale: { en: list([`${plural(i.careerYears, "year", "years")} in management`, i.longestTenureTeam ? `longest spell: ${plural(tenure, "year", "years")} at ${i.longestTenureTeam}` : ""]), es: list([`${plural(i.careerYears, "año", "años")} como entrenador`, i.longestTenureTeam ? `etapa más larga: ${plural(tenure, "año", "años")} en ${i.longestTenureTeam}` : ""]) },
    inputs: i,
  };
}

export function managerDevelopment(i: { teamName: string | null; youngRegulars: string[] }, params?: Params): GradeResult {
  const p = P("manager_development", params);
  if (i.teamName === null) return none("Not currently managing a club we cover.", "No dirige actualmente a un club que cubramos.");
  const n = i.youngRegulars.length;
  return {
    value: round1(clamp(p.base + p.perPlayer * n)),
    rationale: {
      en: n ? `${plural(n, "player", "players")} aged ${p.maxAge} or under with ${p.minApps}+ league appearances for ${i.teamName}: ${i.youngRegulars.slice(0, 5).join(", ")}` : `No players aged ${p.maxAge} or under with ${p.minApps}+ league appearances for ${i.teamName}`,
      es: n ? `${plural(n, "jugador", "jugadores")} de ${p.maxAge} años o menos con ${p.minApps} o más partidos de liga en ${i.teamName}: ${i.youngRegulars.slice(0, 5).join(", ")}` : `Ningún jugador de ${p.maxAge} años o menos con ${p.minApps} o más partidos de liga en ${i.teamName}`,
    },
    inputs: { ...i, count: n },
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
