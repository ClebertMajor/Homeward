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
```

Copy `.env.example` to `.env` for secrets. Never commit `.env`.

## App (Expo / React Native)

Run from `/app`. Works on Windows; iOS builds happen in the cloud via EAS.

```
cd app
npm install
npx expo start          # dev server
npm run typecheck
npx expo lint
```
