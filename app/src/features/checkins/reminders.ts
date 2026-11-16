// Phone-side check-in reminders (local notifications; these work in Expo Go).
//
// The server owns the timers and the escalation. These reminders are an extra so your
// phone nudges you even when the app is closed, with or without signal. Server pushes
// (push.ts) cover alerts about other people; the server skips pushing these reminders to
// phones that schedule them here. They're rescheduled from the server's due time whenever the app loads a night,
// and cancelled for nights you're no longer in.
//
// Lock-screen text never includes locations.
import * as Notifications from 'expo-notifications';
import { Alert } from 'react-native';

import { GRACE_MINUTES, NIGHT_TOLD_AFTER_MINUTES } from './format';

const PREFIX = 'checkin:';
const MINUTE = 60_000;

export type ReminderNight = { sessionId: string; title: string; dueAt: string | null };

/** Show reminders as banners even while the app is open. Call once at startup. */
export function configureReminderDisplay(): void {
  // Not available in the web preview; harmless to skip.
  if (typeof Notifications.setNotificationHandler !== 'function') return;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

export async function remindersAllowed(): Promise<boolean> {
  try {
    return (await Notifications.getPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

/** Explains first, then asks iOS. Returns whether reminders are allowed. */
export async function askForReminders(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) {
    Alert.alert('Notifications are off', 'To get check-in reminders and alerts, turn on notifications for this app in Settings.');
    return false;
  }
  const go = await new Promise<boolean>((resolve) =>
    Alert.alert(
      'Get check-in alerts?',
      'Your phone will remind you when it’s time to check in, and let you know if someone in your night misses one, even if the app is closed. Your phone will ask for permission next.',
      [
        { text: 'Not now', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Continue', onPress: () => resolve(true) },
      ],
    ),
  );
  if (!go) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

function ids(sessionId: string) {
  return { due: `${PREFIX}${sessionId}:due`, late: `${PREFIX}${sessionId}:late` };
}

async function schedule(identifier: string, at: Date, title: string, body: string, sessionId: string) {
  await Notifications.scheduleNotificationAsync({
    identifier,
    content: { title, body, data: { sessionId }, sound: true },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at },
  });
}

/** Reschedules one night's reminders from its due time (null cancels them). Never throws. */
export async function syncReminder(night: ReminderNight): Promise<void> {
  try {
    await syncReminderUnsafe(night);
  } catch {
    // Reminders are an extra (e.g., not supported in the web preview); the server still escalates.
  }
}

async function syncReminderUnsafe(night: ReminderNight): Promise<void> {
  const { due, late } = ids(night.sessionId);
  await Promise.all([
    Notifications.cancelScheduledNotificationAsync(due),
    Notifications.cancelScheduledNotificationAsync(late),
  ]);
  if (!night.dueAt || !(await remindersAllowed())) return;

  const dueAt = new Date(night.dueAt);
  const lateAt = new Date(dueAt.getTime() + GRACE_MINUTES * MINUTE);
  const now = Date.now();
  if (dueAt.getTime() > now + 5_000) {
    await schedule(due, dueAt, 'Time to check in', `Tap to let ${night.title} know you’re OK.`, night.sessionId);
  }
  if (lateAt.getTime() > now + 5_000) {
    const left = NIGHT_TOLD_AFTER_MINUTES - GRACE_MINUTES;
    await schedule(
      late,
      lateAt,
      'You missed a check-in',
      `Your night will be told in ${left} minutes unless you check in.`,
      night.sessionId,
    );
  }
}

/** Syncs every live night you're in and cancels reminders for nights you're not. Never throws. */
export async function syncAllReminders(nights: ReminderNight[]): Promise<void> {
  try {
    await syncAllUnsafe(nights);
  } catch {
    // See syncReminder.
  }
}

async function syncAllUnsafe(nights: ReminderNight[]): Promise<void> {
  const keep = new Set(nights.map((n) => n.sessionId));
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const stale = scheduled.filter((n) => {
    if (!n.identifier.startsWith(PREFIX)) return false;
    const sessionId = n.identifier.slice(PREFIX.length).split(':')[0] ?? '';
    return !keep.has(sessionId);
  });
  await Promise.all(stale.map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
  await Promise.all(nights.map((n) => syncReminderUnsafe(n)));
}

/** The night a tapped reminder belongs to, if any. */
export function sessionIdFrom(response: Notifications.NotificationResponse): string | null {
  const value = response.notification.request.content.data?.sessionId;
  return typeof value === 'string' ? value : null;
}
