# Decisions log

Newest first. One entry per decision: what, why, date.

## 2026-11-26 — Designated drivers (MVP feature 7)
A driver offers seats; riders claim one (or the driver adds them). "Leaving soon" asks
riders to tap "I'm in the car" (driver can mark them in). Nobody left behind: 10 minutes
after "Leaving soon" the server tells the driver and the night about anyone not in the car;
driving off without someone needs an explicit choice and tells them and the night.
"Start driving" puts the driver and riders into heading home ("Riding with Maya") with the
driver's ETA, reusing the existing ETA ladder. Tables session_drivers / session_riders
(RLS: people in the night), deleted when the night ends. Built DB first, app second.
## 2026-11-26 — Activity tab
One place for what needs you (invites, join requests for nights you host, friend
requests) and what happened in nights you're in (SOS, replies, check-ins, heading home).
Built from existing data: your own rows in `notifications` (RLS: recipient only), which
are deleted when the night ends, so Activity never becomes a history. No schema change.
Unread badge is remembered on the phone only. Tabs: Home · Friends · SOS · Activity ·
Profile (SOS centered). Invites and friend requests moved off Home to a one-line link.

## 2026-11-26 — Emergency contacts switched off (hidden, not deleted)
Texting isn't set up (demo inbox only; real texts need Twilio + A2P 10DLC), so the
feature can't do its job. Hidden in the app behind `Features.emergencyContacts`; on the
server the three texting triggers are disabled and adding/resending contacts is revoked
(`20261126020000_hide_emergency_contacts.sql`). Data kept so it can come back. SOS push
to the night is unchanged, and inbound STOP is still honored.

## 2026-11-26 — Check-in interval: 15 minutes to 2 hours
Was 45-60 minutes. A host or co-host picks from a scroll wheel, 5-minute steps; default
stays 45. Escalation is timed from each due time (+5 louder, +10 the night is told), so
short intervals escalate the same way. Enforced in the database (constraint + RPC).
Changing the interval restarts running timers right away (so "Check in by" matches),
except for anyone already late: their escalation keeps going.

## 2026-11-20 — Heading home with an ETA; slim location bar
Requested by the user (beyond the MVP list, approved 2026-11-20):
- **"I'm heading home" no longer leaves the night.** Pick Walking / Uber / Lyft / "Someone's
  driving me", then about when (an estimate from where you are to your saved Home, or 15/30/45/60
  min). The night gets "Clay is heading home · Walking · home by about 11:40 PM". Walking opens
  Apple Maps walking directions (unified Maps URL on iOS 18.4+, the older Map Links format
  before); Uber/Lyft open with Home prefilled. You keep sharing (if you were) until **I'm home**,
  which tells the night and leaves it. "Leave this night" is still there for leaving without it.
- **Server-side ladder like check-ins:** "Home yet?" to you at the ETA; the night is told 15
  minutes later if you haven't tapped I'm home. Check-in reminders pause while heading home.
  Only the time is shared; nothing about where home is.
- **Slim location bar** instead of the big cards while sharing (night screen and Home): it still
  shows who can see you and keeps Stop one tap away, as CLAUDE.md requires. Fully removing them
  was considered and declined for that reason.

## 2026-11-19 — Ride links home (M9)
- **Uber** (checked in developer.uber.com/docs/deep-linking): app link
  `uber://?action=setPickup&pickup=my_location&dropoff[latitude]=…&dropoff[longitude]=…&dropoff[nickname]=…`;
  web fallback `https://m.uber.com/looking?drop[0]=<JSON {latitude, longitude, addressLine1}>`.
  Uber's examples include a `client_id`; we don't have one (no Uber developer account), so
  the web fallback needs a device check.
- **Lyft**: `https://lyft.com/ride?id=lyft&destination[latitude]=…&destination[longitude]=…`
  (opens the app if installed, else ride.lyft.com). **Not verified against live docs**:
  developer.lyft.com didn't resolve and archives were unreachable on 2026-11-19; the format
  is from the search-indexed copy of Lyft's "Universal Links" page. Confirm on a device.
- **Expo Go workaround:** `canOpenURL` needs `LSApplicationQueriesSchemes`, which Expo Go
  doesn't have, so the app tries the Uber app link and falls back to the web link if that
  fails. The schemes are in `app.config.ts` for the real build.
- **Saved Home** lives in its own table (`home_places`), not `profiles`, because friends can
  read profiles. Only you can read it; deleted with your account. Links carry only Home's
  coordinates and name (plus your current spot as pickup, if location is already allowed).

