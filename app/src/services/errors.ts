// Turns backend errors into short, friendly copy. Server functions raise stable
// message keys (see supabase/migrations/*.sql).

const MESSAGES: Record<string, string> = {
  age_requirement_not_met: 'You need to be 18 or older to use this app.',
  invalid_birth_date: 'That birth date doesn’t look right.',
  invalid_campus: 'Pick a campus from the list.',
  profile_already_exists: 'You’re already set up.',
  profile_required: 'Finish setting up your profile first.',
  not_authenticated: 'You’re signed out. Sign in and try again.',
  not_allowed: 'You don’t have permission to do that.',
  invalid_invite: 'That code didn’t work. The night may be over, or the person who shared it left. Ask for a new one.',
  night_full: 'That night out is full (10 people max).',
  already_out: 'You’re already out with another night. Leave that one first.',
  session_not_open: 'This night out is over.',
  invite_not_open: 'That invite isn’t open anymore.',
  not_friends: 'You can only invite friends in the app. Share your code with anyone else.',
  invalid_invite_list: 'Pick up to 20 friends at a time.',
  request_not_found: 'That friend request isn’t there anymore.',
  snooze_used: 'You already used your snooze tonight. Tap “I’m OK” instead.',
  check_in_missed: 'Your night was already told you missed a check-in. Tap “I’m OK” so they know you’re fine.',
  check_ins_off: 'Check-ins are off for you right now.',
  invalid_check_in_interval: 'Pick 15 minutes to 2 hours.',
  invalid_role_change: 'That role change isn’t allowed.',
  not_in_night: 'That person isn’t in this night anymore.',
  profile_not_found: 'We couldn’t find your profile.',
  invalid_plan_time: 'Check the times. A night out can run up to 18 hours, starting within the next 2 weeks.',
  session_not_active: 'This night out isn’t going right now.',
  invalid_eta: 'Pick a time in the next 3 hours.',
  invalid_seats: 'Pick 1 to 7 seats.',
  session_closed: 'This night out is over.',
  already_riding: 'You have a seat in someone’s car. Give it up first if you want to drive.',
  already_driving: 'That car is already on its way.',
  too_few_seats: 'You have more riders than that. Take someone out first.',
  you_are_driving: 'You’re driving, so you can’t also ride.',
  not_a_driver: 'They’re not driving anymore.',
  car_full: 'That car is full.',
  rider_is_driving: 'They’re driving tonight.',
  riding_with_someone_else: 'They already have a seat in another car.',
  not_riding: 'You don’t have a seat in a car right now.',
  riders_not_in_car: 'Someone isn’t in the car yet.',
  say_leaving_first: 'Tap “Leaving soon” first so your riders know to get in.',
  session_not_startable: 'This plan can’t be started anymore.',
  invalid_sharing_state: 'That sharing option isn’t available.',
  not_in_session: 'Join tonight first, then you can share your location.',
  not_sharing: 'Location sharing is off for you right now.',
  invalid_location: 'Your phone’s location looked off, so it wasn’t sent.',
  own_sos: 'That’s your own SOS. Mark yourself safe when you are.',
  sos_not_active: 'This SOS is already over.',
  invalid_response: 'Pick one of the replies.',
  invalid_outcome: 'Pick “I’m safe” or “False alarm”.',
  invalid_sos: 'Something went wrong with that SOS. Call for help directly.',
  invalid_home_name: 'Give your Home a name, like your dorm and building (up to 60 characters).',
  invalid_phone: 'Enter a US mobile number with area code, like (225) 555-0123.',
  invalid_contact_name: 'Add their name (up to 40 characters).',
  too_many_contacts: 'You can have up to 5 emergency contacts.',
  contact_exists: 'That number is already one of your contacts.',
  contact_not_pending: 'They already answered, so there’s nothing to resend.',
  consent_sent_recently: 'You just sent them a text. Give them a few minutes before sending another.',
  session_not_cancelable: 'This night already started, so it can’t be canceled. The host can end it instead.',
};

export class ApiError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

type ErrorLike = { message?: unknown; code?: unknown; status?: unknown; name?: unknown };

/** Maps a Supabase/PostgREST/Auth error (or anything thrown) to an ApiError. */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  const e: ErrorLike = typeof error === 'object' && error !== null ? (error as ErrorLike) : {};
  const raw = typeof e.message === 'string' ? e.message : '';
  const authCode = typeof e.code === 'string' ? e.code : '';

  if (raw in MESSAGES) return new ApiError(raw, MESSAGES[raw] ?? raw);

  if (authCode === 'invalid_credentials' || /invalid login credentials/i.test(raw)) {
    return new ApiError(
      'invalid_credentials',
      'Wrong email or password. New here, or never set a password? Use “Email me a code” instead.',
    );
  }
  if (authCode === 'weak_password') {
    return new ApiError('weak_password', 'Pick a longer password: at least 8 characters.');
  }
  if (authCode === 'same_password') {
    return new ApiError('same_password', 'That’s already your password. Pick a new one.');
  }
  if (authCode === 'otp_expired' || /token has expired or is invalid/i.test(raw)) {
    return new ApiError('bad_code', 'That code is wrong or expired. Check it, or send a new one.');
  }
  if (authCode === 'over_email_send_rate_limit' || e.status === 429) {
    return new ApiError('rate_limited', 'Too many tries. Wait a minute and try again.');
  }
  if (/sending .*email/i.test(raw)) {
    return new ApiError('email_failed', 'We couldn’t send the email right now. Try again in a minute.');
  }
  // supabase-js uses AuthRetryableFetchError for both "no connection" (status 0)
  // and server errors (5xx); only the first is the user's connection.
  const status = typeof e.status === 'number' ? e.status : undefined;
  if (/network request failed|fetch failed/i.test(raw) || (e.name === 'AuthRetryableFetchError' && !status)) {
    return new ApiError('offline', 'Can’t reach the server. Check your connection.');
  }
  if (status !== undefined && status >= 500) {
    return new ApiError('server', 'Our server had a problem. Try again in a minute.');
  }
  return new ApiError('unknown', 'Something went wrong. Try again.');
}
