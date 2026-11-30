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
They need `SUPABASE_SECRET_KEY` in `.env.local`. Add `-- --dry-run` to write the rows to
`data/out/` instead of the database.

```bash
npm run import:countries -- --dry-run
```

Sources: [Wikidata](https://www.wikidata.org/wiki/Wikidata:Licensing) and
[openfootball](https://github.com/openfootball/football.json), both public domain (CC0).
No crests, logos or player photos are used.

## Secrets

`.env.local` is git-ignored. The secret key is used only by scripts and must never be given a
`NEXT_PUBLIC_` name.
