// "I'm heading home": how (walking / Uber / Lyft / a ride) -> about when -> the night is
// told -> directions or the ride app opens. You stay in the night until "I'm home".
import { router } from 'expo-router';
import { Alert, Linking, Platform } from 'react-native';

import { pick } from '@/components/choose';
import { quickFix } from '@/features/sos/payload';
import { api, toApiError, type HomePlace, type TravelMode } from '@/services';

import { openRide } from './get-home-button';
import { estimateMinutes, etaChoices, walkingDirectionsUrl } from './heading-home';

const MODES: { travel: TravelMode; label: string }[] = [
  { travel: 'walk', label: 'Walking' },
  { travel: 'uber', label: 'Uber' },
  { travel: 'lyft', label: 'Lyft' },
  { travel: 'ride', label: 'Someone’s driving me' },
];

/** Opens walking directions or the ride app for how you're getting home. Never throws. */
export async function openDirections(travel: TravelMode, home: HomePlace | null): Promise<void> {
  try {
    if (travel === 'walk') {
      if (home) await Linking.openURL(walkingDirectionsUrl(home, Platform.Version));
    } else if (travel === 'uber' || travel === 'lyft') {
      await openRide(travel, home !== null);
    }
  } catch {
    Alert.alert('Couldn’t open directions', 'Open Maps and get directions home from there.');
  }
}

async function loadHome(): Promise<HomePlace | null> {
  try {
    return await api.home.get();
  } catch {
    return null; // no connection: carry on without it
  }
}

/** Runs the whole flow. Returns true if the night was told you're heading home. */
export async function headingHomeFlow(sessionId: string, nightTitle: string): Promise<boolean> {
  const modeIndex = await pick('How are you getting home?', MODES.map((m) => m.label));
  const mode = modeIndex === null ? undefined : MODES[modeIndex];
  if (!mode) return false;

  const [home, fix] = await Promise.all([loadHome(), quickFix()]);

  if (!home && mode.travel !== 'ride') {
    const next = await pick(
      'Where’s home?',
      ['Set my Home', 'Continue without it'],
      'Save your Home once and directions open with it as the destination.',
    );
    if (next === null) return false;
    if (next === 0) {
      router.push('/home-place');
      return false;
    }
  }

  const estimate = estimateMinutes(fix, home, mode.travel);
  const choices = etaChoices(estimate);
  const etaIndex = await pick(
    'About when will you be home?',
    choices.map((m) => (m === estimate ? `About ${m} min (estimate)` : m === 60 ? 'About 1 hour' : `About ${m} min`)),
    `${nightTitle} will see this. If you’re not home 15 minutes after it, they’ll be told.`,
  );
  const minutes = etaIndex === null ? undefined : choices[etaIndex];
  if (minutes === undefined) return false;

  try {
    await api.sessions.startHeadingHome(sessionId, mode.travel, new Date(Date.now() + minutes * 60_000));
  } catch (e) {
    Alert.alert('Couldn’t tell your night', toApiError(e).message);
    return false;
  }
  await openDirections(mode.travel, home);
  return true;
}
