# safetyapp (working name: Homeward)

Night-out safety app for college students. Launching at LSU.
Start with [CLAUDE.md](CLAUDE.md), then [docs/MILESTONES.md](docs/MILESTONES.md) and [docs/decisions.md](docs/decisions.md).

## Backend (Supabase)

Requires Node 22+ and Docker Desktop (running).

```
npm install
npm run db:start     # local Supabase
npm run db:reset     # apply migrations + seed
npm run db:test      # RLS / schema tests
npm run db:types     # regenerate app/src/services/database.types.ts after a migration
npm run db:push      # apply migrations to the HOSTED project
```

Supabase CLI v3 targets the **local** database by default. Commands meant for the hosted
project need `--remote` (`npm run db:push` includes it). One-time setup:
`npx supabase login` and `npx supabase link --project-ref <ref>`.

Copy `.env.example` to `.env` for secrets. Never commit `.env`.

## App (Expo / React Native)

Run from `/app`. Works on Windows; iOS builds happen in the cloud via EAS.
Create `app/.env` with the public Supabase values only (they ship inside the app; never put
the service_role key here):

```
EXPO_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

```
cd app
npm install
npx expo start --go     # open in Expo Go on your iPhone (add --tunnel on campus Wi-Fi)
npm run typecheck
npx expo lint
```

Restart `expo start` after changing `app/.env`.
