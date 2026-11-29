import type { Car, Person, Rider } from '@/services/api';

import {
  carSummary,
  freeToRide,
  MAX_SEATS,
  missingSentence,
  myRide,
  notInCar,
  pickupMinutesLeft,
  riderStatus,
  seatCountLabel,
  seatsLeft,
} from '../format';

const person = (userId: string, displayName = userId): Person => ({ userId, displayName });
const rider = (userId: string, over: Partial<Rider> = {}): Rider => ({
  ...person(userId),
  inCarAt: null,
  markedByDriver: false,
  ...over,
});
const car = (over: Partial<Car> = {}): Car => ({
  driver: person('maya', 'Maya'),
  seats: 3,
  status: 'offering',
  leavingAt: null,
  drivingAt: null,
  riders: [],
  leftBehind: [],
  ...over,
});

describe('myRide', () => {
  const cars = [
    car({ riders: [rider('ana'), rider('bo')] }),
    car({ driver: person('host'), riders: [rider('cy')], leftBehind: [person('sam')] }),
  ];

  it('finds you as a driver or a rider', () => {
    expect(myRide(cars, 'maya').role).toBe('driver');
    const r = myRide(cars, 'bo');
    expect(r.role).toBe('rider');
    if (r.role === 'rider') expect(r.car.driver.userId).toBe('maya');
  });

  it('knows when you were left behind', () => {
    expect(myRide(cars, 'sam').role).toBe('left_behind');
  });

  it('a new seat wins over having been left behind', () => {
    const later = [cars[1] as Car, car({ driver: person('dee'), riders: [rider('sam')] })];
    expect(myRide(later, 'sam').role).toBe('rider');
  });

  it('is none when you are not in any car (or signed out)', () => {
    expect(myRide(cars, 'zed').role).toBe('none');
    expect(myRide(cars, null).role).toBe('none');
  });
});

describe('seats', () => {
  it('counts seats left and summarizes the car', () => {
    expect(seatsLeft(car({ riders: [rider('a')] }))).toBe(2);
    expect(carSummary(car({ riders: [rider('a')] }))).toBe('1 of 3 seats taken');
    expect(carSummary(car({ seats: 1 }))).toBe('0 of 1 seat taken');
    expect(carSummary(car({ seats: 1, riders: [rider('a')] }))).toBe('Full');
    expect(carSummary(car({ status: 'driving', drivingAt: 'x' }))).toBe('On the way');
  });
});

describe('pickup', () => {
  const leaving = car({
    status: 'leaving',
    leavingAt: '2026-11-26T22:00:00Z',
    riders: [rider('ana', { inCarAt: '2026-11-26T22:01:00Z' }), rider('bo')],
  });

  it('lists who is not in the car', () => {
    expect(notInCar(leaving).map((r) => r.userId)).toEqual(['bo']);
  });

  it('labels each rider', () => {
    expect(riderStatus(leaving.riders[0] as Rider, leaving)).toBe('In the car');
    expect(riderStatus(leaving.riders[1] as Rider, leaving)).toBe('Not in yet');
    expect(riderStatus(rider('x'), car())).toBe('Has a seat');
    expect(riderStatus(rider('x', { inCarAt: 't', markedByDriver: true }), leaving)).toBe('In the car (marked by driver)');
  });

  it('counts down to the 10-minute alert', () => {
    expect(pickupMinutesLeft(leaving, new Date('2026-11-26T22:03:30Z'))).toBe(7);
    expect(pickupMinutesLeft(leaving, new Date('2026-11-26T22:15:00Z'))).toBe(0);
    expect(pickupMinutesLeft(car())).toBe(0);
  });

  it('says who is missing in plain words', () => {
    expect(missingSentence([])).toBe('');
    expect(missingSentence([{ displayName: 'Sam' }])).toBe('Sam isn’t in the car.');
    expect(missingSentence([{ displayName: 'Sam' }, { displayName: 'Bo' }])).toBe('Sam and Bo aren’t in the car.');
    expect(missingSentence([{ displayName: 'Sam' }, { displayName: 'Bo' }, { displayName: 'Cy' }])).toBe(
      'Sam, Bo and Cy aren’t in the car.',
    );
  });
});

describe('freeToRide', () => {
  it('leaves out drivers and people who already have a seat', () => {
    const people = ['maya', 'ana', 'bo', 'sam'].map((id) => person(id));
    const cars = [car({ riders: [rider('ana')] })];
    expect(freeToRide(people, cars).map((p) => p.userId)).toEqual(['bo', 'sam']);
  });
});

describe('seat wheel', () => {
  it('goes up to 7 seats', () => {
    expect(MAX_SEATS).toBe(7);
  });
  it('labels seat counts', () => {
    expect(seatCountLabel(1)).toBe('1 seat');
    expect(seatCountLabel(7)).toBe('7 seats');
  });
});
