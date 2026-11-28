// Supabase-backed implementation of Api. All writes go through server functions
// (RPC) that enforce the rules; reads are limited by Row Level Security.
import type {
  ActivityAlert,
  ActivityKind,
  Api,
  Car,
  DriverStatus,
  AuthUser,
  CheckInStage,
  InviteStatus,
  JoinResult,
  LocationSharingState,
  NightInvite,
  NightRole,
  Person,
  Plan,
  Session,
  SessionEndReason,
  SessionParticipant,
  SessionStatus,
  SessionWithPlan,
  ContactStatus,
  SmsMode,
  SosAlert,
  SosReply,
  SosStatus,
  TrackingInfo,
  TravelMode,
} from './api';
import { isAvatarColor } from '@/features/profile/format';

import type { Database } from './database.types';
import { toApiError } from './errors';
import { supabase } from './supabase';

type Result<T> = { data: T | null; error: unknown };

/** This phone's push token as registered for the signed-in user (unregistered at sign-out). */
let registeredPushToken: string | null = null;

/** Throws a friendly ApiError on failure. For calls that return nothing. */
function check(result: { error: unknown }): void {
  if (result.error) throw toApiError(result.error);
}

/** Returns data that may legitimately be missing (e.g., maybeSingle()). */
function unwrapMaybe<T>(result: Result<T>): T | null {
  check(result);
  return result.data;
}

/** Returns data that must be present; a missing result is treated as an error. */
function unwrap<T>(result: Result<T>): T {
  const data = unwrapMaybe(result);
  if (data === null) throw toApiError({ message: 'unknown' });
  return data;
}

async function requireUserId(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  const id = data.session?.user.id;
  if (error || !id) throw toApiError({ message: 'not_authenticated' });
  return id;
}

type SupabaseUser = { id: string; email?: string; user_metadata?: Record<string, unknown> };

function toAuthUser(user: SupabaseUser | null | undefined): AuthUser | null {
  if (!user) return null;
  // UI hint only (users can write their own metadata); the password itself lives in Supabase Auth.
  const hasPassword = user.user_metadata?.has_password === true;
  return { id: user.id, email: user.email ?? null, hasPassword };
}

