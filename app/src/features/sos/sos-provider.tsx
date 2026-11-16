// App-wide SOS state: the outbox (send + retry), and keeping your open SOS's location and
// battery fresh while the app is open.
//
// Background updates need "Always" location and a development build; in Expo Go the
// location updates while the app is open, and the SOS screen says how old it is.
import * as Crypto from 'expo-crypto';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/features/auth/auth-provider';
import { api } from '@/services';

import { SosOutbox, type OutboxEvent } from './outbox';
import { batteryLevel, freshFix, quickFix } from './payload';

/** How often your open SOS gets a fresh location while the app is open. */
const UPDATE_EVERY_MS = 30_000;

type SosContext = {
  /** Saves and sends an SOS to a night. Returns its id right away (before it's sent). */
  send: (sessionId: string) => Promise<string>;
  /** Still waiting to reach the server (no signal). */
  pendingIds: ReadonlySet<string>;
  /** The server already had an open SOS for you: local id -> that SOS. */
  mergedInto: ReadonlyMap<string, string>;
  /** Couldn't be sent and won't be retried (e.g. the night ended). */
  failures: ReadonlyMap<string, string>;
  /** Call after resolving, so location updates stop. */
  refreshMine: () => void;
};

const Ctx = createContext<SosContext | null>(null);

export function useSos(): SosContext {
  const value = useContext(Ctx);
  if (!value) throw new Error('useSos must be used inside SosProvider');
  return value;
}

function storage() {
  // expo-sqlite's localStorage (installed in services/supabase.ts). Missing in tests.
  return typeof localStorage !== 'undefined'
    ? localStorage
    : { getItem: () => null, setItem: () => undefined };
}

export function SosProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const outbox = useMemo(() => new SosOutbox(api.sos, storage()), []);
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(() => new Set(outbox.pending().map((p) => p.id)));
  const [mergedInto, setMergedInto] = useState<ReadonlyMap<string, string>>(new Map());
  const [failures, setFailures] = useState<ReadonlyMap<string, string>>(new Map());
  const [mine, setMine] = useState<string[]>([]);
  const active = useRef(AppState.currentState === 'active');

  const syncPending = useCallback(() => setPendingIds(new Set(outbox.pending().map((p) => p.id))), [outbox]);

  const refreshMine = useCallback(() => {
    void api.sos.listMineOpen().then(
      (list) => setMine(list.map((s) => s.id)),
      () => undefined,
    );
  }, []);

  // A fresh location right after sending, then every 30 s while it's open.
  const updateNow = useCallback(async (ids: string[]) => {
    if (ids.length === 0) return;
    const [fix, battery] = await Promise.all([freshFix(), batteryLevel()]);
    if (!fix) return;
    const stillOpen = await Promise.all(
      ids.map((id) => api.sos.update(id, fix, battery).then((open) => (open ? id : null), () => id)),
    );
    setMine((current) => current.filter((id) => !ids.includes(id) || stillOpen.includes(id)));
  }, []);

  useEffect(() => {
    const off = outbox.subscribe((e: OutboxEvent) => {
      syncPending();
      if (e.type === 'sent') {
        if (e.sosId !== e.localId) setMergedInto((m) => new Map(m).set(e.localId, e.sosId));
        setMine((m) => (m.includes(e.sosId) ? m : [...m, e.sosId]));
        void updateNow([e.sosId]);
      } else {
        setFailures((f) => new Map(f).set(e.localId, e.message));
      }
    });
    return () => {
      off();
      outbox.dispose();
    };
  }, [outbox, syncPending, updateNow]);

  // Signed in: send anything left over (app was closed with no signal) and pick up an open SOS.
  useEffect(() => {
    if (status !== 'ready') return;
    void outbox.flush().finally(syncPending);
    refreshMine();
  }, [status, outbox, syncPending, refreshMine]);

  // Back in the foreground: retry right away instead of waiting for the backoff.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      active.current = state === 'active';
      if (state === 'active' && status === 'ready') void outbox.flush().finally(syncPending);
    });
    return () => sub.remove();
  }, [outbox, status, syncPending]);

  useEffect(() => {
    if (mine.length === 0) return;
    const timer = setInterval(() => {
      if (active.current) void updateNow(mine);
    }, UPDATE_EVERY_MS);
    return () => clearInterval(timer);
  }, [mine, updateNow]);

  const send = useCallback(
    async (sessionId: string) => {
      const id = Crypto.randomUUID();
      // Never wait on GPS: last known position now, a fresh one right after it's sent.
      const [fix, battery] = await Promise.all([quickFix(), batteryLevel()]);
      setPendingIds((p) => new Set(p).add(id));
      void outbox.add({ id, sessionId, fix, batteryLevel: battery, triggeredAt: new Date() }).finally(syncPending);
      return id;
    },
    [outbox, syncPending],
  );

  const value = useMemo(
    () => ({ send, pendingIds, mergedInto, failures, refreshMine }),
    [send, pendingIds, mergedInto, failures, refreshMine],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
