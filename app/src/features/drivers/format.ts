// Pure helpers for designated drivers (unit tested). The server owns the rules and the
// pickup timer (supabase/migrations/*_designated_drivers.sql); these only describe them.
import type { Car, Person, Rider } from '@/services/api';

export const MIN_SEATS = 1;
export const MAX_SEATS = 7;
/** Minutes after "Leaving soon" before the night is told about anyone not in the car. */
export const PICKUP_MINUTES = 10;
/** ETA choices for "Start driving" (minutes from now). */
export const DRIVE_ETA_MINUTES = [10, 15, 20, 30, 45, 60] as const;

/** Copy shown when someone offers. The app never says who is OK to drive. */
export const DRIVE_DISCLAIMER = 'Only drive if you’re OK to drive. The app doesn’t check.';

/** Where you are in tonight's cars. */
export type MyRide =
  | { role: 'driver'; car: Car }
  | { role: 'rider'; car: Car; rider: Rider }
  | { role: 'left_behind'; car: Car }
  | { role: 'none' };

export function myRide(cars: Car[], myUserId: string | null): MyRide {
  if (!myUserId) return { role: 'none' };
  for (const car of cars) {
    if (car.driver.userId === myUserId) return { role: 'driver', car };
    const rider = car.riders.find((r) => r.userId === myUserId);
    if (rider) return { role: 'rider', car, rider };
  }
  // Left behind only counts if you haven't found another seat since.
  const left = cars.find((c) => c.leftBehind.some((p) => p.userId === myUserId));
  return left ? { role: 'left_behind', car: left } : { role: 'none' };
}

export function seatsLeft(car: Car): number {
  return Math.max(0, car.seats - car.riders.length);
}

/** "2 of 4 seats taken", "Full", "On the way". */
export function carSummary(car: Car): string {
  if (car.status === 'driving') return 'On the way';
  if (seatsLeft(car) === 0) return 'Full';
  return `${car.riders.length} of ${car.seats} ${car.seats === 1 ? 'seat' : 'seats'} taken`;
}

/** Riders who haven't checked in as in the car yet. */
export function notInCar(car: Car): Rider[] {
  return car.riders.filter((r) => r.inCarAt === null);
}

/** "In the car", "Not in yet", or "Has a seat" before the driver is leaving. */
export function riderStatus(rider: Rider, car: Car): string {
  if (rider.inCarAt) return rider.markedByDriver ? 'In the car (marked by driver)' : 'In the car';
  return car.status === 'leaving' ? 'Not in yet' : 'Has a seat';
}

/** People in the night who could be added to a car: not driving and not riding. */
export function freeToRide(people: Person[], cars: Car[]): Person[] {
  const taken = new Set(cars.flatMap((c) => [c.driver.userId, ...c.riders.map((r) => r.userId)]));
  return people.filter((p) => !taken.has(p.userId));
}

/** Minutes left before the night is told about riders not in the car (0 once it's passed). */
export function pickupMinutesLeft(car: Car, now: Date = new Date()): number {
  if (car.status !== 'leaving' || !car.leavingAt) return 0;
  const left = new Date(car.leavingAt).getTime() + PICKUP_MINUTES * 60_000 - now.getTime();
  return Math.max(0, Math.ceil(left / 60_000));
}

/** "Sam isn't in the car." / "Sam and Bo aren't in the car." / "Sam, Bo and Cy aren't in the car." */
export function missingSentence(riders: Pick<Person, 'displayName'>[]): string {
  const names = riders.map((r) => r.displayName);
  if (names.length === 0) return '';
  if (names.length === 1) return `${names[0]} isn’t in the car.`;
  const list = names.length === 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `${list} aren’t in the car.`;
}

export function etaLabel(minutes: number): string {
  return minutes === 60 ? 'About 1 hour' : `About ${minutes} min`;
}

/** "1 seat", "4 seats". */
export function seatCountLabel(n: number): string {
  return n === 1 ? '1 seat' : `${n} seats`;
}
