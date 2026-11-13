# Decisions log

Newest first. One entry per decision: what, why, date.

## 2026-11-13 — Nights out replace crews
Standing crews felt redundant. Now you create a night out and invite people to it:
- The creator is **host**; the host can make **co-hosts**. Hosts/co-hosts end or cancel the
  night, remove people, and approve invites. If the host leaves, the longest-standing co-host
  (then member) takes over. Up to 10 people; one live night per person.
- Everyone in a night has a **personal invite code**. A host's or co-host's code joins
  directly; a member's code creates a join request the host must approve. People who were
  removed always need approval to come back.
- **Friends:** you can send a request to someone you've been in a night with; they accept.
  Friends can be invited in the app. Invites from members wait for host approval, then the
  friend accepts. A declined friend request looks pending to the sender and never re-notifies.
- Location visibility is unchanged in spirit: only people in the same live night see shared
  locations. Removed people and people who were only invited see none.
- Old crew data (test only) was deleted in the migration.

## 2026-11-13 — Password sign-in, with the emailed code as fallback
Email + password is the default sign-in. New accounts are still created with the emailed
6-digit code (works in Expo Go; no confirmation links), then choose a password before using
the app. "Email me a code" stays as the fallback and the forgot-password path (sign in with a
code, then change the password in Settings). Minimum 8 characters, enforced by Supabase Auth
(`minimum_password_length` locally; set the same in the hosted project's Auth settings).
Whether a password is set is a `user_metadata.has_password` flag used only to decide whether to
show the "Create a password" screen.

## 2026-11-13 — Who can see a shared location
A location point is readable only by people who have **joined** the active session (not every
group member), and only while the sharer's state is `sharing`. Group members who stayed home
see who's out and who paused, but not where anyone is. Only the latest point per person is
stored; it is deleted on pause, off, leaving the session or group, account deletion, and when
the session ends. Points older than the stored one are ignored; points over 15 minutes old or
from the future are rejected. Check-in escalation (M4) will send last known location to the
group from the server, which doesn't depend on this read rule.

## 2026-11-11 — Defer the Apple Developer account; develop with Expo Go
The $99/yr Apple Developer Program is postponed to save cost. Day-to-day testing runs on a
physical iPhone through Expo Go (free). Expo Go can't do background location, custom native
modules (M8), or dependable push, so the account must be bought before M4 device testing
(and is required for TestFlight/App Store). Consequence for M1: Sign in with Apple waits for
the paid account; start with an auth method that works in Expo Go.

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