export const supabaseApi: Api = {
  auth: {
    async sendCode(email) {
      check(
        await supabase.auth.signInWithOtp({
          email: email.trim(),
          options: { shouldCreateUser: true },
        }),
      );
    },
    async verifyCode(email, code) {
      check(
        await supabase.auth.verifyOtp({
          email: email.trim(),
          token: code.replace(/\s/g, ''),
          type: 'email',
        }),
      );
    },
    async signInWithPassword(email, password) {
      check(await supabase.auth.signInWithPassword({ email: email.trim(), password }));
    },
    async setPassword(password) {
      check(await supabase.auth.updateUser({ password, data: { has_password: true } }));
    },
    async signOut() {
      // Stop alerts to this phone first (needs the session). Best effort: signing out
      // must work offline too; the server drops dead tokens when Expo reports them.
      const token = registeredPushToken;
      if (token) {
        registeredPushToken = null;
        await supabase.rpc('unregister_push_token', { p_token: token }).then(
          () => undefined,
          () => undefined,
        );
      }
      check(await supabase.auth.signOut());
    },
    async getUser() {
      // Local session read: works offline and avoids a network round trip at launch.
      const { data } = await supabase.auth.getSession();
      return toAuthUser(data.session?.user);
    },
    onChange(listener) {
      const { data } = supabase.auth.onAuthStateChange((_event, session) => {
        listener(toAuthUser(session?.user));
      });
      return () => data.subscription.unsubscribe();
    },
  },

  profiles: {
    async listCampuses() {
      return unwrap(
        await supabase
          .from('campuses')
          .select('id, name, short_name, security_phone, security_phone_label, center_lat, center_lng')
          .order('name'),
      );
    },
    async getMine() {
      const userId = await requireUserId();
      return unwrapMaybe(await supabase.from('profiles').select('*').eq('id', userId).maybeSingle());
    },
    async completeSignup({ displayName, birthDate, campusId }) {
      return unwrap(
        await supabase.rpc('complete_signup', {
          p_display_name: displayName,
          p_birth_date: birthDate,
          p_campus_id: campusId,
        }),
      );
    },
    async update({ displayName, campusId }) {
      return unwrap(
        await supabase.rpc('update_profile', { p_display_name: displayName, p_campus_id: campusId }),
      );
    },
    async updateDetails({ bio, avatarColor }) {
      return unwrap(await supabase.rpc('update_profile_details', { p_bio: bio, p_avatar_color: avatarColor }));
    },
    async setPhoto({ uri, mimeType }) {
      const userId = await requireUserId();
      const old = await myPhotoPath(userId);
      const type = mimeType ?? 'image/jpeg';
      const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : type === 'image/heic' ? 'heic' : 'jpg';
      // A new name each time, so old links stop working once the old file is deleted.
      const path = `${userId}/${Date.now().toString(36)}.${ext}`;
      const body = await (await fetch(uri)).arrayBuffer();
      check(await supabase.storage.from(AVATARS).upload(path, body, { contentType: type, upsert: false }));
      const profile = unwrap(await supabase.rpc('set_profile_avatar', { p_path: path }));
      if (old && old !== path) void supabase.storage.from(AVATARS).remove([old]);
      return profile;
    },
    async removePhoto() {
      const userId = await requireUserId();
      const old = await myPhotoPath(userId);
      const profile = unwrap(await supabase.rpc('set_profile_avatar', { p_path: null }));
      if (old) void supabase.storage.from(AVATARS).remove([old]);
      return profile;
    },
    async photoUrl(path) {
      if (!path) return null;
      return (await signedPhotoUrls([path])).get(path) ?? null;
    },
    async getMyPhone() {
      return unwrapMaybe(await supabase.rpc('my_phone'));
    },
    async setMyPhone(phone) {
      check(await supabase.rpc('set_my_phone', { p_phone: phone }));
    },
    async deleteMyAccount() {
      // Delete your photo files first (your profile going away also makes them unreadable).
      const userId = await requireUserId();
      const files = await supabase.storage.from(AVATARS).list(userId);
      const names = (files.data ?? []).map((f) => `${userId}/${f.name}`);
      if (names.length > 0) await supabase.storage.from(AVATARS).remove(names);
      check(await supabase.rpc('delete_my_account'));
      // The server deleted the user; clear the local session too.
      await supabase.auth.signOut({ scope: 'local' });
    },
  },

  sessions: {
    async listMine() {
      const userId = await requireUserId();
      const rows = unwrap(
        await supabase
          .from('session_participants')
          .select('role, check_in_due_at, session:sessions!inner(*, plan:plans(*))')
          .eq('user_id', userId)
          .is('left_at', null)
          .in('session.status', ['scheduled', 'active']),
      );
      const nights = rows.flatMap((r) =>
        r.session
          ? toSessionWithPlan(r.session).map((s) => ({ ...s, myRole: toRole(r.role), myCheckInDueAt: r.check_in_due_at }))
          : [],
      );
      if (nights.length === 0) return [];
      const people = unwrap(
        await supabase
          .from('session_participants')
          .select('session_id, check_in_stage')
          .in(
            'session_id',
            nights.map((n) => n.id),
          )
          .is('left_at', null),
      );
      const counts = new Map<string, number>();
      const missed = new Set<string>();
      for (const p of people) {
        counts.set(p.session_id, (counts.get(p.session_id) ?? 0) + 1);
        if (p.check_in_stage >= 3) missed.add(p.session_id);
      }
      return nights
        .map((n) => ({ ...n, peopleCount: counts.get(n.id) ?? 1, someoneMissed: missed.has(n.id) }))
        .sort((a, b) =>
          a.status !== b.status
            ? a.status === 'active'
              ? -1
              : 1
            : new Date(a.plan.starts_at).getTime() - new Date(b.plan.starts_at).getTime(),
        );
    },
    async get(sessionId) {
      const row = unwrapMaybe(
        await supabase.from('sessions').select('*, plan:plans(*)').eq('id', sessionId).maybeSingle(),
      );
      return row ? (toSessionWithPlan(row)[0] ?? null) : null;
    },
    async listParticipants(sessionId) {
      const rows = unwrap(
        await supabase
          .from('session_participants')
          .select(
            'user_id, role, joined_at, location_sharing, check_ins_enabled, check_in_due_at, last_checked_in_at, check_in_snooze_used, check_in_stage, heading_home_at, home_eta, home_travel, home_stage',
          )
          .eq('session_id', sessionId)
          .is('left_at', null)
          .order('joined_at'),
      );
      const [names, looks] = await Promise.all([namesFor(rows.map((r) => r.user_id)), looksFor(rows.map((r) => r.user_id))]);
      return rows
        .map((r) => ({
          userId: r.user_id,
          displayName: names.get(r.user_id) ?? 'Someone',
          ...looks.get(r.user_id),
          role: toRole(r.role),
          joinedAt: r.joined_at,
          locationSharing: toSharingState(r.location_sharing),
          checkIn: {
            enabled: r.check_ins_enabled,
            dueAt: r.check_in_due_at,
            lastCheckedInAt: r.last_checked_in_at,
            snoozeUsed: r.check_in_snooze_used,
            stage: toStage(r.check_in_stage),
          },
          headingHome: toHeadingHome(r.heading_home_at, r.home_eta, r.home_travel, r.home_stage),
        }))
        .sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role]);
    },
    async create({ title, placeName, startsAt, expectedEndAt }) {
      const row = unwrap(
        await supabase.rpc('create_night', {
          p_title: title,
          // Empty string means "no place"; the server stores it as null.
          p_place_name: placeName ?? '',
          p_starts_at: startsAt.toISOString(),
          p_expected_end_at: expectedEndAt.toISOString(),
        }),
      );
      return toSession(row);
    },
    async start(sessionId) {
      return toSession(unwrap(await supabase.rpc('start_session', { p_session_id: sessionId })));
    },
    async leave(sessionId) {
      check(await supabase.rpc('leave_session', { p_session_id: sessionId }));
    },
    async startHeadingHome(sessionId, travel, eta) {
      return new Date(
        unwrap(
          await supabase.rpc('start_heading_home', {
            p_session_id: sessionId,
            p_travel: travel,
            p_eta: eta.toISOString(),
          }),
        ),
      );
    },
    async cancelHeadingHome(sessionId) {
      check(await supabase.rpc('cancel_heading_home', { p_session_id: sessionId }));
    },
    async arrivedHome(sessionId) {
      check(await supabase.rpc('arrived_home', { p_session_id: sessionId }));
    },
    async end(sessionId) {
      check(await supabase.rpc('end_session', { p_session_id: sessionId }));
    },
    async cancel(sessionId) {
      check(await supabase.rpc('cancel_plan', { p_session_id: sessionId }));
    },
    async setRole(sessionId, userId, role) {
      check(
        await supabase.rpc('set_participant_role', { p_session_id: sessionId, p_user_id: userId, p_role: role }),
      );
    },
    async remove(sessionId, userId) {
      check(await supabase.rpc('remove_participant', { p_session_id: sessionId, p_user_id: userId }));
    },
  },

  checkIns: {
    async checkIn(sessionId) {
      return new Date(unwrap(await supabase.rpc('check_in', { p_session_id: sessionId })));
    },
    async snooze(sessionId) {
      return new Date(unwrap(await supabase.rpc('snooze_check_in', { p_session_id: sessionId })));
    },
    async setEnabled(sessionId, enabled) {
      check(await supabase.rpc('set_check_ins_enabled', { p_session_id: sessionId, p_enabled: enabled }));
    },
    async setInterval(sessionId, minutes) {
      const due = unwrapMaybe(await supabase.rpc('set_check_in_interval', { p_session_id: sessionId, p_minutes: minutes }));
      return due ? new Date(due) : null;
    },
  },

  push: {
    async register(token, localReminders) {
      check(await supabase.rpc('register_push_token', { p_token: token, p_local_reminders: localReminders }));
      registeredPushToken = token;
    },
  },

  invites: {
    async myCode(sessionId) {
      return unwrap(await supabase.rpc('my_invite_code', { p_session_id: sessionId }));
    },
    async joinWithCode(code) {
      const raw = unwrap(await supabase.rpc('join_with_code', { p_code: code }));
      return toJoinResult(raw);
    },
    async inviteFriends(sessionId, userIds) {
      return unwrap(await supabase.rpc('invite_friends', { p_session_id: sessionId, p_user_ids: userIds }));
    },
    async listForNight(sessionId) {
      const rows = unwrap(
        await supabase
          .from('session_invites')
          .select('id, session_id, invitee_id, invited_by, via_code, status, created_at')
          .eq('session_id', sessionId)
          .in('status', ['awaiting_host', 'pending'])
          .order('created_at'),
      );
      return toInvites(rows);
    },
    async listMine() {
      const userId = await requireUserId();
      const rows = unwrap(
        await supabase
          .from('session_invites')
          .select(
            'id, session_id, invitee_id, invited_by, via_code, status, created_at, session:sessions!inner(*, plan:plans(*))',
          )
          .eq('invitee_id', userId)
          .in('status', ['awaiting_host', 'pending'])
          .in('session.status', ['scheduled', 'active'])
          .order('created_at', { ascending: false }),
      );
      const invites = await toInvites(rows);
      const nights = new Map(rows.flatMap((r) => (r.session ? toSessionWithPlan(r.session) : [])).map((s) => [s.id, s]));
      return invites.flatMap((i) => {
        const night = nights.get(i.sessionId);
        return night ? [{ ...i, night }] : [];
      });
    },
    async respond(inviteId, accept) {
      check(await supabase.rpc('respond_to_invite', { p_invite_id: inviteId, p_accept: accept }));
    },
    async review(inviteId, approve) {
      check(await supabase.rpc('review_invite', { p_invite_id: inviteId, p_approve: approve }));
    },
    async cancel(inviteId) {
      check(await supabase.rpc('cancel_invite', { p_invite_id: inviteId }));
    },
  },

  friends: {
    async overview() {
      const userId = await requireUserId();
      const rows = unwrap(
        await supabase
          .from('friendships')
          .select('requester_id, addressee_id, status')
          .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`),
      );
      const otherId = (r: { requester_id: string; addressee_id: string }) =>
        r.requester_id === userId ? r.addressee_id : r.requester_id;
      const [names, looks] = await Promise.all([namesFor(rows.map(otherId)), looksFor(rows.map(otherId))]);
      const person = (id: string): Person => ({ userId: id, displayName: names.get(id) ?? 'Someone', ...looks.get(id) });
      const byName = (a: Person, b: Person) => a.displayName.localeCompare(b.displayName);
      return {
        friends: rows.filter((r) => r.status === 'accepted').map((r) => person(otherId(r))).sort(byName),
        incoming: rows
          .filter((r) => r.status === 'pending' && r.addressee_id === userId)
          .map((r) => person(r.requester_id))
          .sort(byName),
        outgoing: rows
          .filter((r) => r.status === 'pending' && r.requester_id === userId)
          .map((r) => person(r.addressee_id))
          .sort(byName),
      };
    },
    async suggestions() {
      const userId = await requireUserId();
      const mine = unwrap(
        await supabase
          .from('session_participants')
          .select('session_id, joined_at')
          .eq('user_id', userId)
          .or('left_reason.is.null,left_reason.neq.removed')
          .order('joined_at', { ascending: false })
          .limit(20),
      );
      if (mine.length === 0) return [];
      const [others, links] = await Promise.all([
        supabase
          .from('session_participants')
          .select('user_id, left_reason')
          .in(
            'session_id',
            mine.map((m) => m.session_id),
          )
          .neq('user_id', userId),
        supabase
          .from('friendships')
          .select('requester_id, addressee_id')
          .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`),
      ]);
      const taken = new Set(
        unwrap(links).flatMap((l) => [l.requester_id, l.addressee_id]).filter((id) => id !== userId),
      );
      const ids = [
        ...new Set(unwrap(others).flatMap((o) => (o.left_reason === 'removed' || taken.has(o.user_id) ? [] : [o.user_id]))),
      ];
      const names = await namesFor(ids);
      return ids
        .flatMap((id) => {
          const displayName = names.get(id);
          return displayName ? [{ userId: id, displayName }] : [];
        })
        .sort((a, b) => a.displayName.localeCompare(b.displayName));
    },
    async request(userId) {
      const status = unwrap(await supabase.rpc('send_friend_request', { p_user_id: userId }));
      return status === 'accepted' ? 'accepted' : 'pending';
    },
    async respond(userId, accept) {
      check(await supabase.rpc('respond_to_friend_request', { p_user_id: userId, p_accept: accept }));
    },
    async remove(userId) {
      check(await supabase.rpc('remove_friend', { p_user_id: userId }));
    },
  },

  sos: {
    async send({ id, sessionId, fix, batteryLevel, triggeredAt }) {
      return unwrap(
        await supabase.rpc('send_sos', {
          p_id: id,
          p_session_id: sessionId,
          p_latitude: fix?.latitude,
          p_longitude: fix?.longitude,
          p_accuracy_m: fix?.accuracyM,
          p_location_at: fix?.recordedAt.toISOString(),
          p_battery_level: batteryLevel ?? undefined,
          p_triggered_at: triggeredAt.toISOString(),
        }),
      );
    },
    async update(id, fix, batteryLevel) {
      return unwrap(
        await supabase.rpc('update_sos', {
          p_id: id,
          p_latitude: fix.latitude,
          p_longitude: fix.longitude,
          p_accuracy_m: fix.accuracyM,
          p_location_at: fix.recordedAt.toISOString(),
          p_battery_level: batteryLevel ?? undefined,
        }),
      );
    },
    async respond(id, reply) {
      check(await supabase.rpc('respond_to_sos', { p_id: id, p_response: reply }));
    },
    async ack(id) {
      check(await supabase.rpc('ack_sos', { p_id: id }));
    },
    async resolve(id, outcome) {
      check(await supabase.rpc('resolve_sos', { p_id: id, p_outcome: outcome }));
    },
    async get(id) {
      const rows = unwrap(await supabase.from('sos_alerts').select(SOS_COLUMNS).eq('id', id));
      return (await toSosAlerts(rows))[0] ?? null;
    },
    async callerPhone(id) {
      return unwrapMaybe(await supabase.rpc('sos_caller_phone', { p_sos_id: id }));
    },
    async listOpen(sessionId) {
      const rows = unwrap(
        await supabase
          .from('sos_alerts')
          .select(SOS_COLUMNS)
          .eq('session_id', sessionId)
          .eq('status', 'active')
          .order('created_at'),
      );
      return toSosAlerts(rows);
    },
    async listMineOpen() {
      const userId = await requireUserId();
      const rows = unwrap(
        await supabase.from('sos_alerts').select(SOS_COLUMNS).eq('user_id', userId).eq('status', 'active'),
      );
      return toSosAlerts(rows);
    },
  },

  drivers: {
    async list(sessionId) {
      const [drivers, riders] = await Promise.all([
        supabase
          .from('session_drivers')
          .select('user_id, seats, status, leaving_at, driving_at, created_at')
          .eq('session_id', sessionId)
          .order('created_at'),
        supabase
          .from('session_riders')
          .select('rider_id, driver_id, in_car_at, marked_by, left_behind_at, created_at')
          .eq('session_id', sessionId)
          .order('created_at'),
      ]);
      const driverRows = unwrap(drivers);
      const riderRows = unwrap(riders);
      const ids = [...driverRows.map((d) => d.user_id), ...riderRows.map((r) => r.rider_id)];
      const [names, looks] = await Promise.all([namesFor(ids), looksFor(ids)]);
      const person = (id: string): Person => ({ userId: id, displayName: names.get(id) ?? 'Someone', ...looks.get(id) });
      return driverRows.map(
        (d): Car => ({
          driver: person(d.user_id),
          seats: d.seats,
          status: DRIVER_STATUSES.find((s) => s === d.status) ?? 'offering',
          leavingAt: d.leaving_at,
          drivingAt: d.driving_at,
          riders: riderRows
            .filter((r) => r.driver_id === d.user_id && r.left_behind_at === null)
            .map((r) => ({ ...person(r.rider_id), inCarAt: r.in_car_at, markedByDriver: r.marked_by === d.user_id })),
          leftBehind: riderRows
            .filter((r) => r.driver_id === d.user_id && r.left_behind_at !== null)
            .map((r) => person(r.rider_id)),
        }),
      );
    },
    async offer(sessionId, seats) {
      check(await supabase.rpc('offer_to_drive', { p_session_id: sessionId, p_seats: seats }));
    },
    async stop(sessionId, driverId) {
      check(await supabase.rpc('stop_driving', { p_session_id: sessionId, p_driver_id: driverId }));
    },
    async rideWith(sessionId, driverId) {
      check(await supabase.rpc('ride_with', { p_session_id: sessionId, p_driver_id: driverId }));
    },
    async leaveRide(sessionId) {
      check(await supabase.rpc('leave_ride', { p_session_id: sessionId }));
    },
    async addRider(sessionId, riderId) {
      check(await supabase.rpc('add_rider', { p_session_id: sessionId, p_rider_id: riderId }));
    },
    async removeRider(sessionId, riderId) {
      check(await supabase.rpc('remove_rider', { p_session_id: sessionId, p_rider_id: riderId }));
    },
    async leavingSoon(sessionId) {
      check(await supabase.rpc('leaving_soon', { p_session_id: sessionId }));
    },
    async inTheCar(sessionId, riderId) {
      check(await supabase.rpc('in_the_car', { p_session_id: sessionId, p_rider_id: riderId }));
    },
    async startDriving(sessionId, eta, leaveBehind) {
      const at = unwrap(
        await supabase.rpc('start_driving', {
          p_session_id: sessionId,
          p_eta: eta.toISOString(),
          p_leave_behind: leaveBehind,
        }),
      );
      return new Date(at);
    },
  },
  activity: {
    async listMine() {
      // RLS: only alerts addressed to you. The server deletes them when the night ends.
      const rows = unwrap(
        await supabase
          .from('notifications')
          .select('id, kind, session_id, subject_id, sos_id, created_at')
          .in('kind', [...ACTIVITY_KINDS])
          .order('created_at', { ascending: false })
          .limit(ACTIVITY_LIMIT),
      );
      if (rows.length === 0) return [];
      const sessionIds = [...new Set(rows.map((r) => r.session_id))];
      const sosIds = [...new Set(rows.flatMap((r) => (r.sos_id ? [r.sos_id] : [])))];
      const [sessions, sosRows, replies] = await Promise.all([
        supabase.from('sessions').select('id, plan:plans(title)').in('id', sessionIds),
        sosIds.length > 0
          ? supabase.from('sos_alerts').select('id, user_id, status, resolved_by').in('id', sosIds)
          : Promise.resolve({ data: [], error: null }),
        sosIds.length > 0
          ? supabase.from('sos_responses').select('sos_id, user_id, response').in('sos_id', sosIds)
          : Promise.resolve({ data: [], error: null }),
      ]);
      const titles = new Map(unwrap(sessions).map((r) => [r.id, r.plan?.title ?? 'Your night']));
      const sosById = new Map(unwrap(sosRows).map((r) => [r.id, r]));
      const replyOf = new Map(unwrap(replies).map((r) => [`${r.sos_id}:${r.user_id}`, r.response]));
      const people = [...rows.map((r) => r.subject_id), ...[...sosById.values()].map((r) => r.user_id)];
      const [names, looks] = await Promise.all([namesFor(people), looksFor(people)]);
      return rows.flatMap((r): ActivityAlert[] => {
        const kind = ACTIVITY_KINDS.find((k) => k === r.kind);
        if (!kind) return [];
        const sos = r.sos_id ? sosById.get(r.sos_id) : undefined;
        // An SOS alert you can no longer see (you left that night): skip it.
        if (r.sos_id && !sos) return [];
        const reply = r.sos_id ? replyOf.get(`${r.sos_id}:${r.subject_id}`) : undefined;
        return [
          {
            id: r.id,
            kind,
            sessionId: r.session_id,
            nightTitle: titles.get(r.session_id) ?? 'Your night',
            subject: { userId: r.subject_id, displayName: names.get(r.subject_id) ?? 'Someone', ...looks.get(r.subject_id) },
            createdAt: r.created_at,
            sos: sos
              ? {
                  id: sos.id,
                  userId: sos.user_id,
                  displayName: names.get(sos.user_id) ?? 'Someone',
                  status: toSosStatus(sos.status),
                  resolvedBy: sos.resolved_by,
                }
              : null,
            response: SOS_REPLIES.find((v) => v === reply) ?? null,
          },
        ];
      });
    },
  },
  contacts: {
    async list() {
      const rows = unwrap(
        await supabase
          .from('emergency_contacts')
          .select('id, name, phone, status, consent_sent_at, confirmed_at, created_at')
          .order('created_at'),
      );
      return rows.map(toContact);
    },
    async add(name, phone) {
      return toContact(unwrap(await supabase.rpc('add_emergency_contact', { p_name: name, p_phone: phone })));
    },
    async remove(id) {
      check(await supabase.rpc('remove_emergency_contact', { p_id: id }));
    },
    async resendConsent(id) {
      check(await supabase.rpc('resend_contact_consent', { p_id: id }));
    },
    async setMissedCheckInTexts(enabled) {
      check(await supabase.rpc('set_missed_check_in_texts', { p_enabled: enabled }));
    },
    async smsMode(): Promise<SmsMode> {
      return unwrap(await supabase.rpc('sms_mode')) === 'twilio' ? 'twilio' : 'demo';
    },
    async messages(contactId) {
      const rows = unwrap(
        await supabase
          .from('sms_messages')
          .select('id, contact_id, direction, kind, body, link_token, created_at')
          .eq('contact_id', contactId)
          .order('created_at'),
      );
      return rows.map((r) => ({
        id: r.id,
        contactId: r.contact_id,
        direction: r.direction === 'inbound' ? ('inbound' as const) : ('outbound' as const),
        kind: r.kind,
        body: r.body,
        linkToken: r.link_token,
        createdAt: r.created_at,
      }));
    },
    async demoReply(contactId, body) {
      return unwrap(await supabase.rpc('demo_contact_reply', { p_contact_id: contactId, p_body: body }));
    },
  },

  home: {
    async get() {
      // RLS returns only your own row.
      const { data: row, error } = await supabase.from('home_places').select('*').maybeSingle();
      if (error) throw toApiError(error);
      return row ? { name: row.name, latitude: row.latitude, longitude: row.longitude, updatedAt: row.updated_at } : null;
    },
    async set(name, latitude, longitude) {
      const row = unwrap(
        await supabase.rpc('set_home', { p_name: name, p_latitude: latitude, p_longitude: longitude }),
      );
      return { name: row.name, latitude: row.latitude, longitude: row.longitude, updatedAt: row.updated_at };
    },
    async clear() {
      check(await supabase.rpc('clear_home'));
    },
  },

  tracking: {
    async info(token) {
      const raw: unknown = unwrapMaybe(await supabase.rpc('tracking_info', { p_token: token }));
      return toTrackingInfo(raw);
    },
  },

  location: {
    async setSharing(sessionId, state) {
      return toSharingState(
        unwrap(await supabase.rpc('set_location_sharing', { p_session_id: sessionId, p_state: state })),
      );
    },
    async stopSharingEverywhere() {
      return unwrap(await supabase.rpc('stop_sharing_everywhere'));
    },
    async send(sessionId, fix) {
      return unwrap(
        await supabase.rpc('update_my_location', {
          p_session_id: sessionId,
          p_latitude: fix.latitude,
          p_longitude: fix.longitude,
          p_accuracy_m: fix.accuracyM,
          p_recorded_at: fix.recordedAt.toISOString(),
        }),
      );
    },
    async listShared(sessionId) {
      const rows = unwrap(
        await supabase
          .from('session_locations')
          .select('user_id, latitude, longitude, accuracy_m, recorded_at')
          .eq('session_id', sessionId),
      );
      return rows.map((r) => ({
        userId: r.user_id,
        latitude: r.latitude,
        longitude: r.longitude,
        accuracyM: r.accuracy_m,
        recordedAt: r.recorded_at,
      }));
    },
    async mySharingSessionIds() {
      const userId = await requireUserId();
      const rows = unwrap(
        await supabase
          .from('session_participants')
          .select('session_id, session:sessions!inner(status)')
          .eq('user_id', userId)
          .eq('location_sharing', 'sharing')
          .is('left_at', null)
          .eq('session.status', 'active'),
      );
      return rows.map((r) => r.session_id);
    },
  },
};

