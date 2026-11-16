import { distanceM, estimateMinutes, etaChoices, walkingDirectionsUrl } from '../heading-home';

// Tiger Stadium -> Pentagon dorms at LSU: about 600 m apart in a straight line.
const stadium = { latitude: 30.412, longitude: -91.1838 };
const pentagon = { latitude: 30.4085, longitude: -91.1792 };
const home = { name: 'Pentagon', ...pentagon };

describe('distance', () => {
  it('is about right for two campus spots', () => {
    const d = distanceM(stadium, pentagon);
    expect(d).toBeGreaterThan(500);
    expect(d).toBeLessThan(700);
  });

  it('is zero for the same spot', () => {
    expect(distanceM(stadium, stadium)).toBe(0);
  });
});

describe('ETA estimate', () => {
  it('walking across campus is about 10 minutes', () => {
    expect(estimateMinutes(stadium, pentagon, 'walk')).toBe(10);
  });

  it('a ride includes waiting for pickup', () => {
    expect(estimateMinutes(stadium, pentagon, 'uber')).toBe(10);
    expect(estimateMinutes(stadium, pentagon, 'ride')).toBe(10);
  });

  it('never says less than 5 minutes or more than 3 hours', () => {
    expect(estimateMinutes(pentagon, pentagon, 'walk')).toBe(5);
    expect(estimateMinutes({ latitude: 29.95, longitude: -90.07 }, pentagon, 'walk')).toBe(180);
  });

  it('no estimate without a start or a Home', () => {
    expect(estimateMinutes(null, pentagon, 'walk')).toBeNull();
    expect(estimateMinutes(stadium, null, 'walk')).toBeNull();
  });

  it('offers the estimate first, then round numbers', () => {
    expect(etaChoices(10)).toEqual([10, 15, 30, 45, 60]);
    expect(etaChoices(30)).toEqual([30, 15, 45, 60]);
    expect(etaChoices(null)).toEqual([15, 30, 45, 60]);
  });
});

describe('walking directions', () => {
  it('uses unified Maps URLs on iOS 18.4 and later', () => {
    expect(walkingDirectionsUrl(home, '18.4')).toBe('https://maps.apple.com/directions?destination=30.408500,-91.179200&mode=walking');
    expect(walkingDirectionsUrl(home, '26.1')).toContain('/directions?');
  });

  it('uses the older format before 18.4', () => {
    expect(walkingDirectionsUrl(home, '18.2')).toBe('https://maps.apple.com/?daddr=30.408500,-91.179200&dirflg=w');
    expect(walkingDirectionsUrl(home, 18)).toContain('dirflg=w');
  });
});
