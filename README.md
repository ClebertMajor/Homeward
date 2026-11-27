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

### Hosted project: one-time dashboard setup

These live in the Supabase dashboard, not in migrations. Don't use `supabase config push`
for them: it would also overwrite hosted settings (like the Site URL) with the local
values in `supabase/config.toml`.

**Sign-in emails must send a code, not a link.** The app signs people in with a 6-digit
email code (`signInWithOtp` + `verifyOtp`). Supabase's default emails send a link instead,
which points at the Site URL (`localhost`) and opens an invalid page on a phone.

In the dashboard: **Authentication → Emails**, edit **both** templates. **Confirm signup**
is sent to new emails, and **Magic link** to existing accounts. Subject:
`Your Homeward code`. Body:

```html
<h2>Your Homeward code</h2>
<p>Enter this code in the app: <strong>{{ .Token }}</strong></p>
<p>If you didn't ask for it, you can ignore this email.</p>
```

Keep `{{ .Token }}` exactly as written; Supabase fills in the code.

**Email limits.** Supabase's built-in email service only sends a few emails per hour, so
creating several accounts in a row can stop codes from arriving. For demos and testing,
create accounts in **Authentication → Users → Add user** (email + password, **Auto
confirm** on), then use **sign in with password** in the app and finish the profile setup.
For real users, connect your own email provider under **Authentication → Emails → SMTP
settings**.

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