## 2026-11-18 — Emergency contacts with a demo inbox (no Twilio yet)
Twilio trials can't text US phones without an upgraded, registered (A2P 10DLC) number, so
texting starts in **demo mode**:
- Every text goes into `sms_messages`. In `demo` mode (`private.config.sms_mode`) it's
  "delivered" to an in-app **demo inbox**, and the inbox can simulate the contact's reply
  (YES / STOP / START / HELP) through `private.handle_inbound_sms`, the same handler the
  Twilio webhook will call. In `twilio` mode texts are queued for a sender and demo replies
  are refused, so nobody can fake consent.
- **Consent:** contacts get SOS texts only after YES. **STOP** opts that number out for every
  user immediately (and drops queued texts); START opts back in but each person must get a
  new YES. YES confirms the most recent request to that number.
- **SOS texts** go to confirmed contacts with a per-contact tracking link (32-char random
  token, expires after 24 h, no location once the SOS ends). Follow-up text on resolve /
  false alarm / close. Missed check-ins text contacts only if the user turns it on.
- `public.tracking_info(token)` (no sign-in) is what the link shows; the M7 web page will
  call it. For now the link is `safetyapp://track/<token>` and opens in the app.
- The product name for texts lives in `private.config.app_name` (database layer).
- **To switch to Twilio later:** upgrade + register a number (Sole Proprietor 10DLC or
  toll-free), add an Edge Function sender for `queued` texts and a signed inbound webhook
  that calls `handle_inbound_sms`, set `sms_mode = 'twilio'`. Consent wording and 10DLC
  registration need legal review first.

## 2026-11-17 — SOS to the night out (M6 step 1)
- **Server owns delivery.** `send_sos` takes an id made by the phone, so retries on bad signal
  never create or send a second SOS; one open SOS per person per night. Pushes go out right
  away (`private.push_now()` inside the call), with the every-minute job as the retry.
- **Cancel window is on the phone.** Hold 2 s, then 5 s to cancel; nothing is sent to the
  server before that, so a cancelled SOS provably sends nothing.
- **Location:** pressing SOS shares your location with that night even if you weren't sharing
  (that's what an SOS is for). It's stored on the SOS and deleted when it's resolved, closed,
  or the night ends. Lock-screen text never includes it.
- **Replies** ("On my way", "Calling them", "Called 911") are visible to the night and pushed to
  everyone. **Resolve** ("I'm safe" / "False alarm") by the sender or a host/co-host sends a
  follow-up to everyone.
- **Leaving / night ending closes an open SOS** without a follow-up; the app asks you to resolve
  it first.
- **Not yet:** SMS fallback and emergency-contact texts (need Twilio, M5); tracking page (M7);
  locked-phone triggers (need the paid Apple account, M8; demo uses an in-app button).
- **App (step 2):** the SOS is saved on the phone before the first send attempt and retried with
  the same id (backoff 2-30 s, and on launch / back in the foreground). It's sent with the last
  known position right away, then updated with a fresh fix every 30 s while the app is open.
  Demo workarounds for locked-phone triggers: `docs/demo-workarounds.md`.

## 2026-11-16 — Test demo: push through Expo's push service, sent from Postgres
For now the app is a **test demo** on Expo Go, without the paid Apple account. Features
blocked by that account get an Expo Go workaround, with the real-build path written down.
- **Push:** phones register an Expo push token (`push_tokens`). Every minute pg_cron runs
  `private.send_pushes()`, which POSTs the check-in outbox to Expo's push service with
  `pg_net`, then reads the answers on the next run (ok = delivered, `DeviceNotRegistered`
  deletes the token, other failures retry up to 3 times, alerts older than 30 minutes are
  dropped). Expo Go on iPhone receives these through Expo's own Apple credentials.
- **Why not an Edge Function calling APNs:** direct APNs needs our own Apple key (paid account).
  Sending from Postgres needs no deploy step or secrets for the demo; the whole path ships
  with `db push`. Move to an Edge Function when SMS (Twilio) lands, if it simplifies things.
- **Real build later:** upload an APNs key to Expo (EAS credentials). Same tokens, same sender.
  Expo Go likely lacks the Time Sensitive entitlement, so alerts there may not break through
  Focus; a real build fixes that.
- **No duplicate reminders:** the phone still schedules its own reminders (they work with no
  signal), so it registers with `local_reminders = true` and the server pushes it only alerts
  about other people. Escalation itself stays server-side.
- **Known gap:** a request that times out but was actually delivered can be retried once, so
  a duplicate alert is possible (never a missing one). Expo receipts (checked ~15 min later)
  aren't read yet.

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
Briefly renamed to Phylax in the app on 2026-11-24 (UI redesign); back to Homeward on
2026-11-26. Server texts (`app_settings.app_name`) stayed Homeward throughout.

## 2026-11-06 — Backend: Supabase
Postgres + Row Level Security fits the "access control lives in the database" rule.

## OPEN — Bundle ID org prefix
Placeholder `com.ORG.safetyapp`. Must be set before the first TestFlight build; permanent after release.
