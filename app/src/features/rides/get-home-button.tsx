// "Get home": pick Uber or Lyft and it opens with your saved Home as the destination.
// Tries the app first and falls back to the website. (A real build can check whether the
// apps are installed, via LSApplicationQueriesSchemes in app.config.ts; Expo Go can't, so
// we just try to open the app and fall back if that fails.)
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking } from 'react-native';

import { Button } from '@/components/button';
import { choose } from '@/components/choose';
import { quickFix } from '@/features/sos/payload';
import { api, toApiError } from '@/services';

import { rideUrls, type RideApp } from './links';

async function openFirst(urls: string[]): Promise<boolean> {
  for (const url of urls) {
    try {
      await Linking.openURL(url);
      return true;
    } catch {
      // Not installed (or the link was refused): try the next one.
    }
  }
  return false;
}

export async function openRide(app: RideApp, withHome: boolean): Promise<void> {
  const [home, fix] = await Promise.all([
    withHome ? api.home.get() : Promise.resolve(null),
    quickFix(), // pickup = where you are, if location is already allowed
  ]);
  const opened = await openFirst(rideUrls(app, home, fix));
  if (!opened) {
    Alert.alert('Couldn’t open it', `Open the ${app === 'uber' ? 'Uber' : 'Lyft'} app or website and set your destination there.`);
  }
}

function pickApp(withHome: boolean) {
  choose('Get a ride home', [
    { label: 'Uber', onPress: () => void openRide('uber', withHome) },
    { label: 'Lyft', onPress: () => void openRide('lyft', withHome) },
  ]);
}

/** "Get home": asks for Uber or Lyft and opens it with your saved Home (or offers to set one). */
export async function getHome(): Promise<void> {
  try {
    const home = await api.home.get();
    if (home) {
      pickApp(true);
      return;
    }
    Alert.alert('Where’s home?', 'Save it once and rides open with it filled in.', [
      { text: 'Set my Home', onPress: () => router.push('/home-place') },
      { text: 'Open without it', onPress: () => pickApp(false) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  } catch (e) {
    // No connection: still let them open a ride app.
    Alert.alert('Couldn’t load your Home', `${toApiError(e).message} You can still open a ride app.`, [
      { text: 'Open without it', onPress: () => pickApp(false) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }
}

export function GetHomeButton({ variant = 'secondary' }: { variant?: 'primary' | 'secondary' }) {
  const [busy, setBusy] = useState(false);

  async function start() {
    setBusy(true);
    try {
      await getHome();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button
      label="Get home"
      icon="car.fill"
      variant={variant}
      busy={busy}
      onPress={() => void start()}
      accessibilityHint="Opens Uber or Lyft with your Home as the destination"
    />
  );
}
