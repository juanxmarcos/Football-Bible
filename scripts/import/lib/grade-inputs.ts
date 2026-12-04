/**
 * Which imports change facts that grades are computed from.
 *
 * An import updates the public facts at once; grades change only when `npm run grades` publishes a new run.
 * Between the two, a page can show a fact (a trophy count, a season's champion) that the grade beside it
 * has not yet taken in. This map says where that can happen, most visible first, so the import can say so
 * and `npm run check:freshness` can fail until grades catch up.
 */
export const GRADE_INPUTS: Record<string, { facts: string; grades: string }> = {
  // Shown side by side with the grade on the same page: a disagreement is visible to any reader.
  honours: { facts: "trophy lists and career totals of players and managers", grades: "player honours and prime estimate; manager trophies and prime" },
  winners: { facts: "champions and runners-up of each season", grades: "club history, Europe and prime; national team honours; player and manager titles" },
  verified: { facts: "winners and awards checked against the organisers' records", grades: "every honours-based part; player prime (individual awards)" },
  rolls: { facts: "rolls of honour read from Wikipedia", grades: "club and national team honours" },
  squads: { facts: "tournament squad lists", grades: "which players a World Cup or continental title is credited to" },
  participations: { facts: "tournament results of national teams", grades: "national team honours" },
  // Current-season facts: the table moves every matchday, the current-strength grades with the next run.
  "current-season": { facts: "this season's tables, results and scorers", grades: "club current strength; player current performance; manager results" },
  "football-data": { facts: "league tables, results and scorers", grades: "club current strength; player current performance; manager results and record" },
  uefa: { facts: "European results", grades: "club Europe and current strength; manager record" },
  // History and careers: totals on profiles, and the matches behind manager records.
  history: { facts: "league seasons and results back to each league's first season", grades: "club history; manager record" },
  "open-archive": { facts: "tournament and cup matches from the open archives", grades: "manager record (club matches); goal tallies behind player prime" },
  "tournament-archive": { facts: "World Cup matches and goals", grades: "national team honours; goal tallies behind player prime" },
  national: { facts: "national team tournaments", grades: "national team honours" },
  people: { facts: "careers, positions and birth dates", grades: "player longevity and scoring rate; manager spells" },
  retired: { facts: "retired players and their careers", grades: "player longevity and scoring rate" },
  "managers-history": { facts: "managerial spells", grades: "manager results, record and trophies (by spell dates)" },
  "fix-spells": { facts: "corrected managerial spell dates", grades: "manager results, record and trophies" },
  "clean-manager-roles": { facts: "who is a head coach", grades: "who gets a manager grade" },
  "relink-people": { facts: "which record a career belongs to", grades: "any grade of the merged people" },
  alumni: { facts: "notable former players of each club", grades: "club legends" },
  // Popularity is its own published measure and never enters a football grade.
  social: { facts: "social media following", grades: "popularity only" },
  pageviews: { facts: "Wikipedia readership", grades: "popularity only" },
  metrics: { facts: "attendance, valuation and similar club figures", grades: "popularity only" },
  "club-figures": { facts: "club figures", grades: "popularity only" },
};
/** Jobs that change nothing a grade reads: images, names, countries, league definitions. */
export const NOT_GRADE_INPUTS = ["aliases", "banner-copies", "banners", "countries", "crest-copies", "images", "leagues", "photo-copies", "stadium-images", "grades"];
