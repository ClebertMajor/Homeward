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

export type AuthUser = {
  id: string;
  email: string | null;
  /** Whether they've set a password (new accounts start with a code, then add one). */
  hasPassword: boolean;
};

export interface AuthApi {
  /** Emails a one-time sign-in code. Creates the account on first use. */
  sendCode(email: string): Promise<void>;
  verifyCode(email: string, code: string): Promise<void>;
  signInWithPassword(email: string, password: string): Promise<void>;
  /** Sets or changes the signed-in user's password. */
  setPassword(password: string): Promise<void>;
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

export type Plan = Tables['plans']['Row'];
export type SessionStatus = 'scheduled' | 'active' | 'ended' | 'canceled';
export type SessionEndReason = 'ended_by_admin' | 'everyone_left' | 'timed_out';

export type Session = Omit<Tables['sessions']['Row'], 'status' | 'end_reason'> & {
  status: SessionStatus;
  end_reason: SessionEndReason | null;
};

/** A session together with its plan (what the group sees in lists). */
export type SessionWithPlan = Session & { plan: Plan };

export type LocationSharingState = 'off' | 'sharing' | 'paused';

export type SessionParticipant = {
  userId: string;
  displayName: string;
  joinedAt: string;
  locationSharing: LocationSharingState;
};

export interface SessionsApi {
  /** Active and upcoming (scheduled) sessions for a group, soonest first. */
  listOpen(groupId: string): Promise<SessionWithPlan[]>;
  /** Group ids (from the given list) that have a session going right now. */
  activeGroupIds(groupIds: string[]): Promise<Set<string>>;
  get(sessionId: string): Promise<SessionWithPlan | null>;
  /** People currently in the session (not those who left). */
  listParticipants(sessionId: string): Promise<SessionParticipant[]>;
  createPlan(input: {
    groupId: string;
    title: string;
    placeName: string | null;
    startsAt: Date;
    expectedEndAt: Date;
  }): Promise<Session>;
  start(sessionId: string): Promise<Session>;
  join(sessionId: string): Promise<void>;
  leave(sessionId: string): Promise<void>;
  /** Owners/admins only: ends it for everyone. */
  end(sessionId: string): Promise<void>;
  /** Creator or owner/admin, before it starts. */
  cancel(sessionId: string): Promise<void>;
}

/** One person's latest point in a session (the server keeps no history). */
export type SharedLocation = {
  userId: string;
  latitude: number;
  longitude: number;
  accuracyM: number | null;
  recordedAt: string;
};

/** A position reading from this phone, ready to send. Readings without an accuracy are dropped. */
export type LocationFix = {
  latitude: number;
  longitude: number;
  accuracyM: number;
  recordedAt: Date;
};

export interface LocationApi {
  /** Pausing or turning off always succeeds, even if the night already ended. */
  setSharing(sessionId: string, state: LocationSharingState): Promise<LocationSharingState>;
  /** Turns sharing off in every session and deletes your stored points. Returns sessions changed. */
  stopSharingEverywhere(): Promise<number>;
  /** Returns false if the server already has a newer point. */
  send(sessionId: string, fix: LocationFix): Promise<boolean>;
  /** Points you're allowed to see in a session (RLS decides). */
  listShared(sessionId: string): Promise<SharedLocation[]>;
  /** Active sessions where you're sharing right now. */
  mySharingSessionIds(): Promise<string[]>;
}

export interface Api {
  auth: AuthApi;
  profiles: ProfileApi;
  groups: GroupsApi;
  sessions: SessionsApi;
  location: LocationApi;
}