// ---------------------------------------------------------------------------
// Row mapping (narrow DB strings to the app's union types)
// ---------------------------------------------------------------------------

const STATUSES: readonly SessionStatus[] = ['scheduled', 'active', 'ended', 'canceled'];
const END_REASONS: readonly SessionEndReason[] = ['ended_by_admin', 'everyone_left', 'timed_out'];
const SHARING_STATES: readonly LocationSharingState[] = ['off', 'sharing', 'paused'];
const ROLES: readonly NightRole[] = ['host', 'cohost', 'member'];
const ROLE_ORDER: Record<NightRole, number> = { host: 0, cohost: 1, member: 2 };
const INVITE_STATUSES: readonly InviteStatus[] = [
  'awaiting_host',
  'pending',
  'accepted',
  'declined',
  'rejected',
  'canceled',
];

function toStage(value: number): CheckInStage {
  return value >= 3 ? 3 : value === 2 ? 2 : value === 1 ? 1 : 0;
}

/** Unknown roles read as 'member' so the app never shows powers someone doesn't have. */
function toRole(value: string): NightRole {
  return ROLES.find((r) => r === value) ?? 'member';
}

/** Display names for the people you're allowed to see (RLS filters the rest). */
const SOS_COLUMNS =
  'id, session_id, user_id, status, latitude, longitude, accuracy_m, location_at, battery_level, created_at, resolved_at, resolved_by';

