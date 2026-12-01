# Football Bible

Football reference and ratings site: clubs, national teams, players, managers and competitions,
each graded from 0 to 10. English and Spanish.

The site name lives in [`site.config.ts`](site.config.ts). Change it there and it changes everywhere.

## Stack

- Next.js (App Router, TypeScript), deployed on Vercel
- Supabase (Postgres) with row level security
- Tailwind CSS

## Run locally

Requires Node 22 or later.

```bash
npm install
```

```bash
cp .env.example .env.local
```

Fill in `.env.local` (values are in the Supabase dashboard under Project Settings > API keys), then:

```bash
npm run dev
```

Open http://localhost:3000. You are redirected to `/en` or `/es` based on your browser language.

## Database

- `supabase/migrations/` — schema, in order. Public tables are readable by everyone and writable
  only by users listed in `admins`.
- `supabase/seed.sql` — competitions, current seasons, grade categories, weights and labels.
  Safe to run more than once.

Clubs and national teams share the `teams` table (`kind` = `club` or `national`); players and
managers share `people`. Each league season or tournament edition is one row in `seasons`, so new
leagues, seasons and editions are added as rows, not schema changes.

## Data imports

Scripts in `scripts/import/` are repeatable: every job upserts, so running it again refreshes data.
They need `SUPABASE_SECRET_KEY` in `.env.local`. Add `-- --dry-run` to write rows to `data/out/`
instead of the database (countries job only).

| Command | What it loads | Source |
|---|---|---|
| `npm run import:countries` | Countries with English and Spanish names | Wikidata |
| `npm run import:leagues` | Clubs, stadiums, seasons, matches; standings are computed from results | openfootball + Wikidata |
| `npm run import:winners` | Every season of each league with its champion | Wikidata |
| `npm run import:uefa` | Champions League current season; all Champions League and Europa League finals | football-data.org API + Wikidata |
| `npm run import:national` | National teams; World Cup 2026 and Euro 2024 in full; winners of every World Cup, Euro and Copa América | football-data.org API + Wikidata |
| `npm run import:people` | Current squads, coaches and scorers; career history | football-data.org API + Wikidata |
| `npm run import:fd` | Eleven club competitions over the seasons the free tier serves: clubs, matches, official tables, scorers. `-- --current` refreshes only the season in progress | football-data.org API |
| `npm run import:history` | Winners and finalists of domestic cups, other international club competitions and more national team tournaments | Wikidata |
| `npm run import:archive` | Every World Cup from 1930 and the Euros openfootball holds: matches, goalscorers, group tables, finishing stage | openfootball |
| `npm run import:current` | Current season of each league: fixtures, results, official table | football-data.org API |
| `npm run import:images` | Crests and competition logos (links); player photos with author and licence | football-data.org API + Wikimedia Commons |
| `npm run import:photo-copies` | Small copies of player photos in Supabase storage, so pages do not depend on Wikimedia's servers | Wikimedia Commons |
| `npm run import:stadium-images` | Stadium photos used as page banners, copied to storage with credit | Wikimedia Commons |
| `npm run import:alumni` | Best-known former players of each club (grade input and club page list) | Wikidata |
| `npm run import:pageviews` | Wikipedia page views over 12 months (grade input); slow by design | Wikimedia |
| `npm run import:metrics` | Wikipedia language counts for teams (a grade input) | Wikidata |
| `npm run grades` | Recomputes every grade; manual overrides are kept | computed |
| `npm run import:all` | All of the above, in order | |

`import:leagues` accepts `-- --league=serie-a` and `-- --from=2025` to refresh only part of the data.

Hand-maintained files in `data/mappings/`:

- `team-names.json` — results-source club name to Wikidata id. New names are matched automatically;
  if one cannot be matched the import stops and names it. Find the id with
  `npm run import:find-club -- Q38 lazio` (country Wikidata id, text) and add it to the file.
- `points-deductions.json` — points removed by league rulings, which results alone cannot show.

Grades: formulas live in `src/lib/grading/formulas.ts` and are documented on the site's "How we grade"
page from the same file. Categories, weights, per-formula parameters and labels are rows in the
`grade_categories` and `grade_labels` tables, so they change without a code change. Run `npm run grades`
after every import.

Known limits of the free sources:

- openfootball is updated by volunteers and can lag weeks behind, so the current season comes from
  football-data.org instead. Run `npm run import:current` on a schedule (daily is enough) to keep it fresh.
  Their terms require the footer credit "Football data provided by the Football-Data.org API" and one
  API key per website.
- Current squads, coaches and this season's top 100 scorers per competition come from football-data.org.
  Career history (clubs, appearances, goals, caps) comes from Wikidata, which volunteers update, so
  career totals can lag. About 5% of players have no Wikidata match and show no career history.
- Europa League fixtures for the current season are not available from any free source; that
  competition lists finals only (from 2009/10; earlier UEFA Cup finals are not yet imported).
- Copa América has champions only (no match data from a free source), and runners-up for only four editions.
- England's pre-1992 champions (First Division) are listed under the Premier League, so the country has one league history.
- Full results start in 2010/11 (England, Germany), 2012/13 (Spain), 2013/14 (Italy), 2014/15 (France).
  Earlier seasons list only the champion.
- Clubs level on points are ordered by goal difference, then goals scored; leagues that use
  head-to-head results first can differ.

Sources: [Wikidata](https://www.wikidata.org/wiki/Wikidata:Licensing) and
[openfootball](https://github.com/openfootball/football.json), both public domain (CC0).
Crests and competition logos are trademarks of their owners, shown via links supplied by football-data.org;
`images` in `site.config.ts` switches crests, logos or photos off site-wide. Player photos are free-licensed
files from Wikimedia Commons, credited on each person's page. Country flags come from
[flag-icons](https://github.com/lipis/flag-icons) (MIT licence), copied into `public/flags`.

## Admin

`/admin` is for the site owner only (Supabase Auth, email and password).

- First run: open `/admin/login`, choose "Create the admin account", confirm the email Supabase sends,
  sign in, and enter the one-time setup code. That account becomes the only admin; the code stops working.
- Find an entity to override any grade with your own value and reasoning (shown on the site as "Manual",
  never touched by a recompute), or to correct its facts (edited fields are locked against imports).
- Categories and weights, formula parameters and labels are edited there too.
- Market value is entered per player with its source, link and date.

## Deploying

The site runs on Vercel. Set these environment variables in the Vercel project: `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SITE_URL` (the public address, no trailing slash) and
`REVALIDATE_SECRET`. Import scripts run outside Vercel and need the secret keys in their own environment.

The site is installable as an app (web manifest and icons are included).

## Secrets

`.env.local` is git-ignored. The secret key is used only by scripts and must never be given a
`NEXT_PUBLIC_` name.
