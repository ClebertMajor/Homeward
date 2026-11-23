# MILESTONES.md

Milestone plan for the MVP described in `CLAUDE.md`. Each milestone ends in something testable.
Order is driven by dependencies: SOS is the most important feature, but it needs nights out (with invites), sessions,
location, push, and confirmed contacts to exist first.

Legend: **[server]** backend/edge function, **[ios]** app, **[web]** tracking page, **[device]** must be verified on a physical iPhone.

---

## M0 — Foundations and long-lead items

Goal: resolve open decisions and start everything with external wait times.

- [x] Decided: working name **Homeward**, min iOS **18.0**, launch campus **LSU** (multi-campus-ready)
- [x] Backend: Supabase
- [x] App framework: React Native + Expo (SDK 58), EAS cloud builds (no Mac needed)
- [ ] Remaining decision: bundle ID org prefix (placeholder `com.ORG.safetyapp`)
- [x] Create repo with layout from `CLAUDE.md` (`/app`, `/supabase`, `/docs`), `.gitignore`, `.env.example` (includes `APP_NAME`)
- [x] Expo app in `/app`: iOS-only, min iOS 18.0, name in `app.config.ts`, `AppInfo.displayName`, feature folders
- [x] Expo account + EAS project linked (`@claymajor/safetyapp`), `eas.json` build profiles, expo-dev-client
- [x] App runs on a physical iPhone via Expo Go (`npx expo start --go`; no Apple Developer account needed)
- [ ] First development build installed on a physical iPhone (deferred: needs paid Apple Developer account, buy before M4 device testing)
- [x] `campuses` table + LSU seed migration (LSUPD 225-578-3231 verified on lsu.edu)
- [ ] Trademark / App Store name availability check for "Homeward" (flag for lawyer)
- [x] Supabase local + migrations workflow, `supabase test db` passing locally and in CI
- [x] Hosted Supabase project (free tier; used for Expo Go testing)
- [x] CI: DB/RLS tests, app typecheck + lint
- [ ] CI: edge function tests (when the first function lands in M4)
- [x] Sentry wired up for the app (with PII scrubbing for location / phone numbers / emails / tracking tokens) (2026-11-23)
- [ ] Sentry for edge functions (when the first function lands)
- [ ] **Long-lead (start now):**
  - [ ] Twilio account, **A2P 10DLC brand + campaign registration** (or toll-free verification) — flag for legal review
  - [ ] Legal review list: TCPA consent flow, data retention, privacy policy, 18+ age gate, terms

- [ ] **Deferred (buy before M4 device testing):** Apple Developer account ($99/yr) and APNs key (Critical Alerts deferred to post-MVP). Needed for push, background location, dev builds, TestFlight, App Store.

**Exit criteria:** app runs on a physical iPhone via Expo Go, Supabase runs locally, SMS registration submitted.

---

## M1 — Accounts and Groups ✅ (done 2026-11-11)

- [x] **[server]** Auth: email one-time code (Sign in with Apple deferred until the paid Apple account), `profiles` table, 18+ age gate at signup (birth date checked server-side, not stored)
- [x] **[server]** `groups`, `group_members` (roles: owner/admin/member), `group_invites` (8-char codes, 7-day expiry, revocable); 10-member cap
- [x] **[server]** RLS on all tables + tests ("non-member cannot read group", "member cannot change roles", etc.)
- [x] **[server]** Leave group (instant, ownership hand-off), delete account + all user data
- [x] **[ios]** Onboarding, create/join group via invite code, member list, roles, leave group, delete account
- [x] **[ios]** Accessibility baseline: Dynamic Type, VoiceOver labels, large tap targets
- [x] **[ios]** Email + password sign-in (code stays as fallback / forgot password) — added 2026-11-13
- [ ] **Later:** Sign in with Apple; tappable invite links (need a dev build); transactional email provider on own domain (Gmail SMTP is dev-only)

> Crews were replaced by night-out invites and friends on 2026-11-13 (see M1.5 and `docs/decisions.md`).

**Exit criteria:** two test accounts can form a group, one can leave, one can delete their account; RLS tests pass. **Met** (verified on a physical iPhone via Expo Go).

---

## M1.5 — Nights out instead of crews (redesign, 2026-11-13)

