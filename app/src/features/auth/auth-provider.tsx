import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { api, type AuthUser, type Profile } from '@/services';

export type AuthStatus =
  | 'loading' // reading the saved session or profile
  | 'signedOut'
  | 'needsProfile' // signed in, but hasn't finished signup (name, 18+, campus)
  | 'profileError' // signed in, but the profile couldn't be loaded (e.g., offline)
  | 'needsPassword' // set up, but hasn't chosen a password yet (signed in with a code)
  | 'ready';

type AuthState = {
  status: AuthStatus;
  user: AuthUser | null;
  profile: Profile | null;
  /** Re-reads the profile (e.g., after finishing signup or to retry). */
  refreshProfile: () => Promise<void>;
};

/** Profile load result, tagged with the user it belongs to so stale results are ignored. */
type ProfileResult = { userId: string; profile: Profile | null; failed: boolean };

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  // undefined = not read yet; null = signed out.
  const [user, setUser] = useState<AuthUser | null | undefined>(undefined);
  const [result, setResult] = useState<ProfileResult | null>(null);

  useEffect(() => {
    let active = true;
    void api.auth.getUser().then((u) => {
      if (active) setUser((prev) => (prev === undefined ? u : prev));
    });
    const unsubscribe = api.auth.onChange((u) => {
      // Keep the same object unless something the app uses changed (avoids reloading the profile).
      setUser((prev) => (prev?.id === u?.id && prev?.hasPassword === u?.hasPassword ? prev : u));
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const loadProfile = useCallback(
    (userId: string) =>
      api.profiles.getMine().then(
        (profile) => setResult({ userId, profile, failed: false }),
        () => setResult({ userId, profile: null, failed: true }),
      ),
    [],
  );

  const userId = user?.id ?? null;
  useEffect(() => {
    if (userId === null) return;
    api.profiles.getMine().then(
      (profile) => setResult({ userId, profile, failed: false }),
      () => setResult({ userId, profile: null, failed: true }),
    );
  }, [userId]);

  const refreshProfile = useCallback(async () => {
    if (userId !== null) await loadProfile(userId);
  }, [userId, loadProfile]);

  const value = useMemo<AuthState>(() => {
    // Only trust a profile result that belongs to the current user.
    const current = result && userId !== null && result.userId === userId ? result : null;
    let status: AuthStatus;
    if (user === undefined) status = 'loading';
    else if (user === null) status = 'signedOut';
    else if (!current) status = 'loading';
    else if (current.profile) status = user.hasPassword ? 'ready' : 'needsPassword';
    else status = current.failed ? 'profileError' : 'needsProfile';
    return { status, user: user ?? null, profile: current?.profile ?? null, refreshProfile };
  }, [user, userId, result, refreshProfile]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
