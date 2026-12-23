import { decodeFlightCode, FLIGHT_CODE_PREFIX, flightCode, type Flyby } from './flight-code';
import { restoreFrame, type RevisitControls } from './flight-frame';
import { coordinatePlace, landmarkToLocationResult, parseCoordinates } from './global-geocoder';
import { findLandmarkById } from './global-landmarks.catalog';
import { overflight } from './overflight';

export function flybyLink(href: string, flight: Flyby) {
  const url = new URL(href);
  url.username = '';
  url.password = '';
  url.hash = '';
  url.search = 'flight=' + flightCode(flight);
  return url.href;
}

export function flybyShare(
  href: string,
  flight: Flyby,
  title: string,
): ShareData & { text: string } {
  const { hostname } = new URL(href);
  const local =
    ['localhost', '[::1]', '0.0.0.0'].includes(hostname) ||
    hostname.startsWith('127.') ||
    hostname.endsWith('.localhost');
  return local
    ? { text: flightCode(flight) + '\n#Tailfin' }
    : { title, text: '#Tailfin', url: flybyLink(href, flight) };
}

export function sharedFlyby({ search }: Pick<URL, 'search'>): Flyby | null | undefined {
  const entries = new URLSearchParams(search).getAll('flight');
  const [code, duplicate] = entries;
  if (code === undefined) return;
  if (duplicate !== undefined) return null;
  return decodeFlightCode(code) ?? null;
}

export function parseFlyby(raw: string): Flyby | undefined {
  if (raw.length > 2048) return;
  const input = raw.trim().replace(/^#tailfin\s+|\s+#tailfin$/iu, '');
  if (!input) return;
  if (/^(?:https?:\/\/|\?)/i.test(input)) {
    try {
      return sharedFlyby(new URL(input, 'https://tailfin.invalid/')) ?? undefined;
    } catch {
      return;
    }
  }
  if (input.startsWith(FLIGHT_CODE_PREFIX)) return decodeFlightCode(input);
  const site = findLandmarkById(input);
  if (site) return { kind: 'place', place: landmarkToLocationResult(site) };
  const coordinates = parseCoordinates(input);
  return coordinates ? { kind: 'place', place: coordinatePlace(coordinates) } : undefined;
}

export async function applyFlyby(handle: RevisitControls, flyby: Flyby) {
  if (flyby.kind === 'view') return restoreFrame(handle, flyby.frame);
  handle.teleportToLocation(overflight(flyby.place, 7));
  handle.setShot(7);
}
