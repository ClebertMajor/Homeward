// Supabase-backed implementation of Api. All writes go through server functions
// (RPC) that enforce the rules; reads are limited by Row Level Security.
import type { Api, AuthUser, GroupMember, GroupRole } from './api';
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

function toAuthUser(user: { id: string; email?: string } | null | undefined): AuthUser | null {
  return user ? { id: user.id, email: user.email ?? null } : null;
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
};
