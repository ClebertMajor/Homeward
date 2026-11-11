import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { toApiError } from '@/services';

type State<T> = { data: T | undefined; error: string | null; loading: boolean };

/**
 * Loads data when the screen comes into view (and again each time it's revisited),
 * so lists stay fresh after actions on other screens. Keeps showing old data while
 * refreshing and if a refresh fails.
 */
export function useFocusLoad<T>(load: () => Promise<T>) {
  const [state, setState] = useState<State<T>>({ data: undefined, error: null, loading: true });

  const reload = useCallback(
    () =>
      load().then(
        (data) => setState({ data, error: null, loading: false }),
        (e: unknown) => setState((s) => ({ ...s, error: toApiError(e).message, loading: false })),
      ),
    [load],
  );

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  return { ...state, reload };
}
