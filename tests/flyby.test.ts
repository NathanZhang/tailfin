import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { destinationArt } from '@/navigation/flight-previews';
import { findLandmarkById } from '@/navigation/global-landmarks.catalog';
import { CAMERA_SHOTS, DEFAULT_FLIGHT_SETTINGS } from '@/config/constants';
import { LIGHT_CRUISE } from '@/config/flight-profiles';
import { WEATHER_OPTIONS } from '@/config/weather.presets';
import { createInitialTelemetry } from '@/simulation/flight-atmosphere';
import { createFlightModel } from '@/simulation/flight-model';
import { describeFrame, type FlightFrame, type RevisitControls } from '@/navigation/flight-frame';
import { decodeFlightCode, flightCode, MAX_FLIGHT_CODE_LENGTH } from '@/navigation/flight-code';
import {
  applyFlyby,
  flybyShare,
  parseFlyby,
  flybyLink,
  sharedFlyby,
} from '@/navigation/flyby-link';
import {
  coordinatePlace,
  landmarkToLocationResult,
  parseCoordinates,
  searchGlobalPlaces,
} from '@/navigation/global-geocoder';

const origin = 'https://player:secret@host.example/game/?token=abc&flight=old#album';
const frame: FlightFrame = {
  lat: 68.1064259,
  lon: 13.2451241,
  altM: 6100,
  headingDeg: 199.98,
  locationLabel: 'My private place',
  locationTag: 'Personal note',
  aircraft: 'a350-1000',
  shotId: 7,
  weather: 'golden-cumulus',
  cloudCoverage: 0.73,
  sunElevation: -2.5,
  sunAzimuth: 245,
  view: {
    yaw: 0.217,
    pitch: -0.29,
    zoom: 0.65,
    target: { x: -3842.2, z: 5029, fov: 24.735, elevation: 120.6 },
  },
};
const flight = { kind: 'view', frame } as const;
const code = flightCode(flight);
const pairs = code.slice('tf:'.length).split(';');
const queryLink = (token: string) => 'https://host.example/game/?flight=' + token;
const legacy = 'TF1:67.98178,12.90236,6000,180,a350-1000,7,golden-cumulus,0.51,14,238';

function frameCode(snapshot: FlightFrame) {
  return flightCode({ kind: 'view', frame: snapshot });
}

function readFrame(token: string) {
  const decoded = decodeFlightCode(token);
  if (decoded?.kind !== 'view') throw Error('Expected a complete flight');
  return decoded.frame;
}

function changeField(key: string, value?: string) {
  const rest = pairs.filter((pair) => !pair.startsWith(key + '='));
  if (value !== undefined) rest.push(key + '=' + value);
  return 'tf:' + rest.join(';');
}

