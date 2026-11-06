# Features

One folder per MVP feature: `groups`, `plans`, `checkins`, `location`, `sos`, `rides`.
Screens (routes) stay in `src/app/`; they import from these folders.
Networking will go behind an interface (`src/services/`, added in M1) so it can be mocked in tests.