type SosRow = Pick<
  Database['public']['Tables']['sos_alerts']['Row'],
  | 'id'
  | 'session_id'
  | 'user_id'
  | 'status'
  | 'latitude'
  | 'longitude'
  | 'accuracy_m'
  | 'location_at'
  | 'battery_level'
  | 'created_at'
  | 'resolved_at'
  | 'resolved_by'
>;

const ACTIVITY_KINDS: readonly ActivityKind[] = [
  'sos',
  'sos_response',
  'sos_resolved',
  'check_in_missed',
  'check_in_ok',
  'heading_home',
  'got_home',
  'home_overdue',
  'dd_leaving',
  'dd_cancelled',
  'dd_not_in_car',
  'dd_left_behind',
];
const DRIVER_STATUSES: readonly DriverStatus[] = ['offering', 'leaving', 'driving'];
/** Plenty for one night; older alerts are deleted when a night ends anyway. */
const ACTIVITY_LIMIT = 100;

const SOS_STATUSES: readonly SosStatus[] = ['active', 'resolved', 'false_alarm', 'closed'];
const SOS_REPLIES: readonly SosReply[] = ['on_my_way', 'calling', 'called_911'];

function toSosStatus(value: string): SosStatus {
  return SOS_STATUSES.find((s) => s === value) ?? 'closed';
}