describe('Portable Flyby', () => {
  it('imports the full caption from the sharing guide', () => {
    const guide = readFileSync('docs/sharing.md', 'utf8');
    const caption = guide.match(/^tf:[^\n]+\n#Tailfin$/m)?.[0] ?? '';
    expect(parseFlyby(caption)).toMatchObject({
      kind: 'view',
      frame: { lat: 67.98178, lon: 12.90236, shotId: 7, sunElevation: 14 },
    });
  });

  it('opens published flyby links and pairs landmark thumbnails with their destinations', () => {
    for (const file of ['README.md', 'README.zh-CN.md', 'docs/sharing.md']) {
      const text = readFileSync(file, 'utf8');
      const links = [...text.matchAll(/https?:\/\/[^\s"()]*\?flight=[^"\s)]+/g)];
      expect(links.length, file).toBeGreaterThan(0);
      for (const [url] of links) expect(sharedFlyby(new URL(url)), url).toBeDefined();
      for (const [, url, path] of text.matchAll(
        /href="([^"]+\?flight=[^"]+)">\s*<img [^>]*src="public\/assets\/(atlas\/[^"]+)\.webp"/g,
      )) {
        const target = sharedFlyby(new URL(url!));
        expect(target?.kind === 'place' && destinationArt(target.place.id), file).toBe(path);
      }
    }
  });

  it('keeps the social tag out of the URL and accepts either share-sheet order', () => {
    const share = flybyShare(origin, flight, 'Tailfin');
    expect(share).toEqual({ title: 'Tailfin', text: '#Tailfin', url: flybyLink(origin, flight) });
    expect(parseFlyby([share.text, share.url].join(' '))).toEqual(parseFlyby(code));
    expect(parseFlyby([share.url, share.text].join('\r\n'))).toEqual(parseFlyby(code));
    expect(parseFlyby(code + '#Tailfin')).toBeUndefined();
    expect(parseFlyby('tf:bad #Tailfin')).toBeUndefined();
    expect(parseFlyby(code + ' #unrelated')).toBeUndefined();
    expect(parseFlyby('#Tailfin')).toBeUndefined();
  });
  it.each(['localhost', '127.0.0.1', '[::1]', 'app.localhost', '0.0.0.0'])(
    'shares only a tagged flight code on %s',
    (host) => {
      const share = flybyShare('http://' + host + ':8080/', flight, 'Tailfin');
      expect(share).toEqual({ text: code + '\n#Tailfin' });
      expect(parseFlyby(share.text)).toEqual(parseFlyby(code));
      expect(parseFlyby(share.text.replace('\n', ' '))).toEqual(parseFlyby(code));
    },
  );

  it('includes the precise view without serializing private text, query data, image or identity', () => {
    const extra = {
      ...frame,
      thumbnail: new Blob(),
      github: 'private-user',
      airline: 'TEST NAME',
      captured: 12345,
    };
    const href = flybyLink(origin, { kind: 'view', frame: extra });
    expect(code).toBe(
      'tf:version=1;lat=68.10643;lon=13.24512;alt=6100;hdg=199.98;aircraft=a350-1000;shot=7;weather=golden-cumulus;cloud=0.73;sunEl=-2.5;sunAz=245;yaw=0.217;pitch=-0.29;zoom=0.65;targetX=-3842.2;targetZ=5029;fov=24.735;elev=120.6',
    );
    expect(href).toBe(queryLink(code));
    expect([...new URL(href).searchParams]).toEqual([['flight', code]]);
    expect(new URL(href).hash).toBe('');
    const restored = parseFlyby(href);
    expect(restored).toEqual(parseFlyby(' ' + code + '\n'));
    expect(restored).toEqual(parseFlyby('?flight=' + encodeURIComponent(code)));
    expect(restored).toEqual(sharedFlyby(new URL(href)));
    expect(restored).toMatchObject({
      kind: 'view',
      frame: {
        ...frame,
        lat: 68.10643,
        lon: 13.24512,
        locationTag: 'WGS84',
        locationLabel: '68.10643°N 013.24512°E',
      },
    });
  });
  it('round-trips all cameras and weather, including old photos with no orbit', () => {
    for (const { mode, id } of CAMERA_SHOTS) {
      for (const { id: weather } of WEATHER_OPTIONS) {
        const shot = describeFrame(
          { ...DEFAULT_FLIGHT_SETTINGS, cameraMode: mode, weather },
          createInitialTelemetry('swiss-alps', 0.8),
        );
        const encoded = frameCode({
          ...shot,
          lat: 0,
          lon: 0,
          altM: 4000,
          headingDeg: 360,
          sunAzimuth: -1,
          view: frame.view!,
        });
        const decoded = readFrame(encoded);
        expect(decoded).toMatchObject({
          shotId: id,
          weather,
          lat: 0,
          lon: 0,
          headingDeg: 0,
          sunAzimuth: 359,
        });
        expect(decoded.view?.target).toEqual(id === 6 || id === 7 ? frame.view?.target : undefined);
        expect(readFrame(frameCode(shot)).view).toBeUndefined();
      }
    }
  });
  it('rounds bearings across north and keeps the bounded altitude for earlier v1 readers', () => {
    const token = frameCode({ ...frame, headingDeg: 359.999, sunAzimuth: -0.02, altM: 13500 });
    expect(readFrame(token).altM).toBe(13500);
    expect(readFrame(token.replace(';actualAlt=13500', ''))).toMatchObject({
      headingDeg: 0,
      sunAzimuth: 359.98,
      altM: 12000,
    });
  });
  it('preserves F-35B ground and low-level views', () => {
    for (const altM of [0, 2, 33]) {
      const token = frameCode({ ...frame, aircraft: 'f-35b', altM });
      expect(readFrame(token).altM).toBe(altM);
      expect(decodeFlightCode(token.replace('f-35b', 'f-35c'))).toBeUndefined();
    }
  });
  it('rejects invalid or conflicting altitude extensions', () => {
    for (const token of [
      'tf:version=1;lat=0;lon=0;actualAlt=3500',
      'tf:version=1;landmark=petra;actualAlt=3500',
      changeField('alt') + ';actualAlt=3500',
      code + ';actualAlt=3500',
      changeField('alt', '12000') + ';actualAlt=3500',
      changeField('alt', '12000') + ';actualAlt=20001',
      changeField('alt', '4000') + ';actualAlt=64',
      changeField('alt', '4000') + ';actualAlt=4000',
    ])
      expect(decodeFlightCode(token), token).toBeUndefined();
  });
  it('preserves an overhead subject without a height or ignores a stale distant subject', () => {
    const near = { x: -820, z: 830, fov: 3.5 };
    const shot = { ...frame, view: { yaw: 0, pitch: 0, zoom: 15.25, target: near } };
    expect(readFrame(frameCode(shot)).view).toEqual(shot.view);
    const far = { ...shot, view: { ...shot.view, target: { ...near, x: 251_000 } } };
    expect(readFrame(frameCode(far)).view?.target).toBeUndefined();
  });
  it('uses the same named protocol for a landmark, a coordinate and a full view', () => {
    const landmark = landmarkToLocationResult(findLandmarkById('lofoten-islands')!);
    const point = coordinatePlace(parseCoordinates('48.861,-2.3')!);
    for (const [source, token] of [
      [{ kind: 'place', place: landmark }, 'tf:version=1;landmark=lofoten-islands'],
      [{ kind: 'place', place: point }, 'tf:version=1;lat=48.861;lon=-2.3'],
      [flight, code],
    ] as const) {
      const href = flybyLink(origin, source);
      expect(flightCode(source)).toBe(token);
      expect(href).toBe(queryLink(token));
      expect(parseFlyby(href)).toEqual(parseFlyby(token));
      expect(parseFlyby('?flight=' + token)).toEqual(parseFlyby(token));
      expect(parseFlyby('#Tailfin\n' + href)).toEqual(parseFlyby(token));
      expect(parseFlyby(new URL(href).search)).toEqual(sharedFlyby(new URL(href)));
      expect(flybyShare('http://localhost:5173/', source, 'Tailfin')).toEqual({
        text: token + '\n#Tailfin',
      });
    }
    expect(parseFlyby('tf:version=1;landmark=lofoten-islands')).toEqual({
      kind: 'place',
      place: landmark,
    });
    expect(parseFlyby('tf:version=1;lat=48.861;lon=-2.3')).toEqual({ kind: 'place', place: point });
    expect(parseFlyby('lofoten-islands')).toEqual({ kind: 'place', place: landmark });
    expect(parseFlyby('48.861,-2.3')).toEqual({ kind: 'place', place: point });
  });

  it('shares only rounded coordinates for search results and accepts extra optional fields', () => {
    const place = {
      ...coordinatePlace(parseCoordinates('68.154321,13.612349')!),
      source: 'photon',
      id: 'remote-1',
      name: 'Private query',
    } as const;
    const href = flybyLink(origin, { kind: 'place', place });
    expect(href).toBe(queryLink('tf:version=1;lat=68.15432;lon=13.61235'));
    expect(parseFlyby(href)).toEqual(parseFlyby('68.15432,13.61235'));
    expect(parseFlyby('tf:lon=0;version=1;windKts=12;lat=0')).toEqual(parseFlyby('0,0'));
    expect(parseFlyby('tf:landmark=petra;windKts=15;version=1')).toEqual(parseFlyby('petra'));
    expect(parseFlyby('tf:version=1;lat=-85;lon=180')).toEqual(parseFlyby('-85,180'));
    expect(parseFlyby('tf:version=1;lat=0.00001;lon=-0.00001')).toEqual(
      parseFlyby('0.00001,-0.00001'),
    );
  });

  it('requires the tf protocol in links and never handles a fragment as a flight', () => {
    for (const bare of ['petra', '48.861,-2.3', legacy]) {
      expect(sharedFlyby(new URL(queryLink(bare)))).toBeNull();
      expect(parseFlyby(queryLink(bare))).toBeUndefined();
    }
    for (const fragment of ['#album', '#flight=' + code, '#flight=48.861,-2.3']) {
      const url = new URL('https://host.example/' + fragment);
      expect(sharedFlyby(url)).toBeUndefined();
      expect(parseFlyby(url.href)).toBeUndefined();
      expect(parseFlyby(fragment)).toBeUndefined();
    }
    expect(parseFlyby(queryLink(code) + '#section')).toEqual(parseFlyby(code));
    expect(parseFlyby(queryLink(code) + '&flight=' + code)).toBeUndefined();
    expect(parseFlyby(queryLink(code) + '&flight=')).toBeUndefined();
  });

  it('rejects mixed destinations and incomplete views without falling back to coordinates', () => {
    for (const suffix of [
      'landmark=petra;lat=0;lon=0',
      'landmark=petra;alt=6000',
      'landmark=petra;landmark=petra',
      'landmark=unknown',
      'lat=0',
      'lon=12',
      'lat=91;lon=181',
      ...pairs
        .filter((entry) => !/^(?:version|lat|lon)=/.test(entry))
        .map((field) => 'lat=0;lon=0;' + field),
    ]) {
      const token = 'tf:version=1;' + suffix;
      expect(parseFlyby(token), token).toBeUndefined();
      expect(sharedFlyby(new URL(queryLink(token))), token).toBeNull();
    }
    expect(parseFlyby(code + ';landmark=petra')).toBeUndefined();
  });
  it('keeps pasted links and even malformed codes out of both search providers', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Do not query'));
    try {
      for (const raw of [
        code,
        flybyLink(origin, flight),
        '#Tailfin ' + flybyLink(origin, flight),
        '#Tailfin\n' + code,
        code + '\n#Tailfin',
        legacy,
        'tf:version=3;lat=1;lon=2',
        'tf:invalid',
        '#flight=1,2',
        '?flight=petra',
        '?flight=' + code,
        '?source=share&flight=' + code,
        '?fl%69ght=' + encodeURIComponent(code),
      ]) {
        await expect(searchGlobalPlaces(raw)).resolves.toEqual([]);
      }
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      fetch.mockRestore();
    }
  });
  it('accepts reordered fields and drops unknown options on re-share', () => {
    const updated = 'tf:' + [...pairs, 'windKts=15', 'target=67.98,12.9'].toReversed().join(';');
    expect(updated).not.toBe(code);
    const decoded = decodeFlightCode(updated);
    expect(decoded).toEqual(decodeFlightCode(code));
    expect(flightCode(decoded!)).toBe(code);
    expect(parseFlyby(queryLink(updated))).toEqual(parseFlyby(code));
    const { view: _, ...plain } = frame;
    const simple = frameCode(plain);
    expect(decodeFlightCode(simple + ';windKts=0')).toEqual(decodeFlightCode(simple));
    expect(decodeFlightCode(simple + ';targetX=0;targetZ=0;fov=10')).toBeUndefined();
    expect(decodeFlightCode(simple + ';elev=20')).toBeUndefined();
  });
  it('rejects retired positional codes, unknown versions and duplicate keys in every form', () => {
    for (const token of [
      legacy,
      code.replace('tf:', 'TF1:'),
      changeField('version', '2'),
      changeField('version', '01'),
      'tf:' + legacy.slice(4),
      code + ';version=1',
      code + ';lat=0',
      code + ';shot=7',
      code + ';zoom=2',
      code + ';extra=1;extra=2',
      code + ';%6Cat=1',
    ]) {
      expect(decodeFlightCode(token)).toBeUndefined();
      expect(parseFlyby(token + '\n#Tailfin')).toBeUndefined();
      expect(parseFlyby(queryLink(token))).toBeUndefined();
      expect(sharedFlyby(new URL(queryLink(token)))).toBeNull();
    }
  });
  it('rejects missing required fields and partial camera groups', () => {
    for (const key of [
      'version',
      'lat',
      'lon',
      'alt',
      'hdg',
      'aircraft',
      'shot',
      'weather',
      'cloud',
      'sunEl',
      'sunAz',
      'yaw',
      'pitch',
      'zoom',
      'targetX',
      'targetZ',
      'fov',
    ]) {
      const missing = changeField(key);
      expect(decodeFlightCode(missing), key).toBeUndefined();
    }
  });
  it('enforces one size budget for codes and encoded links', () => {
    const full = (code + ';future=').padEnd(MAX_FLIGHT_CODE_LENGTH, 'a');
    expect(parseFlyby(full)).toEqual(parseFlyby(code));
    expect(parseFlyby(queryLink(full))).toEqual(parseFlyby(code));
    expect(decodeFlightCode(full + 'b')).toBeUndefined();
    expect(sharedFlyby(new URL(queryLink(full + 'b')))).toBeNull();
  });
  it('does not accept malformed, ambiguous or excessive untrusted data', () => {
    for (const raw of [
      '',
      'https://',
      'https://bad.example/#album',
      'x'.repeat(2049),
      'https://host.example/?flight=petra#flight=petra',
      'file:///tmp/#flight=petra',
      'javascript:noop',
      'constructor',
      '91,0',
      '0,181',
      'tf:45,68',
      'tf:',
      code + ';',
      code + ';missing',
      code + ';=0',
      code + ';extra=',
      code + ';extra=%xy',
      code + ';extra=a=b',
      code + ';__proto__=0',
      code.replace(';zoom=', ';;zoom='),
      code.replace(';lat=', ' lat='),
      code.replace(';lat=', '&lat='),
      code.replace(';lat=', ',lat='),
      '?flight=' + code.repeat(10),
    ])
      expect(parseFlyby(raw), raw.slice(0, 40)).toBeUndefined();
    for (const [key, invalid] of Object.entries({
      lat: '86',
      lon: '-181',
      alt: '13000',
      hdg: '1e2',
      aircraft: '__proto__',
      shot: '3.5',
      weather: 'constructor',
      cloud: '1',
      sunEl: '66',
      sunAz: '361',
      yaw: '-5',
      pitch: '2',
      zoom: '0',
      targetX: '300000',
      targetZ: '-250001',
      fov: '0',
      elev: '99999',
    })) {
      const broken = changeField(key, invalid);
      expect(decodeFlightCode(broken), key).toBeUndefined();
    }
    expect(decodeFlightCode(changeField('shot', '2'))).toBeUndefined();
    const distant = code.replace('targetX=-3842.2;targetZ=5029', 'targetX=240000;targetZ=240000');
    expect(decodeFlightCode(distant)).toBeUndefined();
  });
});

