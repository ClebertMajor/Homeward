# Features

One folder per MVP feature: `nights` (invites, roles), `plans` (times), `auth`, `checkins`, `location`, `sos`, `rides`.
Screens (routes) stay in `src/app/`; they import from these folders.
Networking will go behind an interface (`src/services/`, added in M1) so it can be mocked in tests.
