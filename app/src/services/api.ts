// The app talks to the backend only through this interface, so screens and
// features can be tested with a fake implementation (see CLAUDE.md).
import type { AvatarColor } from '@/features/profile/format';

import type { Database } from './database.types';

type Tables = Database['public']['Tables'];

export type Campus = Pick<
  Tables['campuses']['Row'],
  'id' | 'name' | 'short_name' | 'security_phone' | 'security_phone_label' | 'center_lat' | 'center_lng'
>;
export type Profile = Tables['profiles']['Row'];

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
  /** Status/bio (null clears it) and avatar color (null = default). */
  updateDetails(input: { bio: string | null; avatarColor: AvatarColor | null }): Promise<Profile>;
  /** Uploads a picked image as your profile photo (replacing any old one). */
  setPhoto(image: { uri: string; mimeType: string | null }): Promise<Profile>;
  removePhoto(): Promise<Profile>;
  /** A short-lived link to a profile photo, or null if there isn't one or you can't see it. */
  photoUrl(path: string | null): Promise<string | null>;
  /** Your phone number (+1XXXXXXXXXX) for SOS calls, or null. Only you see it outside an SOS. */
  getMyPhone(): Promise<string | null>;
  /** Null clears it. Throws invalid_phone. */
  setMyPhone(phone: string | null): Promise<void>;
  deleteMyAccount(): Promise<void>;
}

/** Someone you can see. Photo, color and bio are filled in where a screen shows them. */
export type Person = {
  userId: string;
  displayName: string;
  avatarColor?: AvatarColor | null;
  /** Short-lived link to their profile photo. */
  photoUrl?: string | null;
  bio?: string | null;
};

// ---------------------------------------------------------------------------
// Nights out
// ---------------------------------------------------------------------------

export type Plan = Tables['plans']['Row'];
export type SessionStatus = 'scheduled' | 'active' | 'ended' | 'canceled';
export type SessionEndReason = 'ended_by_admin' | 'everyone_left' | 'timed_out';
/** host and cohost are "managers": they end/cancel, remove people, and approve invites. */
export type NightRole = 'host' | 'cohost' | 'member';

export type Session = Omit<Tables['sessions']['Row'], 'status' | 'end_reason'> & {
  status: SessionStatus;
  end_reason: SessionEndReason | null;
};

/** A night out: its session (lifecycle) together with its plan (name, place, times). */
export type SessionWithPlan = Session & { plan: Plan };

/** A night you're in, for the home screen. */
export type NightSummary = SessionWithPlan & {
  myRole: NightRole;
  peopleCount: number;
  /** Your next check-in (null if off or not live). */
  myCheckInDueAt: string | null;
  /** Someone in the night missed a check-in and hasn't checked in since. */
  someoneMissed: boolean;
};

export type LocationSharingState = 'off' | 'sharing' | 'paused';

/** 0 = fine, 1 = reminded, 2 = reminded again, 3 = the night was told they missed it. */
export type CheckInStage = 0 | 1 | 2 | 3;

export type CheckInState = {
  enabled: boolean;
  /** Null when check-ins are off or the night isn't live. */
  dueAt: string | null;
  lastCheckedInAt: string | null;
  snoozeUsed: boolean;
  stage: CheckInStage;
};

export type TravelMode = 'walk' | 'uber' | 'lyft' | 'ride';

/** Someone on their way home: how, and about when. stage 1 = reminded at the ETA, 2 = the night was told. */
export type HeadingHome = { since: string; eta: string; travel: TravelMode; stage: 0 | 1 | 2 };

export type SessionParticipant = Person & {
  role: NightRole;
  joinedAt: string;
  locationSharing: LocationSharingState;
  checkIn: CheckInState;
  headingHome: HeadingHome | null;
};

