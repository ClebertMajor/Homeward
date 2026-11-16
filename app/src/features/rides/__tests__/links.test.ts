import { lyftUrl, rideUrls, uberAppUrl, uberWebUrl, type Place } from '../links';

const home: Place = { name: 'Pentagon, Building 3', latitude: 30.4085123456, longitude: -91.1792 };
const here = { latitude: 30.4133, longitude: -91.18 };

describe('Uber', () => {
  it('opens the app with Home as the dropoff and you as the pickup', () => {
    expect(uberAppUrl(home)).toBe(
      'uber://?action=setPickup&pickup=my_location&dropoff[latitude]=30.408512&dropoff[longitude]=-91.179200&dropoff[nickname]=Pentagon%2C%20Building%203',
    );
  });

  it('falls back to the website with the same trip', () => {
    const url = new URL(uberWebUrl(home, here));
    expect(url.origin + url.pathname).toBe('https://m.uber.com/looking');
    expect(JSON.parse(url.searchParams.get('drop[0]') ?? '')).toEqual({
      latitude: 30.408512,
      longitude: -91.1792,
      addressLine1: 'Pentagon, Building 3',
    });
    expect(JSON.parse(url.searchParams.get('pickup') ?? '')).toEqual({ latitude: 30.4133, longitude: -91.18 });
  });

  it('works without a saved Home', () => {
    expect(uberAppUrl(null)).toBe('uber://?action=setPickup&pickup=my_location');
    expect(uberWebUrl(null, null)).toBe('https://m.uber.com/');
  });
});

describe('Lyft', () => {
  it('one link with Home as the destination', () => {
    expect(lyftUrl(home, null)).toBe(
      'https://lyft.com/ride?id=lyft&destination[latitude]=30.408512&destination[longitude]=-91.179200',
    );
  });

  it('adds where you are as the pickup when known', () => {
    expect(lyftUrl(home, here)).toContain('pickup[latitude]=30.413300&pickup[longitude]=-91.180000');
  });

  it('works without a saved Home', () => {
    expect(lyftUrl(null, null)).toBe('https://lyft.com/ride?id=lyft');
  });
});

describe('order', () => {
  it('tries the Uber app first, then the web', () => {
    const urls = rideUrls('uber', home, here);
    expect(urls[0]?.startsWith('uber://')).toBe(true);
    expect(urls[1]?.startsWith('https://m.uber.com/')).toBe(true);
  });

  it('Lyft has a single link that handles both', () => {
    expect(rideUrls('lyft', home, here)).toHaveLength(1);
  });

  it('never puts anything but coordinates and the Home name in the link', () => {
    const all = [...rideUrls('uber', home, here), ...rideUrls('lyft', home, here)].join(' ');
    expect(all).not.toMatch(/@|token|user|phone/i);
  });
});
