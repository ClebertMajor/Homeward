// The app talks to the backend only through this interface, so screens and
// features can be tested with a fake implementation (see CLAUDE.md).
import type { Database } from './database.types';

type Tables = Database['public']['Tables'];

export type Campus = Pick<
  Tables['campuses']['Row'],
  'id' | 'name' | 'short_name' | 'security_phone' | 'security_phone_label'
>;
export type Profile = Tables['profiles']['Row'];
export type Group = Tables['groups']['Row'];
export type GroupRole = 'owner' | 'admin' | 'member';
export type GroupInvite = Tables['group_invites']['Row'];

export type GroupMember = {
  userId: string;
  displayName: string;
  role: GroupRole;
  joinedAt: string;
};

export type GroupSummary = Group & { myRole: GroupRole; memberCount: number };

export type AuthUser = { id: string; email: string | null };

export interface AuthApi {
  /** Emails a one-time sign-in code. Creates the account on first use. */
  sendCode(email: string): Promise<void>;
  verifyCode(email: string, code: string): Promise<void>;
  signOut(): Promise<void>;
  getUser(): Promise<AuthUser | null>;
  /** Returns an unsubscribe function. */
  onChange(listener: (user: AuthUser | null) => void): () => void;
}

export interface ProfileApi {
  listCampuses(): Promise<Campus[]>;
  getMine(): Promise<Profile | null>;
  /** birthDate is YYYY-MM-DD. Checked for 18+ on the server and not stored. */
  completeSignup(input: { displayName: string; birthDate: string; campusId: string }): Promise<Profile>;
  update(input: { displayName: string; campusId: string }): Promise<Profile>;
  deleteMyAccount(): Promise<void>;
}

export interface GroupsApi {
  listMine(): Promise<GroupSummary[]>;
  get(groupId: string): Promise<Group | null>;
  listMembers(groupId: string): Promise<GroupMember[]>;
  create(name: string): Promise<Group>;
  rename(groupId: string, name: string): Promise<Group>;
  /** Only visible to owners and admins. */
  listActiveInvites(groupId: string): Promise<GroupInvite[]>;
  createInvite(groupId: string): Promise<GroupInvite>;
  revokeInvite(inviteId: string): Promise<void>;
  /** Returns the joined group's id. */
  join(code: string): Promise<string>;
  leave(groupId: string): Promise<void>;
  setRole(groupId: string, userId: string, role: Exclude<GroupRole, 'owner'>): Promise<void>;
  removeMember(groupId: string, userId: string): Promise<void>;
}

export interface Api {
  auth: AuthApi;
  profiles: ProfileApi;
  groups: GroupsApi;
}
