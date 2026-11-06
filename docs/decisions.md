# Decisions log

Newest first. One entry per decision: what, why, date.

## 2026-11-06 — Critical Alerts deferred; use normal (Time Sensitive) alerts
Critical Alerts need a special Apple entitlement with an uncertain approval process. MVP uses
high-priority push with the Time Sensitive interruption level, plus SMS fallback for SOS.
Revisit after launch. The cost: alerts can be silenced by mute or Do Not Disturb, so the SMS
fallback is what covers that case.

## 2026-11-06 — App framework: React Native + Expo (SDK 58)
Developer is on Windows with no Mac; SwiftUI needs Xcode (macOS only). Expo + EAS Build
builds iOS in the cloud. Locked-phone SOS features will be small native
Swift modules inside the Expo app (M8). Same language (TypeScript) as the backend.
Android becomes easier later but stays out of MVP scope.

## 2026-11-06 — Launch campus: LSU, multi-campus data model
Campuses live in the `campuses` table (seeded by migration). LSU Police non-emergency
number 225-578-3231 verified on lsu.edu the same day. LSU also offers Safe Transport
(Tiger Patrol) on the same number and via the LSU Shield app.

## 2026-11-06 — Working name: Homeward
Name is expected to change. Only `APP_NAME` (server) and the app display-name setting
hold it. Permanent identifiers use the neutral `safetyapp`. Trademark check pending.

## 2026-11-06 — Backend: Supabase
Postgres + Row Level Security fits the "access control lives in the database" rule.

## OPEN — Bundle ID org prefix
Placeholder `com.ORG.safetyapp`. Must be set before the first TestFlight build; permanent after release.