function simulator() {
  return {
    getMetrics: () => ({ aircraft: 'sr22t' as const }),
    setAircraft: vi.fn<RevisitControls['setAircraft']>().mockResolvedValue(undefined),
    setShot: vi.fn<RevisitControls['setShot']>(),
    teleportToLocation: vi.fn<RevisitControls['teleportToLocation']>(),
    setCloudCoverage: vi.fn<RevisitControls['setCloudCoverage']>(),
    setTimeOfDay: vi.fn<RevisitControls['setTimeOfDay']>(),
    setWeather: vi.fn<RevisitControls['setWeather']>(),
  };
}
describe('Applying a shared view', () => {
  it.each([
    [4000, -1],
    [12000, 1],
  ] as const)(
    'round-trips a manual flight beyond the %i m selector limit without camera data',
    async (altM, pitchAxis) => {
      const model = createFlightModel(LIGHT_CRUISE, { sampleElevation: () => 0 });
      model.spawn({ label: 'Over water', headingDeg: 90, altM });
      for (let i = 1; i <= 600; i++) {
        model.step({
          dt: 1 / 60,
          elapsed: i / 60,
          weather: 'sky-clear',
          inCloud: 0,
          turnResponse: 'standard',
          autoLevel: true,
          rollAxis: 0,
          pitchAxis,
          rudderAxis: 0,
          throttleAxis: 0,
          level: false,
        });
      }
      const actual = Math.round(model.pose.y);
      expect((actual - altM) * pitchAxis).toBeGreaterThan(0);
      const snapshot = describeFrame(
        { ...DEFAULT_FLIGHT_SETTINGS, aircraft: 'sr22t' },
        model.telemetry,
      );
      const token = frameCode(snapshot);
      expect(readFrame(token).altM).toBe(actual);
      expect(readFrame(token.replace(';actualAlt=' + actual, '')).altM).toBe(altM);
      const handle = simulator();
      await applyFlyby(handle, parseFlyby(token)!);
      const loc = handle.teleportToLocation.mock.calls[0]![0];
      expect(loc).toMatchObject({ recommendedAltM: actual, exactAltitude: true });
      model.spawn({
        label: loc.label,
        altM: loc.recommendedAltM!,
        headingDeg: loc.headingDeg!,
        exactAltitude: loc.exactAltitude!,
      });
      expect(model.getAltitudeState()).toMatchObject({ currentAltM: actual, selectedAltM: altM });
    },
  );
  it('keeps restored frames above the local terrain', () => {
    const model = createFlightModel(LIGHT_CRUISE, { sampleElevation: () => 4100 });
    model.spawn({ label: 'Ridge', headingDeg: 90, altM: 3500, exactAltitude: true });
    expect(model.pose.y).toBe(4165);
  });
  it('loads catalog and coordinate destinations as framed flybys', async () => {
    const h = simulator();
    await applyFlyby(h, parseFlyby('48.86,2.29')!);
    expect(h.teleportToLocation.mock.calls[0]?.[0]).toMatchObject({
      frameDestination: true,
      target: { fov: 26 },
    });
    expect(h.setShot).toHaveBeenCalledWith(7);
    expect(h.setAircraft).not.toHaveBeenCalled();
  });
  it('restores a snapshot in place and avoids reloading the current airframe', async () => {
    const h = simulator();
    const { view: _, ...withoutOrbit } = frame;
    await applyFlyby(h, { kind: 'view', frame: { ...withoutOrbit, aircraft: 'sr22t' } });
    expect(h.setAircraft).not.toHaveBeenCalled();
    expect(h.teleportToLocation).toHaveBeenCalledWith(
      expect.objectContaining({ lat: frame.lat, lon: frame.lon, recommendedAltM: 6100 }),
    );
    expect(h.setWeather).toHaveBeenCalledWith(frame.weather);
  });
  it('does not move the pilot after a superseded aircraft selection', async () => {
    const h = simulator();
    await expect(applyFlyby(h, parseFlyby(code)!)).rejects.toThrow('superseded');
    expect(h.setShot).not.toHaveBeenCalled();
    expect(h.teleportToLocation).not.toHaveBeenCalled();
  });
  it('keeps the current flight when an aircraft fails to load', async () => {
    const h = simulator();
    h.setAircraft.mockRejectedValueOnce(new Error('Aircraft unavailable'));
    await expect(applyFlyby(h, parseFlyby(code)!)).rejects.toThrow('Aircraft unavailable');
    expect(h.setShot).not.toHaveBeenCalled();
    expect(h.teleportToLocation).not.toHaveBeenCalled();
  });
});
