// Loads Activity for the tab screen and the tab bar badge. Refreshes every 30 seconds while
// the app is open. "Seen" is remembered on this phone only (localStorage via expo-sqlite).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/features/auth/auth-provider';
import { api, toApiError } from '@/services';

import { buildActivity, unseenCount, type ActivityFeed, type JoinRequest } from './format';

const POLL_MS = 30_000;
const SEEN_KEY = 'activity.seenAt';

function readSeen(): string | null {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
}

function writeSeen(iso: string) {
  try {
    localStorage.setItem(SEEN_KEY, iso);
  } catch {
    // Not fatal: the badge just counts a little more next time.
  }
}

async function loadFeed(myUserId: string | null): Promise<ActivityFeed> {
  const [nights, invites, friends, alerts] = await Promise.all([
    api.sessions.listMine(),
    api.invites.listMine(),
    api.friends.overview(),
    api.activity.listMine(),
  ]);
  // Join requests waiting for you, in nights you host or co-host.
  const managed = nights.filter(
    (n) => (n.myRole === 'host' || n.myRole === 'cohost') && (n.status === 'scheduled' || n.status === 'active'),
  );
  const perNight = await Promise.all(
    managed.map((n) =>
      api.invites
        .listForNight(n.id)
        .then((list) =>
          list.filter((i) => i.status === 'awaiting_host').map((invite): JoinRequest => ({ invite, nightTitle: n.plan.title })),
        )
        // One night failing shouldn't hide the rest of Activity.
        .catch((): JoinRequest[] => []),
    ),
  );
  return buildActivity({ alerts, invites, joinRequests: perNight.flat(), friendRequests: friends.incoming }, myUserId);
}

type ActivityState = {
  feed: ActivityFeed | undefined;
  error: string | null;
  loading: boolean;
  /** Number for the tab badge. */
  unseen: number;
  /** Things you can act on (invites, join requests, friend requests). */
  needsYouCount: number;
  reload: () => Promise<void>;
  /** Call while Activity is on screen: clears the badge for what you've seen. */
  markSeen: () => void;
};

const ActivityContext = createContext<ActivityState | null>(null);

export function ActivityProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [feed, setFeed] = useState<ActivityFeed | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [seenAt, setSeenAt] = useState<string | null>(readSeen);
  const running = useRef(false);

  // One load at a time (the poll, focus and pull-to-refresh can overlap).
  const reload = useCallback((): Promise<void> => {
    if (running.current) return Promise.resolve();
    running.current = true;
    return loadFeed(userId)
      .then(
        (next) => {
          setFeed(next);
          setError(null);
        },
        (e: unknown) => setError(toApiError(e).message),
      )
      .finally(() => {
        running.current = false;
        setLoading(false);
      });
  }, [userId]);

  // Load now, then every 30 s while the app is in the foreground.
  useEffect(() => {
    void reload();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void reload();
    }, POLL_MS);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void reload();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [reload]);

  const markSeen = useCallback(() => {
    const iso = new Date().toISOString();
    writeSeen(iso);
    setSeenAt(iso);
  }, []);

  const value = useMemo<ActivityState>(
    () => ({
      feed,
      error,
      loading,
      unseen: feed ? unseenCount(feed, seenAt) : 0,
      needsYouCount: feed?.needsYou.length ?? 0,
      reload,
      markSeen,
    }),
    [feed, error, loading, seenAt, reload, markSeen],
  );

  return <ActivityContext.Provider value={value}>{children}</ActivityContext.Provider>;
}

export function useActivity(): ActivityState {
  const ctx = useContext(ActivityContext);
  if (!ctx) throw new Error('useActivity must be used inside ActivityProvider');
  return ctx;
}
