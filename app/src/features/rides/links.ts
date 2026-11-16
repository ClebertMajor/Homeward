// Ride links to Uber and Lyft with your Home prefilled as the destination.
//
// Formats (checked 2026-11-19, see docs/decisions.md):
// - Uber app: uber://?action=setPickup&pickup=my_location&dropoff[latitude]=…&dropoff[longitude]=…&dropoff[nickname]=…
//   Uber web: https://m.uber.com/looking?drop[0]=<JSON {latitude, longitude, addressLine1}>
//   (developer.uber.com/docs/deep-linking). Their examples include a client_id; we don't
//   have one, so the web link must be confirmed on a device.
// - Lyft: https://lyft.com/ride?id=lyft&destination[latitude]=…&destination[longitude]=…
//   opens the app if installed, else ride.lyft.com. Lyft's developer site was offline when
//   checked; this is from its "Universal Links" page as indexed by search. Confirm on device.
// Only coordinates and your Home's name go into the link, rounded to about 10 cm.

export type Place = { name: string; latitude: number; longitude: number };
export type Point = { latitude: number; longitude: number };
export type RideApp = 'uber' | 'lyft';

function coord(n: number): string {
  return n.toFixed(6);
}

/** Opens the Uber app with pickup = where you are now and dropoff = Home. */
export function uberAppUrl(home: Place | null): string {
  if (!home) return 'uber://?action=setPickup&pickup=my_location';
  return [
    'uber://?action=setPickup&pickup=my_location',
    `dropoff[latitude]=${coord(home.latitude)}`,
    `dropoff[longitude]=${coord(home.longitude)}`,
    `dropoff[nickname]=${encodeURIComponent(home.name)}`,
  ].join('&');
}

/** Uber in the browser (when the app isn't installed). */
export function uberWebUrl(home: Place | null, pickup: Point | null): string {
  const parts: string[] = [];
  if (pickup) {
    parts.push(`pickup=${encodeURIComponent(JSON.stringify({ latitude: +coord(pickup.latitude), longitude: +coord(pickup.longitude) }))}`);
  }
  if (home) {
    parts.push(
      `drop[0]=${encodeURIComponent(
        JSON.stringify({ latitude: +coord(home.latitude), longitude: +coord(home.longitude), addressLine1: home.name }),
      )}`,
    );
  }
  return parts.length > 0 ? `https://m.uber.com/looking?${parts.join('&')}` : 'https://m.uber.com/';
}

/** Lyft: one link for both (opens the app if installed, the website if not). */
export function lyftUrl(home: Place | null, pickup: Point | null): string {
  const parts = ['id=lyft'];
  if (pickup) parts.push(`pickup[latitude]=${coord(pickup.latitude)}`, `pickup[longitude]=${coord(pickup.longitude)}`);
  if (home) parts.push(`destination[latitude]=${coord(home.latitude)}`, `destination[longitude]=${coord(home.longitude)}`);
  return `https://lyft.com/ride?${parts.join('&')}`;
}

/** The links to try, in order: the app first, then the web. */
export function rideUrls(app: RideApp, home: Place | null, pickup: Point | null): string[] {
  return app === 'uber' ? [uberAppUrl(home), uberWebUrl(home, pickup)] : [lyftUrl(home, pickup)];
}