async function toSosAlerts(rows: SosRow[]): Promise<SosAlert[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [replyResult, ackResult] = await Promise.all([
    supabase.from('sos_responses').select('sos_id, user_id, response, updated_at').in('sos_id', ids).order('updated_at'),
    supabase.from('sos_acks').select('sos_id, user_id, acked_at').in('sos_id', ids).order('acked_at'),
  ]);
  const replies = unwrap(replyResult);
  // "Saw it" is extra: if it can't load, still show the SOS (the SOS screen must always work).
  const acks = ackResult.error ? [] : (ackResult.data ?? []);
  const names = await namesFor([
    ...rows.map((r) => r.user_id),
    ...replies.map((r) => r.user_id),
    ...acks.map((r) => r.user_id),
  ]);
  return rows.map((r) => ({
    id: r.id,
    sessionId: r.session_id,
    userId: r.user_id,
    displayName: names.get(r.user_id) ?? 'Someone',
    status: toSosStatus(r.status),
    location:
      r.latitude !== null && r.longitude !== null && r.location_at !== null
        ? { latitude: r.latitude, longitude: r.longitude, accuracyM: r.accuracy_m, recordedAt: r.location_at }
        : null,
    batteryLevel: r.battery_level,
    createdAt: r.created_at,
    resolvedAt: r.resolved_at,
    resolvedBy: r.resolved_by,
    responses: replies.flatMap((x) => {
      const response = SOS_REPLIES.find((v) => v === x.response);
      return x.sos_id === r.id && response
        ? [{ userId: x.user_id, displayName: names.get(x.user_id) ?? 'Someone', response, updatedAt: x.updated_at }]
        : [];
    }),
    seenBy: acks
      .filter((x) => x.sos_id === r.id)
      .map((x) => ({ userId: x.user_id, displayName: names.get(x.user_id) ?? 'Someone', seenAt: x.acked_at })),
  }));
}

