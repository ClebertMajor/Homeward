// A short-lived link to your own profile photo (the photos bucket is private).
import { useEffect, useState } from 'react';

import { api } from '@/services';

export function useMyPhotoUrl(path: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api.profiles.photoUrl(path ?? null).then(
      (next) => {
        if (live) setUrl(next);
      },
      () => {
        if (live) setUrl(null);
      },
    );
    return () => {
      live = false;
    };
  }, [path]);
  return url;
}
