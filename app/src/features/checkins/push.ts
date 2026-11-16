// Registers this phone for server-sent alerts (missed check-ins, "they're OK").
//
// The server sends every push (pg_cron + Expo's push service); the phone only tells it
// where to send. In Expo Go on iPhone this uses Expo Go's own Apple credentials, so it
// works for the test demo without a paid Apple account. A real build uses the same code.
//
// This phone also schedules its own check-in reminders (reminders.ts), so it registers
// with localReminders = true and the server won't push duplicates of those.
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import type { Api } from '@/services';

import { remindersAllowed } from './reminders';

function projectId(): string | undefined {
  const extra: unknown = Constants.expoConfig?.extra;
  const fromExtra =
    typeof extra === 'object' && extra !== null && 'eas' in extra
      ? (extra as { eas?: { projectId?: unknown } }).eas?.projectId
      : undefined;
  if (typeof fromExtra === 'string') return fromExtra;
  return Constants.easConfig?.projectId ?? undefined;
}

/**
 * Registers if notifications are already allowed (never asks; the check-in card asks with
 * an explanation first). Returns whether this phone is registered. Never throws.
 */
export async function registerForPush(api: Api): Promise<boolean> {
  try {
    if (Platform.OS === 'web' || !Device.isDevice) return false; // no push in previews/simulators
    if (!(await remindersAllowed())) return false;
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: projectId() });
    await api.push.register(token, true);
    return true;
  } catch {
    // Offline or Expo unreachable: try again next launch. Local reminders still work.
    return false;
  }
}
