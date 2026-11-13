// Runs location sharing while the app is open: watches this phone's position and
// sends it to every active session where you've turned sharing on.
//
// Safety rules (see CLAUDE.md):
// - Nothing is watched or sent unless the server says you're sharing in an active session.
// - Pause / stop take effect on this phone immediately, before the server call returns.
// - Coordinates are never logged.
//
// Limits right now: foreground only. Expo Go can't run background location; that needs a
// development build (paid Apple Developer account) and a background task. When that lands,
// the "Always" permission is requested at session start, not here.
import * as Battery from 'expo-battery';
import * as Location from 'expo-location';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Alert, AppState, Linking } from 'react-native';

import { useAuth } from '@/features/auth/auth-provider';
import { api, toApiError, type LocationFix } from '@/services';

import { shouldSend, type LastSent } from './sharing';

/** How often the app re-checks with the server which sessions you're sharing in. */
const SYNC_INTERVAL_MS = 60_000;
/** How often the watcher considers sending the latest reading. */
const TICK_MS = 5_000;

type LocationSharing = {
  /** Active sessions where you're sharing. */
  sharingSessionIds: string[];
  /** When this phone last got a point to the server. */
  lastSentAt: Date | null;
  /** Something stopping updates (permission off, offline). Null when all is well. */
  problem: string | null;
  /** Asks for permission if needed. Returns false if sharing didn't turn on. */
  start(sessionId: string): Promise<boolean>;
  pause(sessionId: string): Promise<void>;
  stop(sessionId: string): Promise<void>;
  stopEverywhere(): Promise<void>;
  refresh(): Promise<void>;
};

const Context = createContext<LocationSharing | null>(null);

export function useLocationSharing(): LocationSharing {
  const value = useContext(Context);
  if (!value) throw new Error('useLocationSharing must be used inside LocationSharingProvider');
  return value;
}

function ask(title: string, message: string, actionLabel: string): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: 'Not now', style: 'cancel', onPress: () => resolve(false) },
      { text: actionLabel, onPress: () => resolve(true) },
    ]);
  });
}

/** Asks for "While Using" permission, explaining first. Returns whether it's granted. */
async function ensureForegroundPermission(): Promise<boolean> {
  const current = await Location.getForegroundPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) {
    const open = await ask(
      'Location is off for this app',
      'To share where you are tonight, turn on location in Settings. Choose “While Using the App”.',
      'Open Settings',
    );
    if (open) void Linking.openSettings();
    return false;
  }
  const go = await ask(
    'Share your location tonight?',
    'Only people who joined tonight can see it. You can pause or stop anytime, and it’s deleted when the night ends. Your phone will ask for permission next.',
    'Continue',
  );
  if (!go) return false;
  const result = await Location.requestForegroundPermissionsAsync();
  return result.granted;
}