- [x] **[server]** Remove crews; night-out host + co-hosts; one live night per person; 10-person cap
- [x] **[server]** Personal invite codes (host/co-host code joins directly; member code needs host approval; removed people need approval to return)
- [x] **[server]** In-app invites to friends (members' invites need host approval, then the friend accepts)
- [x] **[server]** Friends: request people you've been out with; mutual accept; quiet declines
- [x] **[server]** RLS + tests: removed/declined people lose access, invitees see nothing until approved
- [x] **[ios]** Home = your nights + invites + requests; create night; invite (code + friends); approve requests; friends list (+ people you've been out with)
- [x] Hosted DB push right after the app PR merges (`npm run db:push`)

**Exit criteria:** host creates a night, a friend joins by code, a member's invite is approved by the host, two people become friends; RLS tests pass.

---

## M2 — Plans and Sessions ✅ (done 2026-11-13)

- [x] **[server]** `plans` (where, when, who) → starting a plan creates a `session`
- [x] **[server]** Session lifecycle state machine (scheduled → active → ended) with unit tests
- [x] **[server]** Session end hook that later milestones attach cleanup to (location deletion, timer cancellation)
- [x] **[server]** RLS tests ("user cannot read another group's plans")
- [x] **[ios]** Create plan, join session, see who's in, end session

**Exit criteria:** a group can create a plan, start a session, and end it; lifecycle tests pass. **Met** (verified on a physical iPhone via Expo Go).

---

## M3 — Location Sharing

- [x] **[server]** `session_locations` table; only active participants of the session can read points from members who opted in (RLS + tests)
- [x] **[server]** Delete all session location rows when the session ends; no history retained (also on pause, off, leave session/group, account deletion)
- [x] **[server]** Sharing state per participant (off / sharing / paused, visible to the group) and one-call "stop sharing with everyone"
- [x] **[ios]** Permission flow: "While Using" first, with a plain-language explanation before the system prompt
- [ ] **[ios]** "Always" permission at session start + background updates (needs a dev build; Expo Go can't run background location)
- [x] **[ios]** Opt-in per session, pause (visible to group), one-tap "stop sharing with everyone" (home banner + Settings; sign-out also stops)
- [x] **[ios]** "Who can see you" always visible; MapKit view of the night's people (react-native-maps, Apple Maps)
- [x] **[ios]** Adaptive updates: every 30s while sharing, none outside a session; 60s and lower accuracy in Low Power Mode (foreground only for now)
- [x] Logging audit: no precise location in logs/analytics (no console logging in the app; Sentry events scrubbed on the phone, 2026-11-23)

**Exit criteria:** location visible only to opted-in members, disappears on session end, rows deleted.
**[device]** background location, app killed, Low Power Mode, battery impact over a 4-hour session.

---

## M4 — Push and Check-ins with Server-side Escalation

- [x] **[server]** Push sending, server-side (high-priority, Time Sensitive): test demo goes through Expo's push service from Postgres (pg_cron + pg_net), works in Expo Go; real build adds our APNs key to Expo (2026-11-16)
- [x] **[server]** Device token registration and cleanup (sign-out, dead tokens, account deletion, 5 phones max)
- [x] **[server]** Check-in scheduler running server-side (pg_cron every minute, `private.process_check_ins`) — never phone-driven
- [x] **[server]** Defaults: 45 min interval (host/co-host can set 45–60), 5 min grace, one 15-min snooze per night; per-person opt-out visible to the night
- [x] **[server]** Escalation ladder: reminder at due → louder at +5 min → night out told at +10 min (app shows live shared location); "they're OK" when they check in; alerts queued in `notifications` outbox
- [x] **[server]** Tests for escalation timing; idempotency (retries don't double-notify)
- [x] **[ios]** "I'm OK" + countdown, snooze, opt-out, interval (host/co-host), statuses, missed-check-in banner with "Show on map"
- [x] **[ios]** Local reminder notifications at due and +5 min (work in Expo Go with the app closed; server still owns escalation)
- [x] **[ios]** Push delivery of the outbox (Expo Go on iPhone, via Expo's push service)
- [ ] **[ios]** Check-in from a notification action button (no app open) — needs dev build; demo workaround: tapping the alert opens the night with "I'm OK"

**Exit criteria:** a missed check-in escalates to the night out with the app killed on the user's phone.
**[device]** push delivery with DND, Focus modes, app killed, no signal then reconnect.

---

## M5 — Emergency Contacts

- [x] **[server]** `emergency_contacts` with status (pending / confirmed / opted_out), up to 5 per person
- [x] **[server]** Consent text + YES / STOP / START / HELP handling (STOP honored immediately, for every user) — demo inbox for now (2026-11-18)
- [ ] **[server]** Real sending via Twilio + inbound webhook (needs an upgraded, registered Twilio number)
- [ ] **[server]** Twilio webhook signature validation; Zod input validation
- [x] **[server]** Opt-in setting (default off) for texting contacts on missed check-ins
- [x] **[ios]** Add/remove contact, see confirmation status, resend consent, missed-check-in setting; demo inbox with reply-as-contact (2026-11-18)
- [ ] Phone numbers never in plain-text logs

**Exit criteria:** unconfirmed and opted-out contacts provably receive nothing (tests).

---

## M6 — SOS (highest priority path)

- [x] **[ios]** Hold 2s to arm → 5s cancel window → send. Cancelled SOS sends nothing (tested)
- [x] **[ios]** SOS screen with one-tap 911 and campus security number; copy never implies guaranteed protection
- [x] **[ios]** Receiving an SOS: red banner on the night, map pin even if they weren't sharing, replies, host/co-host can mark safe
- [x] **[server]** SOS function: idempotent (client-generated SOS ID), payload = who, live location, time, battery (in Postgres, like push; 2026-11-17)
- [x] **[server]** Fan-out: push to the night out right away
- [ ] **[server]** SMS fallback if not acknowledged within N seconds (needs Twilio, M5)
- [ ] **[server]** Confirmed emergency contacts get SMS with tracking link
- [x] **[server]** Recipient responses: "On my way", "Calling them", "Called 911" (in-app; push actions + SMS replies later)
- [x] **[server]** Resolve / false alarm → follow-up to everyone in the night (emergency contact: M5)
- [x] **[ios]** Offline/poor signal behavior: saved on the phone, retried with the same id (also after the app restarts)
- [ ] Tests: fan-out, SMS fallback, cancel window, duplicate requests, resolve flow
- [ ] Monitoring: Sentry alerts + uptime check on the SOS pipeline

**Exit criteria:** end-to-end SOS reaches the night out and contact with fallback; every PR touching SOS has tests + verification note.
**[device]** SOS with weak signal, low battery, Low Power Mode, DND.

---

## M7 — Emergency Contact Tracking Page

- [x] **[server]** Unique, expiring tokens per SOS per contact (24 h; `tracking_info` RPC, no sign-in)
- [x] In-app tracking view for the demo (same data the page will show: live location, last updated, responder statuses)
- [ ] **[web]** Small static page: live location, last updated time, responder statuses
- [ ] Stops updating when SOS resolves; shows "marked themselves safe"
- [x] Expired/invalid tokens show nothing sensitive
- [ ] Tests for token expiry and revocation

**Exit criteria:** link works on a phone browser without login and goes dead after resolution/expiry.

---

## M8 — Locked-phone SOS Triggers

- [ ] **[ios]** App Intents for SOS (Siri, Shortcuts)
- [ ] **[ios]** Control Center control and Action Button support (where iOS allows)
- [ ] Decide whether a Live Activity during a session is in scope (propose before building)

**Exit criteria:** SOS triggerable without unlocking on supported devices.
**[device]** all of it — none of this is verifiable in the simulator.

---

## M9 — Ride Deep Links

- [x] **Verify current Uber and Lyft link formats in official developer docs first** (Uber verified; Lyft's site was offline, format from its indexed docs: confirm on device)
- [x] **[ios]** Saved Home address (dorm-friendly: building/name + coordinates; private table)
- [x] **[ios]** `LSApplicationQueriesSchemes` entries; web fallback when apps aren't installed (Expo Go: try the app link, then web)
- [x] **[ios]** "Get home" button on session and post-SOS screens (and Home during a live night)

- [x] **[ios]** "I'm heading home": walking / Uber / Lyft / ride + ETA told to the night; "I'm home"; server alerts the night 15 min after the ETA (added 2026-11-20)

**Exit criteria:** destination prefilled in both apps and in web fallback.
**[device]** with Uber/Lyft installed and not installed.

---

## M10 — Hardening and Beta

- [ ] Failure-mode test pass: no signal, low battery, Low Power Mode, DND, app killed, account deleted mid-session
- [ ] Full RLS audit: every user-data table has RLS + tests
- [ ] Accessibility pass (VoiceOver, Dynamic Type, contrast in dark environments)
- [ ] Copy review: casual, non-judgmental, no protection guarantees
- [ ] Misuse review: who-can-see-you visibility, easy leave, one-tap stop sharing
- [ ] Privacy policy, terms, App Store privacy labels; legal sign-off on SMS consent
- [ ] TestFlight pilot with LSU friend groups (confirm campus security number on SOS screen is correct)
- [ ] App Store submission

**Exit criteria:** pilot group completes real nights out with no missed escalations or SOS delivery failures.

---

## Suggested parallel tracks

- M0 long-lead items run in the background through M1–M5.
- M5 (contacts) can start alongside M3/M4 since it's mostly server + Twilio.
- M9 (rides) is independent and small; good filler work anytime after M1.
