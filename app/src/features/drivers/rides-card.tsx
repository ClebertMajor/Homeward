// "Rides home" card on the night screen: offer to drive, take a seat, "I'm in the car",
// the driver's checklist, "Start driving" (with "leave without them?"), and what to do if
// you were left behind. The server owns the rules and the 10-minute pickup alert.
import { useEffect, useState, type ReactNode } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { choose, confirm, pick } from '@/components/choose';
import { Icon } from '@/components/icon';
import { Avatar } from '@/components/list';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing, TapTarget } from '@/constants/theme';
import { getHome } from '@/features/rides/get-home-button';
import { useTheme } from '@/hooks/use-theme';
import { api, toApiError, type Car, type Person } from '@/services';

import {
  carSummary,
  DRIVE_DISCLAIMER,
  DRIVE_ETA_MINUTES,
  etaLabel,
  freeToRide,
  MAX_SEATS,
  MIN_SEATS,
  missingSentence,
  myRide,
  notInCar,
  pickupMinutesLeft,
  riderStatus,
  seatsLeft,
} from './format';

type Props = {
  sessionId: string;
  /** The night is going (vs. planned): "Leaving soon" and "Start driving" need this. */
  live: boolean;
  cars: Car[];
  /** Everyone in the night. */
  people: Person[];
  myUserId: string | null;
  /** Host or co-host: can remove a driver. */
  isManager: boolean;
  onChanged: () => void;
};

const SEAT_CHOICES = Array.from({ length: MAX_SEATS - MIN_SEATS + 1 }, (_, i) => MIN_SEATS + i);

function PersonLine({ person, line, tone }: { person: Person; line: string; tone?: 'ok' | 'warn' }) {
  return (
    <View style={styles.person} accessible accessibilityLabel={`${person.displayName}, ${line}`}>
      <Avatar name={person.displayName} size={36} color={person.avatarColor} photoUrl={person.photoUrl} />
      <ThemedText type="defaultBold" style={styles.flex} numberOfLines={1}>
        {person.displayName}
      </ThemedText>
      <ThemedText type="small" themeColor={tone === 'ok' ? 'primaryText' : tone === 'warn' ? 'dangerText' : 'textSecondary'}>
        {line}
      </ThemedText>
    </View>
  );
}

/** The current time, refreshed every 15 seconds while `ticking` (for the pickup countdown). */
function useNow(ticking: boolean): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!ticking) return;
    const tick = () => setNow(new Date());
    const first = setTimeout(tick, 0); // catch up right away when the countdown starts
    const id = setInterval(tick, 15_000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [ticking]);
  return now;
}