export interface SessionsApi {
  /** Live and upcoming nights you're in, live first, then soonest. */
  listMine(): Promise<NightSummary[]>;
  get(sessionId: string): Promise<SessionWithPlan | null>;
  /** People currently in the night (not those who left). */
  listParticipants(sessionId: string): Promise<SessionParticipant[]>;
  /** You become the host. */
  create(input: { title: string; placeName: string | null; startsAt: Date; expectedEndAt: Date }): Promise<Session>;
  start(sessionId: string): Promise<Session>;
  leave(sessionId: string): Promise<void>;
  /** "I'm heading home": tells the night how and about when. You stay in until arrivedHome. Returns the ETA. */
  startHeadingHome(sessionId: string, travel: TravelMode, eta: Date): Promise<Date>;
  /** "Not yet": back to normal; check-ins restart. */
  cancelHeadingHome(sessionId: string): Promise<void>;
  /** "I'm home": tells the night, then leaves it. */
  arrivedHome(sessionId: string): Promise<void>;
  /** Host/co-host: ends it for everyone. */
  end(sessionId: string): Promise<void>;
  /** Host/co-host, before it starts. */
  cancel(sessionId: string): Promise<void>;
  /** Host only. */
  setRole(sessionId: string, userId: string, role: Exclude<NightRole, 'host'>): Promise<void>;
  /** Host removes anyone; co-hosts remove members. */
  remove(sessionId: string, userId: string): Promise<void>;
}

// ---------------------------------------------------------------------------
// Check-ins (timers and escalation run on the server)
// ---------------------------------------------------------------------------

export interface CheckInsApi {
  /** "I'm OK". Returns your next due time. */
  checkIn(sessionId: string): Promise<Date>;
  /** Once per night, +15 minutes. Returns your new due time. */
  snooze(sessionId: string): Promise<Date>;
  setEnabled(sessionId: string, enabled: boolean): Promise<void>;
  /**
   * Host/co-host: 15-120 minutes, 5-minute steps. Restarts running timers that aren't late yet.
   * Returns your own new due time (null if you have no running timer).
   */
  setInterval(sessionId: string, minutes: number): Promise<Date | null>;
}

// ---------------------------------------------------------------------------
// Push (the server sends; the phone only registers where to send)
// ---------------------------------------------------------------------------

export interface PushApi {
  /**
   * Registers this phone's Expo push token for your alerts. localReminders: this phone
   * schedules its own check-in reminders, so the server won't push duplicates of those.
   * Signing out unregisters it.
   */
  register(token: string, localReminders: boolean): Promise<void>;
}

// ---------------------------------------------------------------------------
// Invites
// ---------------------------------------------------------------------------

/**
 * awaiting_host: needs a host/co-host OK. pending: waiting for the invitee.
 * The rest are closed.
 */
export type InviteStatus = 'awaiting_host' | 'pending' | 'accepted' | 'declined' | 'rejected' | 'canceled';

export type NightInvite = {
  id: string;
  sessionId: string;
  invitee: Person;
  invitedBy: Person | null;
  /** True for a join request made with someone's code (vs. an in-app invite). */
  viaCode: boolean;
  status: InviteStatus;
  createdAt: string;
};

/** An invite addressed to you, with the night it's for. */
export type InviteForMe = NightInvite & { night: SessionWithPlan };

export type JoinResult = { sessionId: string; status: 'joined' | 'requested' };

export interface InvitesApi {
  /** Your personal code for a night you're in (created on first ask). */
  myCode(sessionId: string): Promise<string>;
  joinWithCode(code: string): Promise<JoinResult>;
  /** Friends only. Returns how many new invites were sent. */
  inviteFriends(sessionId: string, userIds: string[]): Promise<number>;
  /** Open invites and join requests for a night you're in. */
  listForNight(sessionId: string): Promise<NightInvite[]>;
  /** In-app invites waiting for your answer, and your own join requests waiting for a host. */
  listMine(): Promise<InviteForMe[]>;
  respond(inviteId: string, accept: boolean): Promise<void>;
  /** Host/co-host approves or turns down something waiting for them. */
  review(inviteId: string, approve: boolean): Promise<void>;
  /** Withdraw: whoever sent it, a host/co-host, or the requester. */
  cancel(inviteId: string): Promise<void>;
}

// ---------------------------------------------------------------------------
// Friends
// ---------------------------------------------------------------------------

export type FriendsOverview = {
  friends: Person[];
  /** Requests sent to you. */
  incoming: Person[];
  /** Requests you sent that are still open. */
  outgoing: Person[];
};

export interface FriendsApi {
  overview(): Promise<FriendsOverview>;
  /** People from your recent nights out who aren't friends yet (and have no open request). */
  suggestions(): Promise<Person[]>;
  /** Only works for people you've been out with. */
  request(userId: string): Promise<'pending' | 'accepted'>;
  respond(userId: string, accept: boolean): Promise<void>;
  /** Unfriend, or withdraw your request. */
  remove(userId: string): Promise<void>;
}