function toFix(loc: Location.LocationObject): LocationFix | null {
  const { latitude, longitude, accuracy } = loc.coords;
  if (accuracy === null || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return { latitude, longitude, accuracyM: accuracy, recordedAt: new Date(loc.timestamp) };
}

export function LocationSharingProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const signedIn = status === 'ready';
  const lowPowerMode = Battery.useLowPowerMode();
  const [sharingSessionIds, setSharingSessionIds] = useState<string[]>([]);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const [lastSentAt, setLastSentAt] = useState<Date | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const idsRef = useRef<string[]>([]);
  const latestFix = useRef<LocationFix | null>(null);
  const lastSent = useRef<LastSent | null>(null);
  const sending = useRef(false);
  // Pauses/stops the server hasn't confirmed yet (e.g., no signal). They win over what the
  // server says, and are retried on every sync, so sharing never silently turns back on.
  const pendingOff = useRef(new Map<string, 'paused' | 'off'>());
  const pendingStopAll = useRef(false);

  const setIds = useCallback((ids: string[]) => {
    idsRef.current = ids;
    setSharingSessionIds(ids);
    if (ids.length === 0) {
      // Forget the last reading so nothing stale is sent if sharing turns back on.
      latestFix.current = null;
      lastSent.current = null;
      setProblem(null);
    }
  }, []);

  const refresh = useCallback(async () => {
    if (!signedIn) return;
    try {
      if (pendingStopAll.current) {
        await api.location.stopSharingEverywhere();
        pendingStopAll.current = false;
        pendingOff.current.clear();
      }
      for (const [id, state] of [...pendingOff.current]) {
        await api.location.setSharing(id, state);
        pendingOff.current.delete(id);
      }
      const ids = await api.location.mySharingSessionIds();
      setIds(pendingStopAll.current ? [] : ids.filter((id) => !pendingOff.current.has(id)));
    } catch {
      // Keep the last known list (pending stops stay applied); the next sync retries.
    }
  }, [signedIn, setIds]);

  // Track foreground/background.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => setAppActive(next === 'active'));
    return () => sub.remove();
  }, []);

  // Sync with the server on sign-in, on returning to the app, and every minute.
  useEffect(() => {
    if (!signedIn || !appActive) return;
    void refresh();
    const timer = setInterval(() => void refresh(), SYNC_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [signedIn, appActive, refresh]);

  const flush = useCallback(async () => {
    const ids = idsRef.current;
    const fix = latestFix.current;
    const now = new Date();
    if (sending.current || ids.length === 0 || !shouldSend(fix, lastSent.current, now, lowPowerMode)) return;
    sending.current = true;
    try {
      const results = await Promise.allSettled(ids.map((id) => api.location.send(id, fix)));
      const failures = results.flatMap((r) => (r.status === 'rejected' ? [toApiError(r.reason)] : []));
      if (failures.length < results.length) {
        lastSent.current = { recordedAt: fix.recordedAt, sentAt: now };
        setLastSentAt(now);
      }
      if (failures.some((e) => e.code === 'not_sharing')) {
        // Paused elsewhere, left, or the night ended: re-sync instead of retrying.
        void refresh();
      }
      const shown = failures.find((e) => e.code !== 'not_sharing');
      setProblem(
        shown ? (shown.code === 'offline' ? 'Can’t reach the server. We’ll keep trying.' : shown.message) : null,
      );
    } finally {
      sending.current = false;
    }
  }, [lowPowerMode, refresh]);

  // Watch position only while sharing somewhere and the app is open.
  const watching = signedIn && appActive && sharingSessionIds.length > 0;
  useEffect(() => {
    if (!watching) return;
    let cancelled = false;
    let subscription: Location.LocationSubscription | null = null;

    void (async () => {
      const permission = await Location.getForegroundPermissionsAsync();
      if (cancelled) return;
      if (!permission.granted) {
        setProblem('Location permission is off, so your location isn’t updating. Turn it on in Settings.');
        return;
      }
      try {
        const sub = await Location.watchPositionAsync(
          { accuracy: lowPowerMode ? Location.Accuracy.Balanced : Location.Accuracy.High, distanceInterval: 0 },
          (loc) => {
            latestFix.current = toFix(loc) ?? latestFix.current;
            void flush();
          },
          () => setProblem('Your phone couldn’t get a location fix. We’ll keep trying.'),
        );
        if (cancelled) sub.remove();
        else subscription = sub;
      } catch {
        if (!cancelled) setProblem('Your phone couldn’t start location updates. Try reopening the app.');
      }
    })();

    const timer = setInterval(() => void flush(), TICK_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
      subscription?.remove();
    };
  }, [watching, lowPowerMode, flush]);

  const start = useCallback(
    async (sessionId: string) => {
      if (!(await ensureForegroundPermission())) return false;
      try {
        if (pendingStopAll.current) {
          await api.location.stopSharingEverywhere();
          pendingStopAll.current = false;
          pendingOff.current.clear();
        }
        await api.location.setSharing(sessionId, 'sharing');
        pendingOff.current.delete(sessionId);
      } catch (e) {
        Alert.alert('Couldn’t start sharing', toApiError(e).message);
        return false;
      }
      setIds([...new Set([...idsRef.current, sessionId])]);
      void refresh();
      return true;
    },
    [refresh, setIds],
  );

  const turnOff = useCallback(
    async (sessionId: string, state: 'paused' | 'off') => {
      // Stop on this phone first, so nothing more is sent even if the network is down.
      setIds(idsRef.current.filter((id) => id !== sessionId));
      pendingOff.current.set(sessionId, state);
      try {
        await api.location.setSharing(sessionId, state);
        pendingOff.current.delete(sessionId);
      } catch (e) {
        Alert.alert(
          state === 'paused' ? 'Couldn’t pause on the server' : 'Couldn’t stop on the server',
          `Your phone stopped sending. Your last spot may stay visible until you’re back online; we’ll keep trying. ${toApiError(e).message}`,
        );
      }
      void refresh();
    },
    [refresh, setIds],
  );

  const stopEverywhere = useCallback(async () => {
    setIds([]);
    pendingStopAll.current = true;
    try {
      await api.location.stopSharingEverywhere();
      pendingStopAll.current = false;
      pendingOff.current.clear();
    } catch (e) {
      Alert.alert(
        'Couldn’t reach the server',
        `Your phone stopped sending. Your last spot may stay visible until you’re back online; we’ll keep trying. ${toApiError(e).message}`,
      );
    }
    void refresh();
  }, [refresh, setIds]);

  const value = useMemo<LocationSharing>(
    () => ({
      // Signed out means not sharing, whatever was last loaded.
      sharingSessionIds: signedIn ? sharingSessionIds : [],
      lastSentAt,
      problem,
      start,
      pause: (id) => turnOff(id, 'paused'),
      stop: (id) => turnOff(id, 'off'),
      stopEverywhere,
      refresh,
    }),
    [signedIn, sharingSessionIds, lastSentAt, problem, start, turnOff, stopEverywhere, refresh],
  );

  return <Context.Provider value={value}>{children}</Context.Provider>;
}