export function RidesCard({ sessionId, live, cars, people, myUserId, isManager, onChanged }: Props) {
  const theme = useTheme();
  const [busy, setBusy] = useState<string | null>(null);
  const ride = myRide(cars, myUserId);
  const now = useNow(ride.role === 'driver' && ride.car.status === 'leaving' && notInCar(ride.car).length > 0);

  async function run(key: string, action: () => Promise<unknown>) {
    setBusy(key);
    try {
      await action();
    } catch (e) {
      Alert.alert('That didn’t work', toApiError(e).message);
    } finally {
      setBusy(null);
      onChanged();
    }
  }

  async function offer(current?: number) {
    const i = await pick(
      current ? 'How many seats do you have?' : 'Offer to drive: how many seats?',
      SEAT_CHOICES.map((n) => (n === 1 ? '1 seat' : `${n} seats`)),
      DRIVE_DISCLAIMER,
    );
    const seats = i === null ? undefined : SEAT_CHOICES[i];
    if (seats === undefined || seats === current) return;
    void run('offer', () => api.drivers.offer(sessionId, seats));
  }

  function stopDriving() {
    confirm('Can’t drive?', 'Your riders will be told to find another ride.', 'I can’t drive', () =>
      void run('stop', () => api.drivers.stop(sessionId)),
    );
  }

  function addRider(car: Car) {
    const free = freeToRide(people, cars).filter((p) => p.userId !== myUserId);
    if (free.length === 0) {
      Alert.alert('Everyone has a ride', 'Nobody else in the night needs a seat.');
      return;
    }
    choose(
      'Add a rider',
      free.map((p) => ({ label: p.displayName, onPress: () => void run('add', () => api.drivers.addRider(sessionId, p.userId)) })),
      seatsLeft(car) === 1 ? '1 seat left.' : `${seatsLeft(car)} seats left.`,
    );
  }

  async function startDriving(car: Car) {
    const i = await pick('About when will everyone be home?', DRIVE_ETA_MINUTES.map(etaLabel), 'Everyone in the car is told your ETA.');
    const minutes = i === null ? undefined : DRIVE_ETA_MINUTES[i];
    if (minutes === undefined) return;
    const eta = new Date(Date.now() + minutes * 60_000);
    const missing = notInCar(car);
    if (missing.length === 0) {
      void run('drive', () => api.drivers.startDriving(sessionId, eta, false));
      return;
    }
    // Nobody left behind without a clear choice; they and the night are told.
    confirm(
      'Leave without them?',
      `${missingSentence(missing)} They and your night will be told, so someone makes sure they get home.`,
      'Leave without them',
      () => void run('drive', () => api.drivers.startDriving(sessionId, eta, true)),
    );
  }

  function carOptions(car: Car) {
    const options = [];
    const alreadyIn = ride.role === 'rider' && ride.car.driver.userId === car.driver.userId;
    if (car.status !== 'driving' && seatsLeft(car) > 0 && ride.role !== 'driver' && !alreadyIn) {
      options.push({ label: `Ride with ${car.driver.displayName}`, onPress: () => void run('ride', () => api.drivers.rideWith(sessionId, car.driver.userId)) });
    }
    if (isManager && car.status !== 'driving') {
      options.push({
        label: `Remove ${car.driver.displayName} as a driver`,
        destructive: true,
        onPress: () => void run('remove', () => api.drivers.stop(sessionId, car.driver.userId)),
      });
    }
    if (options.length > 0) choose(`${car.driver.displayName} is driving`, options, carSummary(car));
  }

  // ---------------------------------------------------------------------------
  // What to show
  // ---------------------------------------------------------------------------
  const otherCars = cars.filter((c) => c.status !== 'driving' && c.driver.userId !== myUserId);
  let heading = 'Rides home';
  let detail: string | null = null;
  let urgent = false;
  let body: ReactNode = null;

  if (ride.role === 'driver') {
    const { car } = ride;
    const missing = notInCar(car);
    if (car.status === 'driving') {
      heading = 'You’re driving';
      detail = 'Put your phone down. Your riders tap “I’m home” when you drop them off.';
      body = car.riders.map((r) => <PersonLine key={r.userId} person={r} line="In the car" tone="ok" />);
    } else {
      const leaving = car.status === 'leaving';
      const left = pickupMinutesLeft(car, now);
      heading = leaving ? 'Get everyone in the car' : 'You’re driving tonight';
      detail = leaving
        ? missing.length === 0
          ? 'Everyone’s in. Start driving when you’re ready.'
          : left > 0
            ? `Anyone not in the car in ${left} min is reported to your night.`
            : 'Your night was told who isn’t in the car yet.'
        : `${carSummary(car)}. ${live ? 'Tap “Leaving soon” when it’s time to go.' : 'You can say you’re leaving once the night starts.'}`;
      urgent = leaving && missing.length > 0;
      body = (
        <>
          {car.riders.map((r) => (
            <View key={r.userId} style={styles.riderRow}>
              <View style={styles.flex}>
                <PersonLine person={r} line={riderStatus(r, car)} tone={r.inCarAt ? 'ok' : leaving ? 'warn' : undefined} />
              </View>
              {!r.inCarAt && leaving ? (
                <Button
                  label="Mark in"
                  variant="secondary"
                  busy={busy === `in:${r.userId}`}
                  onPress={() => void run(`in:${r.userId}`, () => api.drivers.inTheCar(sessionId, r.userId))}
                  accessibilityHint={`Marks ${r.displayName} as in the car`}
                />
              ) : null}
              {!r.inCarAt && !leaving ? (
                <Button
                  label="Remove"
                  variant="secondary"
                  busy={busy === `rm:${r.userId}`}
                  onPress={() => void run(`rm:${r.userId}`, () => api.drivers.removeRider(sessionId, r.userId))}
                />
              ) : null}
            </View>
          ))}
          {car.riders.length === 0 ? <ThemedText themeColor="textSecondary">No riders yet.</ThemedText> : null}
          {live && !leaving ? (
            <Button
              label="Leaving soon"
              icon="car.fill"
              busy={busy === 'leaving'}
              onPress={() => void run('leaving', () => api.drivers.leavingSoon(sessionId))}
              accessibilityHint="Your riders get a push to get in the car"
            />
          ) : null}
          {live && leaving ? (
            <Button
              label="Start driving"
              icon="car.fill"
              busy={busy === 'drive'}
              onPress={() => void startDriving(car)}
              accessibilityHint="Everyone in the car heads home with your ETA"
            />
          ) : null}
          <View style={styles.row}>
            {seatsLeft(car) > 0 ? (
              <View style={styles.flex}>
                <Button label="Add a rider" variant="secondary" busy={busy === 'add'} onPress={() => addRider(car)} />
              </View>
            ) : null}
            <View style={styles.flex}>
              <Button label="Seats" variant="secondary" busy={busy === 'offer'} onPress={() => void offer(car.seats)} />
            </View>
          </View>
          <Button label="I can’t drive" variant="dangerQuiet" busy={busy === 'stop'} onPress={stopDriving} />
        </>
      );
    }
  } else if (ride.role === 'rider') {
    const { car, rider } = ride;
    const name = car.driver.displayName;
    if (car.status === 'driving') {
      heading = `You’re riding with ${name}`;
      detail = 'Tap “I’m home” when you’re dropped off.';
    } else if (rider.inCarAt) {
      heading = `You’re in ${name}’s car`;
      detail = `${name} will start driving soon.`;
    } else if (car.status === 'leaving') {
      heading = `${name} is leaving soon`;
      detail = 'Tap “I’m in the car” when you get in.';
      urgent = true;
      body = (
        <Button
          label="I’m in the car"
          icon="checkmark"
          busy={busy === 'in'}
          onPress={() => void run('in', () => api.drivers.inTheCar(sessionId))}
          accessibilityHint={`Tells ${name} you're in`}
        />
      );
    } else {
      heading = `You’re riding with ${name}`;
      detail = `You’ll get a push when ${name} is leaving.`;
    }
    if (car.status !== 'driving') {
      body = (
        <>
          {body}
          <Button label="Give up my seat" variant="secondary" busy={busy === 'leaveRide'} onPress={() => void run('leaveRide', () => api.drivers.leaveRide(sessionId))} />
        </>
      );
    }
  } else {
    if (ride.role === 'left_behind') {
      heading = `${ride.car.driver.displayName} left without you`;
      detail = 'Your night was told. Find another way home.';
      urgent = true;
    }
    const open = cars.filter((c) => c.status !== 'driving' && c.driver.userId !== myUserId);
    body = (
      <>
        {open.map((c) => (
          <View key={c.driver.userId} style={styles.riderRow}>
            <View style={styles.flex}>
              <PersonLine person={c.driver} line={carSummary(c)} />
            </View>
            {seatsLeft(c) > 0 ? (
              <Button
                label="Ride"
                variant="secondary"
                busy={busy === `ride:${c.driver.userId}`}
                onPress={() => void run(`ride:${c.driver.userId}`, () => api.drivers.rideWith(sessionId, c.driver.userId))}
                accessibilityHint={`Takes a seat in ${c.driver.displayName}'s car`}
              />
            ) : null}
          </View>
        ))}
        {ride.role === 'left_behind' ? (
          <Button label="Get a ride (Uber or Lyft)" icon="car.fill" variant="secondary" onPress={() => void getHome()} />
        ) : null}
        {ride.role === 'none' ? (
          <Button label="I’ll drive" icon="car.fill" variant="secondary" busy={busy === 'offer'} onPress={() => void offer()} />
        ) : null}
      </>
    );
    if (ride.role === 'none') {
      detail = open.length > 0 ? 'Take a seat with a designated driver, or offer to drive.' : 'Driving tonight? Offer seats so friends can ride with you.';
    }
  }

  return (
    <View
      style={[styles.card, { backgroundColor: theme.surface, borderColor: urgent ? theme.danger : 'transparent' }]}>
      <View style={styles.header} accessible accessibilityRole="header" accessibilityLabel={[heading, detail].filter(Boolean).join('. ')}>
        <Icon name="car.fill" size={26} color={urgent ? 'dangerText' : 'primaryText'} />
        <View style={styles.flex}>
          <ThemedText type="heading" themeColor={urgent ? 'dangerText' : 'text'}>
            {heading}
          </ThemedText>
          {detail ? <ThemedText themeColor="textSecondary">{detail}</ThemedText> : null}
        </View>
      </View>
      {body}
      {/* Hosts and co-hosts can remove other drivers whether or not they're in a car themselves. */}
      {isManager && otherCars.length > 0 ? (
        <Button
          label="Manage drivers"
          variant="secondary"
          onPress={() => choose('Which driver?', otherCars.map((c) => ({ label: c.driver.displayName, onPress: () => carOptions(c) })))}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: Spacing.three, padding: Spacing.four, borderRadius: Radius.lg, borderWidth: 2 },
  header: { flexDirection: 'row', gap: Spacing.three, alignItems: 'flex-start' },
  flex: { flex: 1, gap: Spacing.one },
  row: { flexDirection: 'row', gap: Spacing.two },
  person: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: TapTarget - 8 },
  riderRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
});