// ---------------------------------------------------------------------------
// Location
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// SOS (the server tells the night; the phone's cancel window runs before send)
// ---------------------------------------------------------------------------

export type SosStatus = 'active' | 'resolved' | 'false_alarm' | 'closed';
export type SosReply = 'on_my_way' | 'calling' | 'called_911';

export type SosResponseEntry = {
  userId: string;
  displayName: string;
  response: SosReply;
  updatedAt: string;
};

export type SosAlert = {
  id: string;
  sessionId: string;
  userId: string;
  displayName: string;
  status: SosStatus;
  /** Only while it's open. */
  location: { latitude: number; longitude: number; accuracyM: number | null; recordedAt: string } | null;
  /** 0-1, if the phone reported it. */
  batteryLevel: number | null;
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
  responses: SosResponseEntry[];
  /** People who opened it (other than the sender), oldest first. */
  seenBy: { userId: string; displayName: string; seenAt: string }[];
};

export type SosSend = {
  /** Made by the phone; retries reuse it so nobody is told twice. */
  id: string;
  sessionId: string;
  fix: LocationFix | null;
  batteryLevel: number | null;
  triggeredAt: Date;
};

export interface SosApi {
  /** Returns the id of your open SOS (an earlier one if you already had one open). */
  send(input: SosSend): Promise<string>;
  /** Fresh location/battery while it's open. False if it's no longer open. */
  update(id: string, fix: LocationFix, batteryLevel: number | null): Promise<boolean>;
  respond(id: string, reply: SosReply): Promise<void>;
  /** You opened someone else's SOS: stops the repeat alerts to you and tells the sender you saw it. */
  ack(id: string): Promise<void>;
  /** You, or a host/co-host. */
  resolve(id: string, outcome: 'resolved' | 'false_alarm'): Promise<void>;
  get(id: string): Promise<SosAlert | null>;
  /** The sender's phone number, to call them. Null if they didn't add one. Open SOS in your night only. */
  callerPhone(id: string): Promise<string | null>;
  /** Open SOS alerts in a night (RLS: only nights you're in). */
  listOpen(sessionId: string): Promise<SosAlert[]>;
  /** Your own open SOS alerts, in any night. */
  listMineOpen(): Promise<SosAlert[]>;
}

// ---------------------------------------------------------------------------
// Designated drivers (seats, "I'm in the car", nobody left behind)
// ---------------------------------------------------------------------------

/** offering: taking riders. leaving: told riders to get in. driving: on the way (everyone's heading home). */
export type DriverStatus = 'offering' | 'leaving' | 'driving';

export type Rider = Person & {
  inCarAt: string | null;
  /** The driver marked them in (vs. the rider tapping it). */
  markedByDriver: boolean;
};

export type Car = {
  driver: Person;
  seats: number;
  status: DriverStatus;
  leavingAt: string | null;
  drivingAt: string | null;
  /** Riders with a seat (left-behind riders aren't here). */
  riders: Rider[];
  /** People the driver left without; their seat is free. */
  leftBehind: Person[];
};

export interface DriversApi {
  /** Cars in a night you're in (RLS). */
  list(sessionId: string): Promise<Car[]>;
  /** "I'll drive", or change your seat count (1-7). */
  offer(sessionId: string, seats: number): Promise<void>;
  /** Step down yourself, or (host/co-host) remove a driver. Not once driving. */
  stop(sessionId: string, driverId?: string): Promise<void>;
  rideWith(sessionId: string, driverId: string): Promise<void>;
  leaveRide(sessionId: string): Promise<void>;
  /** Driver adds someone in the night to their car. */
  addRider(sessionId: string, riderId: string): Promise<void>;
  removeRider(sessionId: string, riderId: string): Promise<void>;
  /** Tells riders who aren't in yet to get in. */
  leavingSoon(sessionId: string): Promise<void>;
  /** Yourself, or (driver) one of your riders. */
  inTheCar(sessionId: string, riderId?: string): Promise<void>;
  /**
   * Everyone in the car heads home with this ETA. Throws riders_not_in_car unless
   * leaveBehind is true (then those riders and the night are told). Returns the ETA.
   */
  startDriving(sessionId: string, eta: Date, leaveBehind: boolean): Promise<Date>;
}