const TRAVEL_MODES: readonly TravelMode[] = ['walk', 'uber', 'lyft', 'ride'];

function toHeadingHome(
  since: string | null,
  eta: string | null,
  travel: string | null,
  stage: number,
): SessionParticipant['headingHome'] {
  const mode = TRAVEL_MODES.find((m) => m === travel);
  if (!since || !eta || !mode) return null;
  return { since, eta, travel: mode, stage: stage >= 2 ? 2 : stage === 1 ? 1 : 0 };
}

const CONTACT_STATUSES: readonly ContactStatus[] = ['pending', 'confirmed', 'opted_out'];

function toContact(r: {
  id: string;
  name: string;
  phone: string;
  status: string;
  consent_sent_at: string | null;
  confirmed_at: string | null;
  created_at: string;
}) {
  return {
    id: r.id,
    name: r.name,
    phone: r.phone,
    status: CONTACT_STATUSES.find((s) => s === r.status) ?? 'pending',
    consentSentAt: r.consent_sent_at,
    confirmedAt: r.confirmed_at,
    createdAt: r.created_at,
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Checks the shape of tracking_info's JSON (it comes from a no-sign-in link). */
export function toTrackingInfo(raw: unknown): TrackingInfo | null {
  if (!isRecord(raw) || typeof raw.name !== 'string' || typeof raw.sentAt !== 'string') return null;
  const loc = raw.location;
  const location =
    isRecord(loc) &&
    typeof loc.latitude === 'number' &&
    typeof loc.longitude === 'number' &&
    typeof loc.recordedAt === 'string'
      ? {
          latitude: loc.latitude,
          longitude: loc.longitude,
          accuracyM: typeof loc.accuracyM === 'number' ? loc.accuracyM : null,
          recordedAt: loc.recordedAt,
        }
      : null;
  const responses = Array.isArray(raw.responses)
    ? raw.responses.flatMap((r: unknown) => {
        if (!isRecord(r) || typeof r.name !== 'string' || typeof r.at !== 'string') return [];
        const response = SOS_REPLIES.find((v) => v === r.response);
        return response ? [{ name: r.name, response, at: r.at }] : [];
      })
    : [];
  return {
    name: raw.name,
    status: toSosStatus(typeof raw.status === 'string' ? raw.status : 'closed'),
    sentAt: raw.sentAt,
    resolvedAt: typeof raw.resolvedAt === 'string' ? raw.resolvedAt : null,
    location,
    batteryLevel: typeof raw.batteryLevel === 'number' ? raw.batteryLevel : null,
    responses,
  };
}

const AVATARS = 'avatars';
/** Signed photo links last an hour; reuse them until 5 minutes before they expire. */
const PHOTO_LINK_SECONDS = 3600;
const photoLinks = new Map<string, { url: string; expiresAt: number }>();

async function signedPhotoUrls(paths: string[]): Promise<Map<string, string>> {
  const now = Date.now();
  const out = new Map<string, string>();
  const missing: string[] = [];
  for (const path of new Set(paths)) {
    const cached = photoLinks.get(path);
    if (cached && cached.expiresAt - 5 * 60_000 > now) out.set(path, cached.url);
    else missing.push(path);
  }
  if (missing.length > 0) {
    const { data } = await supabase.storage.from(AVATARS).createSignedUrls(missing, PHOTO_LINK_SECONDS);
    for (const item of data ?? []) {
      if (item.path && item.signedUrl) {
        out.set(item.path, item.signedUrl);
        photoLinks.set(item.path, { url: item.signedUrl, expiresAt: now + PHOTO_LINK_SECONDS * 1000 });
      }
    }
  }
  return out;
}

type ProfileLook = Pick<Person, 'avatarColor' | 'photoUrl' | 'bio'>;

/** Photo, color and bio for people you can see (RLS hides everyone else). Never throws: looks are optional. */
async function looksFor(userIds: string[]): Promise<Map<string, ProfileLook>> {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return new Map();
  try {
    const rows = unwrap(await supabase.from('profiles').select('id, bio, avatar_color, avatar_path').in('id', ids));
    const urls = await signedPhotoUrls(rows.flatMap((r) => (r.avatar_path ? [r.avatar_path] : [])));
    return new Map(
      rows.map((r) => [
        r.id,
        {
          bio: r.bio,
          avatarColor: isAvatarColor(r.avatar_color) ? r.avatar_color : null,
          photoUrl: r.avatar_path ? (urls.get(r.avatar_path) ?? null) : null,
        },
      ]),
    );
  } catch {
    return new Map();
  }
}

/** Your current photo file (to delete after replacing or removing it). */
async function myPhotoPath(userId: string): Promise<string | null> {
  const { data } = await supabase.from('profiles').select('avatar_path').eq('id', userId).maybeSingle();
  return data?.avatar_path ?? null;
}

async function namesFor(userIds: string[]): Promise<Map<string, string>> {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return new Map();
  const rows = unwrap(await supabase.from('profiles').select('id, display_name').in('id', ids));
  return new Map(rows.map((r) => [r.id, r.display_name]));
}

type InviteRow = {
  id: string;
  session_id: string;
  invitee_id: string;
  invited_by: string | null;
  via_code: boolean;
  status: string;
  created_at: string;
};

async function toInvites(rows: InviteRow[]): Promise<NightInvite[]> {
  const names = await namesFor(rows.flatMap((r) => (r.invited_by ? [r.invitee_id, r.invited_by] : [r.invitee_id])));
  const person = (id: string): Person => ({ userId: id, displayName: names.get(id) ?? 'Someone' });
  return rows.flatMap((r) => {
    const status = INVITE_STATUSES.find((s) => s === r.status);
    if (!status) return [];
    return [
      {
        id: r.id,
        sessionId: r.session_id,
        invitee: person(r.invitee_id),
        invitedBy: r.invited_by ? person(r.invited_by) : null,
        viaCode: r.via_code,
        status,
        createdAt: r.created_at,
      },
    ];
  });
}

/** The server returns {session_id, status} as JSON; check its shape before trusting it. */
function toJoinResult(raw: unknown): JoinResult {
  if (typeof raw === 'object' && raw !== null && 'session_id' in raw && 'status' in raw) {
    const { session_id: sessionId, status } = raw;
    if (typeof sessionId === 'string' && (status === 'joined' || status === 'requested')) {
      return { sessionId, status };
    }
  }
  throw toApiError({ message: 'unknown' });
}

/** Unknown values read as 'off' so the app never claims you're sharing when you aren't. */
function toSharingState(value: string): LocationSharingState {
  return SHARING_STATES.find((s) => s === value) ?? 'off';
}

function toSession(row: Database['public']['Tables']['sessions']['Row']): Session {
  const status = STATUSES.find((s) => s === row.status);
  if (!status) throw toApiError({ message: 'unknown' });
  return { ...row, status, end_reason: END_REASONS.find((r) => r === row.end_reason) ?? null };
}

function toSessionWithPlan(
  row: Database['public']['Tables']['sessions']['Row'] & { plan: Plan | null },
): SessionWithPlan[] {
  const { plan, ...session } = row;
  return plan ? [{ ...toSession(session), plan }] : [];
}
