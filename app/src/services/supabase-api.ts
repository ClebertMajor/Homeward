// Supabase-backed implementation of Api. All writes go through server functions
// (RPC) that enforce the rules; reads are limited by Row Level Security.
import type {
  Api,
  AuthUser,
  GroupMember,
  GroupRole,
  LocationSharingState,
  Plan,
  Session,
  SessionEndReason,
  SessionStatus,
  SessionWithPlan,
} from './api';
import type { Database } from './database.types';
import { toApiError } from './errors';
import { supabase } from './supabase';

function isRole(value: string): value is GroupRole {
  return value === 'owner' || value === 'admin' || value === 'member';
}

type Result<T> = { data: T | null; error: unknown };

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
          .select('id, name, short_name, security_phone, security_phone_label')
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
    async deleteMyAccount() {
      check(await supabase.rpc('delete_my_account'));
      // The server deleted the user; clear the local session too.
      await supabase.auth.signOut({ scope: 'local' });
    },
  },

  groups: {
    async listMine() {
      const userId = await requireUserId();
      const mine = unwrap(
        await supabase.from('group_members').select('role, groups(*)').eq('user_id', userId),
      );
      const groupIds = mine.flatMap((m) => (m.groups ? [m.groups.id] : []));
      if (groupIds.length === 0) return [];

      const members = unwrap(
        await supabase.from('group_members').select('group_id').in('group_id', groupIds),
      );
      const counts = new Map<string, number>();
      for (const m of members) counts.set(m.group_id, (counts.get(m.group_id) ?? 0) + 1);

      return mine
        .flatMap((m) =>
          m.groups && isRole(m.role)
            ? [{ ...m.groups, myRole: m.role, memberCount: counts.get(m.groups.id) ?? 1 }]
            : [],
        )
        .sort((a, b) => a.name.localeCompare(b.name));
    },
    async get(groupId) {
      return unwrapMaybe(await supabase.from('groups').select('*').eq('id', groupId).maybeSingle());
    },
    async listMembers(groupId) {
      const rows = unwrap(
        await supabase
          .from('group_members')
          .select('user_id, role, joined_at')
          .eq('group_id', groupId)
          .order('joined_at'),
      );
      if (rows.length === 0) return [];
      const profiles = unwrap(
        await supabase
          .from('profiles')
          .select('id, display_name')
          .in(
            'id',
            rows.map((r) => r.user_id),
          ),
      );
      const names = new Map(profiles.map((p) => [p.id, p.display_name]));
      return rows.flatMap((r): GroupMember[] =>
        isRole(r.role)
          ? [
              {
                userId: r.user_id,
                displayName: names.get(r.user_id) ?? 'Someone',
                role: r.role,
                joinedAt: r.joined_at,
              },
            ]
          : [],
      );
    },
    async create(name) {
      return unwrap(await supabase.rpc('create_group', { p_name: name }));
    },
    async rename(groupId, name) {
      return unwrap(await supabase.rpc('rename_group', { p_group_id: groupId, p_name: name }));
    },
    async listActiveInvites(groupId) {
      return unwrap(
        await supabase
          .from('group_invites')
          .select('*')
          .eq('group_id', groupId)
          .is('revoked_at', null)
          .gt('expires_at', new Date().toISOString())
          .order('created_at', { ascending: false }),
      );
    },
    async createInvite(groupId) {
      return unwrap(await supabase.rpc('create_invite', { p_group_id: groupId }));
    },
    async revokeInvite(inviteId) {
      check(await supabase.rpc('revoke_invite', { p_invite_id: inviteId }));
    },
    async join(code) {
      return unwrap(await supabase.rpc('join_group', { p_code: code }));
    },
    async leave(groupId) {
      check(await supabase.rpc('leave_group', { p_group_id: groupId }));
    },
    async setRole(groupId, userId, role) {
      check(
        await supabase.rpc('set_member_role', { p_group_id: groupId, p_user_id: userId, p_role: role }),
      );
    },
    async removeMember(groupId, userId) {
      check(await supabase.rpc('remove_member', { p_group_id: groupId, p_user_id: userId }));
    },
  },

  sessions: {
    async listOpen(groupId) {
      const rows = unwrap(
        await supabase
          .from('sessions')
          .select('*, plan:plans(*)')
          .eq('group_id', groupId)
          .in('status', ['scheduled', 'active']),
      );
      return rows
        .flatMap((r) => toSessionWithPlan(r))
        .sort((a, b) =>
          a.status !== b.status
            ? a.status === 'active'
              ? -1
              : 1
            : new Date(a.plan.starts_at).getTime() - new Date(b.plan.starts_at).getTime(),
        );
    },
    async activeGroupIds(groupIds) {
      if (groupIds.length === 0) return new Set();
      const rows = unwrap(
        await supabase.from('sessions').select('group_id').eq('status', 'active').in('group_id', groupIds),
      );
      return new Set(rows.map((r) => r.group_id));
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
          .select('user_id, joined_at, location_sharing')
          .eq('session_id', sessionId)
          .is('left_at', null)
          .order('joined_at'),
      );
      if (rows.length === 0) return [];
      const profiles = unwrap(
        await supabase
          .from('profiles')
          .select('id, display_name')
          .in(
            'id',
            rows.map((r) => r.user_id),
          ),
      );
      const names = new Map(profiles.map((p) => [p.id, p.display_name]));
      return rows.map((r) => ({
        userId: r.user_id,
        displayName: names.get(r.user_id) ?? 'Someone',
        joinedAt: r.joined_at,
        locationSharing: toSharingState(r.location_sharing),
      }));
    },
    async createPlan({ groupId, title, placeName, startsAt, expectedEndAt }) {
      const row = unwrap(
        await supabase.rpc('create_plan', {
          p_group_id: groupId,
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
    async join(sessionId) {
      check(await supabase.rpc('join_session', { p_session_id: sessionId }));
    },
    async leave(sessionId) {
      check(await supabase.rpc('leave_session', { p_session_id: sessionId }));
    },
    async end(sessionId) {
      check(await supabase.rpc('end_session', { p_session_id: sessionId }));
    },
    async cancel(sessionId) {
      check(await supabase.rpc('cancel_plan', { p_session_id: sessionId }));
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