// ---------------------------------------------------------------------------
// Activity (alerts the server sent you during nights you're in)
// ---------------------------------------------------------------------------

/** Alerts about other people that show in Activity. Your own reminders stay on Home. */
export type ActivityKind =
  | 'sos'
  | 'sos_response'
  | 'sos_resolved'
  | 'check_in_missed'
  | 'check_in_ok'
  | 'heading_home'
  | 'got_home'
  | 'home_overdue'
  | 'dd_leaving'
  | 'dd_cancelled'
  | 'dd_not_in_car'
  | 'dd_left_behind';

export type ActivityAlert = {
  id: string;
  kind: ActivityKind;
  sessionId: string;
  nightTitle: string;
  /**
   * Who it's about (for SOS replies: who replied; for a resolved SOS: who resolved it;
   * driver alerts: the driver for leaving/cancelled, the rider for not in car/left behind).
   */
  subject: Person;
  createdAt: string;
  /** For SOS kinds: the SOS it belongs to. */
  sos: { id: string; userId: string; displayName: string; status: SosStatus; resolvedBy: string | null } | null;
  /** For sos_response: what they replied. */
  response: SosReply | null;
};

export interface ActivityApi {
  /** Your alerts, newest first. They're deleted when the night ends (no history). */
  listMine(): Promise<ActivityAlert[]>;
}

// ---------------------------------------------------------------------------
// Emergency contacts and texts (demo inbox until Twilio is set up)
// ---------------------------------------------------------------------------

export type ContactStatus = 'pending' | 'confirmed' | 'opted_out';

export type EmergencyContact = {
  id: string;
  name: string;
  /** E.164, e.g. +12255550101. */
  phone: string;
  status: ContactStatus;
  consentSentAt: string | null;
  confirmedAt: string | null;
  createdAt: string;
};

export type SmsMessage = {
  id: string;
  contactId: string | null;
  direction: 'outbound' | 'inbound';
  kind: string;
  body: string;
  /** Tracking link in an SOS text. */
  linkToken: string | null;
  createdAt: string;
};

/** 'demo': texts show in the in-app demo inbox; 'twilio': real texts. */
export type SmsMode = 'demo' | 'twilio';

export interface ContactsApi {
  list(): Promise<EmergencyContact[]>;
  /** Sends them a consent text. Throws contact_exists / too_many_contacts / invalid_phone. */
  add(name: string, phone: string): Promise<EmergencyContact>;
  remove(id: string): Promise<void>;
  /** Pending only, at most every 10 minutes. */
  resendConsent(id: string): Promise<void>;
  setMissedCheckInTexts(enabled: boolean): Promise<void>;
  smsMode(): Promise<SmsMode>;
  /** Texts to and from one of your contacts, oldest first. */
  messages(contactId: string): Promise<SmsMessage[]>;
  /** Demo only: play your contact's reply (YES / STOP / START / HELP). */
  demoReply(contactId: string, body: string): Promise<string>;
}

export type TrackingInfo = {
  name: string;
  status: SosStatus;
  sentAt: string;
  resolvedAt: string | null;
  location: { latitude: number; longitude: number; accuracyM: number | null; recordedAt: string } | null;
  batteryLevel: number | null;
  responses: { name: string; response: SosReply; at: string }[];
};

export interface TrackingApi {
  /** What an SOS tracking link shows (no sign-in). Null if the link is unknown or expired. */
  info(token: string): Promise<TrackingInfo | null>;
}

// ---------------------------------------------------------------------------
// Saved Home (for "Get home" ride links; only you can see it)
// ---------------------------------------------------------------------------

export type HomePlace = { name: string; latitude: number; longitude: number; updatedAt: string };

export interface HomeApi {
  get(): Promise<HomePlace | null>;
  set(name: string, latitude: number, longitude: number): Promise<HomePlace>;
  clear(): Promise<void>;
}

export interface Api {
  auth: AuthApi;
  profiles: ProfileApi;
  sessions: SessionsApi;
  checkIns: CheckInsApi;
  push: PushApi;
  invites: InvitesApi;
  friends: FriendsApi;
  location: LocationApi;
  sos: SosApi;
  drivers: DriversApi;
  activity: ActivityApi;
  contacts: ContactsApi;
  tracking: TrackingApi;
  home: HomeApi;
}
