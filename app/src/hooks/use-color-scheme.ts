// The app's light/dark look follows the time of day, not the phone's Dark Mode setting:
// light during the day, dark green at night (when people are out and screens are dimmed).
// One shared timer re-checks every minute and when the app comes back to the foreground.
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

export type Scheme = 'light' | 'dark';

/** Light from 7:00 AM up to 7:00 PM local time; dark otherwise. */
export const DAY_STARTS_HOUR = 7;
export const NIGHT_STARTS_HOUR = 19;

export function schemeForTime(d: Date): Scheme {
  const h = d.getHours();
  return h >= DAY_STARTS_HOUR && h < NIGHT_STARTS_HOUR ? 'light' : 'dark';
}

let current: Scheme = schemeForTime(new Date());
const listeners = new Set<() => void>();
let stop: (() => void) | null = null;

function refresh() {
  const next = schemeForTime(new Date());
  if (next === current) return;
  current = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!stop) {
    refresh();
    const timer = setInterval(refresh, 60_000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    stop = () => {
      clearInterval(timer);
      sub.remove();
    };
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && stop) {
      stop();
      stop = null;
    }
  };
}

const snapshot = () => current;

export function useColorScheme(): Scheme {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/**
 * How far the sun (by day) or moon (by night) is through its arc: 0 = just risen, 1 = setting.
 * Day runs DAY_STARTS_HOUR → NIGHT_STARTS_HOUR; night runs the other 12 hours, across midnight.
 */
export function skyProgress(d: Date): number {
  const minutes = d.getHours() * 60 + d.getMinutes();
  const dayStart = DAY_STARTS_HOUR * 60;
  const nightStart = NIGHT_STARTS_HOUR * 60;
  const dayLength = nightStart - dayStart;
  const nightLength = 24 * 60 - dayLength;
  const into = schemeForTime(d) === 'light' ? minutes - dayStart : (minutes - nightStart + 24 * 60) % (24 * 60);
  return Math.min(1, Math.max(0, into / (schemeForTime(d) === 'light' ? dayLength : nightLength)));
}
