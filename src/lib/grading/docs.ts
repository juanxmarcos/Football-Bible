import { AGE_BONUS, DEFAULTS, STAGE_SCORES } from "./formulas";

/**
 * Plain-language description of every formula, shown on the "How we grade" page.
 * Numbers are read from the same defaults the formulas use; a category's own parameters, if set
 * in the admin area, are listed on the page next to it.
 */
const d = DEFAULTS;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const stages = Object.entries(STAGE_SCORES).map(([k, v]) => `${k} ${v}`).join(", ");
const ages = AGE_BONUS.map(([max, bonus]) => `up to ${max}: +${bonus}`).join("; ");
const agesEs = AGE_BONUS.map(([max, bonus]) => `hasta ${max}: +${bonus}`).join("; ");

export const FORMULA_DOCS: Record<string, { en: string; es: string }> = {
  weighted_average: {
    en: "The weighted average of the category grades below, using the weights shown. If a category has no grade, the remaining weights are scaled up; if categories worth more than half the total weight are missing, no overall grade is given.",
    es: "La media ponderada de las notas por categoría, con los pesos indicados. Si una categoría no tiene nota, los demás pesos se reescalan; si faltan categorías que suman más de la mitad del peso total, no se da nota general.",
  },
  club_performance: {
    en: `League position in the last ${d.club_performance.seasons} seasons (the current one counts once 10 matches are played). Each season scores 10 for first place down to 1 for last, multiplied by the league's strength (1 for the five biggest leagues, 0.8 for the Primeira Liga, Eredivisie and Brasileirão, 0.6 for the English Championship); a season in a league we do not cover scores ${d.club_performance.missingSeasonScore}. Newer seasons weigh more (5, 4, 3, 2, 1). Add ${d.club_performance.clTitleBonus} per Champions League title and ${d.club_performance.clFinalBonus} per lost final in the last ${d.club_performance.yearsForBonus} years, up to ${d.club_performance.maxBonus}.`,
    es: `Puesto en liga en las últimas ${d.club_performance.seasons} temporadas (la actual cuenta a partir de 10 partidos). Cada temporada vale 10 para el primero y baja hasta 1 para el último, multiplicado por la fortaleza de la liga (1 para las cinco grandes, 0,8 para la Primeira Liga, la Eredivisie y el Brasileirão, 0,6 para la Championship inglesa); una temporada en una liga que no cubrimos vale ${d.club_performance.missingSeasonScore}. Las más recientes pesan más (5, 4, 3, 2, 1). Se suma ${d.club_performance.clTitleBonus} por cada Liga de Campeones y ${d.club_performance.clFinalBonus} por cada final perdida en los últimos ${d.club_performance.yearsForBonus} años, hasta ${d.club_performance.maxBonus}.`,
  },
  club_history: {
    en: `Points: ${d.club_history.leagueTitle} per top-division league title, ${d.club_history.leagueRunnerUp} per runner-up finish, ${d.club_history.clTitle} per top continental trophy (European Cup / Champions League or Copa Libertadores), ${d.club_history.clFinal} per lost final in it, ${d.club_history.elTitle} per second-tier European trophy (UEFA Cup / Europa League, Cup Winners' Cup), ${d.club_history.elFinal} per lost final, ${d.club_history.domesticCup} per domestic cup, ${d.club_history.otherContinental} per Conference League or Super Cup, ${d.club_history.worldTitle} per Club World Cup. Points are put on a logarithmic scale where ${d.club_history.pointsForTen} points is a 10, so early trophies count for more than later ones.`,
    es: `Puntos: ${d.club_history.leagueTitle} por liga de máxima categoría, ${d.club_history.leagueRunnerUp} por subcampeonato, ${d.club_history.clTitle} por el máximo título continental (Copa de Europa / Liga de Campeones o Copa Libertadores), ${d.club_history.clFinal} por final perdida en él, ${d.club_history.elTitle} por título europeo de segundo nivel (Copa de la UEFA / Liga Europa, Recopa), ${d.club_history.elFinal} por final perdida, ${d.club_history.domesticCup} por copa nacional, ${d.club_history.otherContinental} por Liga Conferencia o Supercopa, ${d.club_history.worldTitle} por Mundial de Clubes. Los puntos se pasan a una escala logarítmica en la que ${d.club_history.pointsForTen} puntos equivalen a un 10, de modo que los primeros títulos cuentan más que los posteriores.`,
  },
  club_squad: {
    en: `The average overall grade of the ${d.club_squad.players} best players in the current squad. Needs at least 11 graded players.`,
    es: `La nota general media de los ${d.club_squad.players} mejores jugadores de la plantilla actual. Requiere al menos 11 jugadores valorados.`,
  },
  club_legends: {
    en: `How widely known the club's best past players are. We take everyone Wikidata lists as having played for the club, leave out the current squad, and average the fame of the ${d.club_legends.players} best known, where fame is the number of Wikipedia language editions with an article on the player (logarithmic, ${d.club_legends.languagesForTen} is a 10). It favours players of the internet era, whose articles exist in more languages.`,
    es: `Lo conocidos que son los mejores jugadores históricos del club. Tomamos a todos los que Wikidata registra como exjugadores, dejamos fuera a la plantilla actual y promediamos la fama de los ${d.club_legends.players} más conocidos, entendida como el número de ediciones de Wikipedia con artículo sobre el jugador (logarítmico, ${d.club_legends.languagesForTen} equivale a un 10). Favorece a los jugadores de la era de internet, con artículos en más idiomas.`,
  },
  club_fanbase: {
    en: `${pct(d.club_fanbase.pageviewsWeight)} reader interest: page views of the club's English and Spanish Wikipedia articles over the last 12 months (logarithmic, ${(d.club_fanbase.pageviewsForTen / 1e6)} million is a 10). ${pct(d.club_fanbase.languagesWeight)} global spread: the number of Wikipedia language editions with an article on the club (${d.club_fanbase.languagesForTen} is a 10). ${pct(d.club_fanbase.capacityWeight)} match-going support: stadium capacity (${d.club_fanbase.capacityForTen.toLocaleString("en-GB")} seats is a 10). All three are open, public measures; none is a count of fans.`,
    es: `${pct(d.club_fanbase.pageviewsWeight)} interés de los lectores: visitas a los artículos del club en la Wikipedia en inglés y en español en los últimos 12 meses (logarítmico, ${(d.club_fanbase.pageviewsForTen / 1e6)} millones equivalen a un 10). ${pct(d.club_fanbase.languagesWeight)} alcance global: número de ediciones de Wikipedia con artículo sobre el club (${d.club_fanbase.languagesForTen} equivale a un 10). ${pct(d.club_fanbase.capacityWeight)} apoyo en el estadio: aforo (${d.club_fanbase.capacityForTen.toLocaleString("es-ES")} localidades equivalen a un 10). Son medidas públicas y abiertas; ninguna es un recuento de aficionados.`,
  },
  club_marketability: {
    en: `${pct(d.club_marketability.reachWeight)} global reach (Wikipedia language editions, logarithmic), ${pct(d.club_marketability.starWeight)} star power (average marketability of the club's three most marketable players) and ${pct(d.club_marketability.europeWeight)} European exposure (${d.club_marketability.clParticipation} for playing this season's Champions League, plus ${d.club_marketability.clTitle} per title and ${d.club_marketability.clFinal} per lost final in the last 10 years).`,
    es: `${pct(d.club_marketability.reachWeight)} alcance global (ediciones de Wikipedia, logarítmico), ${pct(d.club_marketability.starWeight)} estrellas (atractivo comercial medio de sus tres jugadores más mediáticos) y ${pct(d.club_marketability.europeWeight)} exposición europea (${d.club_marketability.clParticipation} por jugar la Liga de Campeones esta temporada, más ${d.club_marketability.clTitle} por título y ${d.club_marketability.clFinal} por final perdida en los últimos 10 años).`,
  },
  national_performance: {
    en: `Result at the latest World Cup (${pct(d.national_performance.worldCupWeight)}) and at the latest continental tournament we hold in full (${pct(1 - d.national_performance.worldCupWeight)}). Scores by stage reached: ${stages}. Not qualifying for the World Cup scores ${d.national_performance.notQualified}. Without continental data, the World Cup result counts alone.`,
    es: `Resultado en el último Mundial (${pct(d.national_performance.worldCupWeight)}) y en el último torneo continental del que tenemos datos completos (${pct(1 - d.national_performance.worldCupWeight)}). Puntuación por ronda alcanzada: campeón 10, subcampeón 8,5, tercero 7,5, cuarto o semifinales 7, cuartos 6, octavos 5, dieciseisavos 4, fase de grupos 3. No clasificarse para el Mundial vale ${d.national_performance.notQualified}. Sin datos continentales, cuenta solo el Mundial.`,
  },
  national_history: {
    en: `Points: ${d.national_history.worldCupTitle} per World Cup, ${d.national_history.worldCupFinal} per lost World Cup final, ${d.national_history.continentalTitle} per continental title (Euros, Copa América), ${d.national_history.continentalFinal} per lost continental final. Logarithmic scale where ${d.national_history.pointsForTen} points is a 10.`,
    es: `Puntos: ${d.national_history.worldCupTitle} por Mundial, ${d.national_history.worldCupFinal} por final de Mundial perdida, ${d.national_history.continentalTitle} por título continental (Eurocopa, Copa América), ${d.national_history.continentalFinal} por final continental perdida. Escala logarítmica en la que ${d.national_history.pointsForTen} puntos equivalen a un 10.`,
  },
  national_squad: {
    en: `The average overall grade of the ${d.national_squad.players} best players in the squad at the latest World Cup. Needs at least 11 graded players.`,
    es: `La nota general media de los ${d.national_squad.players} mejores jugadores de la convocatoria del último Mundial. Requiere al menos 11 jugadores valorados.`,
  },
  national_fanbase: {
    en: `The number of Wikipedia language editions with an article on the team, on a logarithmic scale where ${d.national_fanbase.languagesForTen} is a 10.`,
    es: `El número de ediciones de Wikipedia con artículo sobre la selección, en una escala logarítmica en la que ${d.national_fanbase.languagesForTen} equivale a un 10.`,
  },
  player_current: {
    en: `${pct(d.player_current.levelWeight)} the level the player competes at (his club's Performance grade) and ${pct(1 - d.player_current.levelWeight)} his output this season: goals plus ${d.player_current.assistWeight} per assist, per match, against a benchmark for his position (forwards ${d.player_current.benchFW}, midfielders ${d.player_current.benchMF}, defenders and goalkeepers ${d.player_current.benchDF}), scaled from 4 to 10. Our source lists only each competition's top 100 scorers, so players outside it get a neutral ${d.player_current.neutralOutput} for output. Players with fewer than ${d.player_current.unprovenApps} senior league appearances lose ${d.player_current.unprovenPenalty} point.`,
    es: `${pct(d.player_current.levelWeight)} el nivel al que compite el jugador (la nota de Rendimiento de su club) y ${pct(1 - d.player_current.levelWeight)} su producción esta temporada: goles más ${d.player_current.assistWeight} por asistencia, por partido, frente a una referencia según su posición (delanteros ${d.player_current.benchFW}, centrocampistas ${d.player_current.benchMF}, defensas y porteros ${d.player_current.benchDF}), en una escala de 4 a 10. Nuestra fuente solo lista los 100 máximos goleadores de cada competición, así que el resto recibe un ${d.player_current.neutralOutput} neutro en producción. Quienes tienen menos de ${d.player_current.unprovenApps} partidos de liga como profesionales pierden ${d.player_current.unprovenPenalty} punto.`,
  },
  player_career: {
    en: `Points: 1 per ${d.player_career.appsPerPoint} league appearances, 1 per ${d.player_career.goalsPerPoint} league goals, 1 per ${d.player_career.capsPerPoint} caps, 1 per ${d.player_career.intlGoalsPerPoint} international goals, ${d.player_career.leagueTitle} per league title and ${d.player_career.clTitle} per Champions League won by his club while he was there, ${d.player_career.worldCup} per World Cup and ${d.player_career.continental} per continental title won by his national team during his international career. Logarithmic scale where ${d.player_career.pointsForTen} points is a 10.`,
    es: `Puntos: 1 por cada ${d.player_career.appsPerPoint} partidos de liga, 1 por cada ${d.player_career.goalsPerPoint} goles de liga, 1 por cada ${d.player_career.capsPerPoint} internacionalidades, 1 por cada ${d.player_career.intlGoalsPerPoint} goles con la selección, ${d.player_career.leagueTitle} por liga y ${d.player_career.clTitle} por Liga de Campeones ganadas por su club mientras estaba en él, ${d.player_career.worldCup} por Mundial y ${d.player_career.continental} por título continental ganados por su selección durante su etapa internacional. Escala logarítmica en la que ${d.player_career.pointsForTen} puntos equivalen a un 10.`,
  },
  player_marketability: {
    en: `The number of Wikipedia language editions with an article on the player, on a logarithmic scale where ${d.player_marketability.languagesForTen} is a 10. It is an open measure of how widely known a player is, not of commercial income.`,
    es: `El número de ediciones de Wikipedia con artículo sobre el jugador, en una escala logarítmica en la que ${d.player_marketability.languagesForTen} equivale a un 10. Es una medida abierta de lo conocido que es un jugador, no de sus ingresos comerciales.`,
  },
  player_potential: {
    en: `The Current performance grade plus an allowance for age (${ages}; ages 26 to 29: 0). From ${d.player_potential.declineFrom}, ${d.player_potential.declinePerYear} is taken off per year.`,
    es: `La nota de Rendimiento actual más un margen por edad (${agesEs}; de 26 a 29 años: 0). A partir de los ${d.player_potential.declineFrom}, se resta ${d.player_potential.declinePerYear} por año.`,
  },
  manager_results: {
    en: `Points per match (3 for a win, 1 for a draw) across every league and Champions League match in our database played during the manager's spells: ${d.manager_results.ppgForZero} points per match is a 0 and ${d.manager_results.ppgForTen} is a 10. Small samples are pulled towards 5 (as if ${d.manager_results.priorMatches} average matches were added). Needs at least ${d.manager_results.minMatches} matches. Our match data starts in 2010/11 at the earliest.`,
    es: `Puntos por partido (3 por victoria, 1 por empate) en todos los partidos de liga y de Liga de Campeones de nuestra base de datos disputados durante sus etapas: ${d.manager_results.ppgForZero} puntos por partido es un 0 y ${d.manager_results.ppgForTen} un 10. Las muestras pequeñas se acercan a 5 (como si se añadieran ${d.manager_results.priorMatches} partidos promedio). Requiere al menos ${d.manager_results.minMatches} partidos. Nuestros datos de partidos empiezan como pronto en 2010/11.`,
  },
  manager_trophies: {
    en: `Points for titles won by a team while he managed it: ${d.manager_trophies.leagueTitle} per league, ${d.manager_trophies.clTitle} per Champions League, ${d.manager_trophies.elTitle} per Europa League, ${d.manager_trophies.worldCup} per World Cup, ${d.manager_trophies.continental} per continental title. Logarithmic scale where ${d.manager_trophies.pointsForTen} points is a 10. Domestic cups and leagues outside our coverage are not counted.`,
    es: `Puntos por títulos ganados por un equipo mientras lo dirigía: ${d.manager_trophies.leagueTitle} por liga, ${d.manager_trophies.clTitle} por Liga de Campeones, ${d.manager_trophies.elTitle} por Liga Europa, ${d.manager_trophies.worldCup} por Mundial, ${d.manager_trophies.continental} por título continental. Escala logarítmica en la que ${d.manager_trophies.pointsForTen} puntos equivalen a un 10. No se cuentan las copas nacionales ni las ligas que no cubrimos.`,
  },
  manager_longevity: {
    en: `${pct(d.manager_longevity.careerWeight)} years since his first managerial job (${d.manager_longevity.careerYearsForFull} years is full marks) and ${pct(1 - d.manager_longevity.careerWeight)} his longest single spell (${d.manager_longevity.tenureYearsForFull} years is full marks).`,
    es: `${pct(d.manager_longevity.careerWeight)} años desde su primer banquillo (${d.manager_longevity.careerYearsForFull} años dan la nota máxima) y ${pct(1 - d.manager_longevity.careerWeight)} su etapa más larga en un mismo equipo (${d.manager_longevity.tenureYearsForFull} años dan la nota máxima).`,
  },
  manager_development: {
    en: `A simple proxy: starting from ${d.manager_development.base}, add ${d.manager_development.perPlayer} for each player aged ${d.manager_development.maxAge} or under in his current club's squad who already has ${d.manager_development.minApps} or more league appearances for that club. It does not yet look at earlier clubs.`,
    es: `Una aproximación sencilla: partiendo de ${d.manager_development.base}, se suma ${d.manager_development.perPlayer} por cada jugador de ${d.manager_development.maxAge} años o menos de la plantilla de su club actual que ya suma ${d.manager_development.minApps} o más partidos de liga con ese club. Aún no tiene en cuenta clubes anteriores.`,
  },
};
