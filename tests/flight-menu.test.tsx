// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createAgent, type AgentStep } from '@ui-sdk/react/agent';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { factoryFinish } from '@/aircraft/finish';
import { FLEET, flightSystems } from '@/config/fleet.catalog';
import { FLIGHT_KEYS, STANDARD_PAD, keycap } from '@/config/flight-controls';
import { DEFAULT_FLIGHT_SETTINGS } from '@/config/constants';
import type { FinishPreview, FlightRuntime, FlightSettings } from '@/contracts';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import { createLanguageSession } from '@/i18n/session';
import { flightCode } from '@/navigation/flight-code';
import { describeFrame, type RevisitControls } from '@/navigation/flight-frame';
import { createInitialTelemetry } from '@/simulation/flight-atmosphere';
import { FlybyDialog } from '@/ui/atlas/FlybyDialog';
import { FlightContext } from '@engine/core/FlightContext';
import { TelemetryStore } from '@engine/core/telemetry';
import { ViewportControlStore } from '@engine/core/viewport-controls';
import { preferences } from '@/platform/storage/preferences';
import { Range } from '@/ui/Controls';
import { FlightHub } from '@/ui/FlightHub';
import { FlightOptions } from '@/ui/menu/FlightOptions';
import { FlightShortcuts } from '@/ui/menu/FlightShortcuts';
import { ReleaseMenu } from '@/ui/menu/ReleaseMenu';
import { Hangar } from '@/ui/hangar/Hangar';
import { LiveryStudio } from '@/ui/hangar/LiveryStudio';
import { PhotoCollage } from '@/ui/album/PhotoCollage';
import { deferred } from './deferred';

let approve = false;
const agent = createAgent({ allow: (step) => !step.confirm || approve });
beforeAll(() => {
  Object.assign(HTMLElement.prototype, { showPopover() {}, hidePopover() {}, scrollIntoView() {} });
  Object.assign(Element.prototype, { getAnimations: () => [], checkVisibility: () => true });
  Object.assign(document, { elementFromPoint: () => null, elementsFromPoint: () => [] });
  Object.assign(globalThis, {
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  });
  document.head.append(
    Object.assign(document.createElement('style'), {
      textContent: '[popover] { display: block !important }',
    }),
  );
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(navigator, 'share');
  Reflect.deleteProperty(navigator, 'canShare');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  approve = false;
});

async function show(children: ReactNode, role: 'dialog' | 'searchbox' | 'button' = 'dialog') {
  const session = await createLanguageSession({ saved: 'en', languages: ['en'], save: () => true });
  render(<LanguageProvider session={session}>{children}</LanguageProvider>);
  await screen.findByRole(role);
}

describe('release menu', () => {
  const build = {
    version: '0.1.0-beta.1',
    revision: '123abcd',
    highlights: ['Fly solo.'],
    upcoming: ['Try <b>new</b> aircraft.'],
  };

  async function openNotes(
    platform: string | null = 'darwin-arm64',
    highlights = build.highlights,
  ) {
    if (platform) vi.stubGlobal('__TAILFIN_DESKTOP__', { version: build.version, platform });
    const fetch = vi.fn<typeof globalThis.fetch>();
    vi.stubGlobal('fetch', fetch);
    const user = userEvent.setup();
    await show(<ReleaseMenu build={{ ...build, highlights }} />, 'button');
    const trigger = screen.getByRole('button', { name: /What’s new/ });
    trigger.focus();
    await user.keyboard('{Enter}');
    const dialog = within(await screen.findByRole('dialog', { name: 'What’s new' }));
    expect(fetch).not.toHaveBeenCalled();
    return { user, fetch, trigger, dialog };
  }

  it('shows the checkout revision and plain-text draft without desktop controls', async () => {
    const { trigger, dialog, user, fetch } = await openNotes(null);
    expect(trigger.textContent).toContain('v0.1.0-beta.1-dev · 123abcd');
    expect(dialog.getByText(/In development/)).toBeDefined();
    expect(dialog.getByText('Try <b>new</b> aircraft.')).toBeDefined();
    expect(dialog.queryByRole('button', { name: 'Check for updates' })).toBeNull();
    expect(dialog.queryByRole('link', { name: 'Licenses' })).toBeNull();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(fetch).not.toHaveBeenCalled();
  });

  it('labels draft notes in a local desktop build without release highlights', async () => {
    const { dialog } = await openNotes('darwin-arm64', []);
    expect(dialog.getByText(/In development/)).toBeDefined();
    expect(dialog.getByText('Try <b>new</b> aircraft.')).toBeDefined();
    expect(dialog.getByRole('button', { name: 'Check for updates' })).toBeDefined();
  });

  it.each([
    ['darwin-arm64', 'Tailfin-macOS-arm64.dmg'],
    ['darwin-amd64', 'Tailfin-macOS-x64.dmg'],
    ['windows-amd64', 'Tailfin-Windows-x64.exe'],
  ])(
    'only checks on demand and downloads the matching installer for %s',
    async (platform, file) => {
      const { user, fetch, dialog } = await openNotes(platform);
      expect(dialog.getByText('Fly solo.')).toBeDefined();
      expect(dialog.queryByText(/In development/)).toBeNull();
      expect(dialog.getByRole('link', { name: 'Licenses' }).getAttribute('href')).toBe(
        '/licenses.txt',
      );
      const pending = deferred<Response>();
      fetch.mockReturnValueOnce(pending.promise);
      const button = dialog.getByRole('button', { name: 'Check for updates' });
      await user.click(button);
      expect(dialog.getByRole('status').textContent).toBe('Checking…');
      await user.click(button);
      expect(fetch).toHaveBeenCalledExactlyOnceWith(
        '/_tailfin/updates',
        expect.objectContaining({ redirect: 'error' }),
      );
      pending.resolve(
        Response.json({ status: 'available', version: '0.1.0', url: 'https://example.com' }),
      );
      const download = await dialog.findByRole('link', { name: 'Get v0.1.0' });
      expect(download.getAttribute('href')).toBe(
        'https://github.com/felixpy/tailfin/releases/download/v0.1.0/' + file,
      );
      expect(download.getAttribute('download')).toBe(file);
    },
  );

  it('allows retry after offline and malformed responses, and cancels on close', async () => {
    const { user, fetch, dialog } = await openNotes();
    fetch
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockResolvedValueOnce(
        Response.json({ status: 'current', version: '0.1.0' }, { status: 206 }),
      )
      .mockResolvedValueOnce(Response.json({ status: 'available', version: '1.2.3/../' }))
      .mockResolvedValueOnce(Response.json({ status: 'current', version: '0.1.0' }))
      .mockReturnValueOnce(deferred<Response>().promise);
    const button = dialog.getByRole('button', { name: 'Check for updates' });
    for (let i = 0; i < 3; i++) {
      await user.click(button);
      expect(await dialog.findByText(/Couldn’t check/)).toBeDefined();
      expect(dialog.queryByRole('link', { name: /Get v/ })).toBeNull();
    }
    await user.click(button);
    expect(await dialog.findByText(/up to date/)).toBeDefined();
    await user.click(button);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(fetch.mock.calls.at(-1)?.[1]?.signal?.aborted).toBe(true));
  });
});

function visibleControls(...expected: string[]) {
  const entries = agent
    .snapshot()
    .filter((item) => !item.offPage && item.component !== 'more' && item.component !== 'closed');
  for (const item of entries) expect(item.label, item.component + ' ' + item.ref).toBeTruthy();
  expect(entries.map((item) => item.label)).toEqual(expect.arrayContaining(expected));
  return entries;
}

async function operate(...steps: AgentStep[]) {
  const result = await agent.act({ steps });
  expect(result.ok, result.error?.message).toBe(true);
}

function studio() {
  const preview = {
    paint: vi.fn<FinishPreview['paint']>(),
    pose: vi.fn<FinishPreview['pose']>(),
    orbit: vi.fn<FinishPreview['orbit']>(),
    zoom: vi.fn<FinishPreview['zoom']>(),
    dispose: vi.fn<FinishPreview['dispose']>(),
  };
  const handle = {
    getFinish: factoryFinish,
    applyFinish: vi.fn<FlightRuntime['applyFinish']>(() => true),
    inspectAircraft: vi.fn<FlightRuntime['inspectAircraft']>().mockResolvedValue(preview),
  };
  const dismiss = vi.fn<(stored?: boolean) => void>();
  return { handle, dismiss, preview };
}

async function openHangar(getFinish: FlightRuntime['getFinish'] = factoryFinish) {
  let rider: ReturnType<FlightRuntime['getRider']> = 'pilot';
  const handle = {
    ...studio().handle,
    getRider: () => rider,
    setRider: vi.fn<FlightRuntime['setRider']>(async (_id, choice) => {
      rider = choice;
      return true;
    }),
    getFinish,
    setAircraft: vi.fn<FlightRuntime['setAircraft']>().mockResolvedValue(undefined),
    getAircraftCover: vi.fn<FlightRuntime['getAircraftCover']>().mockResolvedValue(undefined),
  };
  await show(<Hangar handle={handle} aircraft="an-225" />, 'searchbox');
  return {
    handle,
    user: userEvent.setup(),
    search: screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search hangar' }),
  };
}

const frame = describeFrame(DEFAULT_FLIGHT_SETTINGS, createInitialTelemetry('swiss-alps', 0.8));
const code = flightCode({ kind: 'view', frame });
function flyby() {
  const handle: RevisitControls = {
    getMetrics: () => ({ aircraft: frame.aircraft }),
    setLivery: vi.fn<RevisitControls['setLivery']>(),
    setRider: vi.fn<RevisitControls['setRider']>().mockResolvedValue(true),
    setAircraft: vi.fn<RevisitControls['setAircraft']>(),
    setShot: vi.fn<RevisitControls['setShot']>(),
    teleportToLocation: vi.fn<RevisitControls['teleportToLocation']>(),
    setCloudCoverage: vi.fn<RevisitControls['setCloudCoverage']>(),
    setTimeOfDay: vi.fn<RevisitControls['setTimeOfDay']>(),
    setWeather: vi.fn<RevisitControls['setWeather']>(),
  };
  return { frame, handle, dismiss: vi.fn<() => void>(), resume: vi.fn<() => void>() };
}

describe('Manual flight handling', () => {
  async function flight(overrides: Partial<FlightSettings> = {}) {
    const session = await createLanguageSession({
      saved: 'en',
      languages: ['en'],
      save: () => true,
    });
    const context = {
      telemetry: new TelemetryStore(),
      viewportControls: new ViewportControlStore(),
      chrome: {
        cleanCaptureMode: false,
        controlsOpen: false,
        hudVisible: true,
        isFullscreen: false,
        setHudVisible() {},
        setControlsOpen() {},
        toggleFullscreen() {},
      },
    };
    const handle: Partial<FlightRuntime> = {
      setHandling: vi.fn<FlightRuntime['setHandling']>(),
      getAircraftAction: () => null,
      getGamepadConnected: () => false,
      getAltitudeState: () => ({
        msaActive: true,
        selectedAltM: 5486.4,
        currentAltM: 6000,
        effectiveTargetAltM: 6000,
        msaFloorM: 6000,
        mode: 'ALT',
      }),
    };
    const telemetry = { ...createInitialTelemetry('swiss-alps', 0.62), msaActive: true };
    const view = (settings: Partial<FlightSettings>) => {
      const params = { ...DEFAULT_FLIGHT_SETTINGS, autopilot: false, ...overrides, ...settings };
      const props = { params, telemetry, handle: handle as FlightRuntime };
      return (
        <LanguageProvider session={session}>
          <FlightContext.Provider value={context}>
            <FlightOptions {...props} close={() => {}} />
            <FlightHub
              {...props}
              quality={{ mode: 'auto', level: 'high', measuredMs: null }}
              radio={{ stationId: 'off', volume: 0, state: 'off' }}
              nav={{
                activeLocationId: null,
                locationLabel: '',
                locationTag: '',
                isNavigating: false,
              }}
              toast={null}
              notify={() => {}}
            />
          </FlightContext.Provider>
        </LanguageProvider>
      );
    };
    const { rerender } = render(view({}));
    return { handle, update: (settings: Partial<FlightSettings>) => rerender(view(settings)) };
  }

  it('applies and remembers the chosen handling without changing auto-level', async () => {
    const user = userEvent.setup();
    const save = vi.spyOn(preferences.handling, 'write').mockReturnValue(true);
    const { handle, update } = await flight();
    const autoLevel = () => screen.queryByRole('switch', { name: 'Auto-level' });
    visibleControls('Handling', 'Control response', 'Auto-level');
    expect(screen.queryByText('THR')).toBeNull();
    await user.click(screen.getByText('Advanced'));
    expect(handle.setHandling).toHaveBeenCalledExactlyOnceWith('advanced');
    expect(save).toHaveBeenCalledExactlyOnceWith('advanced');
    update({ handling: 'advanced' });
    expect(autoLevel()).toBeNull();
    expect(screen.getByText(/throttle.*stall/)).toBeDefined();
    await user.click(screen.getByText('Assisted'));
    expect(handle.setHandling).toHaveBeenLastCalledWith('assisted');
    expect(save).toHaveBeenLastCalledWith('assisted');
    update({ handling: 'assisted' });
    expect(autoLevel()?.getAttribute('aria-checked')).toBe('true');
  });

  it('shows lever travel and an altitude preset while hand flying, then restores guidance on autopilot', async () => {
    const { update } = await flight({ handling: 'advanced' });
    expect(screen.getByLabelText('Throttle').nextElementSibling?.textContent).toBe('50%');
    expect(screen.getByRole('slider', { name: 'Autopilot preset altitude' })).toBeDefined();
    expect(screen.queryByText(/Terrain clearance holds/)).toBeNull();
    expect(screen.getByText('Manual')).toBeDefined();
    update({ autopilot: true });
    expect(screen.queryByText('THR')).toBeNull();
    expect(screen.getByText('Terrain limit')).toBeDefined();
    expect(screen.getByText(/Terrain clearance holds/)).toBeDefined();
    expect(screen.getByRole('slider', { name: 'Selected altitude' })).toBeDefined();
  });

  it('keeps the original controls for vehicles without advanced handling', async () => {
    await flight({ aircraft: 'vesper', handling: 'advanced' });
    expect(screen.queryByText('Handling')).toBeNull();
    expect(screen.queryByText('THR')).toBeNull();
    expect(screen.getByRole('switch', { name: 'Auto-level' })).toBeDefined();
  });
});

describe('Flight menu controls', () => {
  it('exposes the displayed altitude and unit at each selector stop', () => {
    const slider = (index: number, display: string) => (
      <Range
        label="Selected altitude"
        min={0}
        max={29}
        step={1}
        value={index}
        display={display}
        onValue={vi.fn<(value: number) => void>()}
      />
    );
    const { rerender } = render(slider(22, '10,668 m · FL350'));
    const read = () =>
      screen.getByRole('slider', { name: 'Selected altitude' }).getAttribute('aria-valuetext');
    expect(read()).toBe('10,668 m · FL350');
    rerender(slider(29, '12,634 m · 41,450 FT'));
    expect(read()).toBe('12,634 m · 41,450 FT');
  });

  it('combines aircraft categories and search without changing the flight', async () => {
    const { user, search, handle } = await openHangar();
    const count = screen.getByRole('status');
    const fleet = Object.values(FLEET);
    const transports = fleet.filter((item) => item.category === 'transport');
    expect(count.textContent).toBe(fleet.length + ' models');
    const transport = screen.getByRole('radio', { name: 'Transport' });
    await user.click(transport);
    expect(screen.getAllByRole('region')).toHaveLength(transports.length);
    await user.type(search, 'an 225{Enter}');
    expect(count.textContent).toBe('1 / ' + fleet.length + ' models');
    expect(screen.getByRole('region').getAttribute('aria-current')).toBe('true');
    await user.keyboard('{Escape}');
    expect(search.value).toBe('');
    expect(transport.getAttribute('aria-checked')).toBe('true');
    expect(count.textContent).toBe(transports.length + ' / ' + fleet.length + ' models');
    await user.type(search, 'A350');
    expect(screen.getByRole('heading', { name: 'No matching models' })).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Show all' }));
    expect(document.activeElement).toBe(search);
    expect(screen.getAllByRole('region')).toHaveLength(fleet.length);
    expect(handle.setAircraft).not.toHaveBeenCalled();
    expect(handle.getAircraftCover).not.toHaveBeenCalled();
  });

  it('selects a cockpit pilot without loading a saddle rider or changing the livery', async () => {
    const { user, handle } = await openHangar();
    const card = within(screen.getByRole('region', { name: 'Cirrus SR22T G7' }));
    await user.click(card.getByRole('button', { name: 'Choose pilot' }));
    const kite = await screen.findByRole('radio', { name: 'Kite · Robot' });
    await waitFor(() => expect(kite.hasAttribute('disabled')).toBe(false));
    expect(screen.queryByRole('radio', { name: 'Astronaut' })).toBeNull();
    await user.click(kite);
    await waitFor(() => expect(handle.getRider()).toBe('robot'));
    expect(handle.setRider).toHaveBeenLastCalledWith('sr22t', 'robot', expect.anything());
    await user.click(screen.getByRole('radio', { name: 'No pilot' }));
    await waitFor(() => expect(handle.getRider()).toBeNull());
    await user.keyboard('{Escape}');
    expect(handle.applyFinish).not.toHaveBeenCalled();
    expect(handle.setAircraft).not.toHaveBeenCalled();
  });

  it('previews and commits a skin independently of crew on the mount', async () => {
    const { user, handle } = await openHangar();
    const plane = within(screen.getByRole('region', { name: 'Cirrus SR22T G7' }));
    expect(plane.queryByRole('button', { name: 'Choose rider' })).toBeNull();
    expect(plane.getByRole('button', { name: 'Livery studio' })).toBeTruthy();
    const card = within(screen.getByRole('region', { name: 'Vesper Wyvern' }));
    expect(card.getByRole('button', { name: 'Choose rider' })).toBeTruthy();
    const preview = async () => {
      await user.click(card.getByRole('button', { name: 'Livery studio' }));
      const rime = await screen.findByRole('radio', { name: 'Rime' });
      await waitFor(() => expect(rime.hasAttribute('disabled')).toBe(false));
      await user.click(rime);
      expect(rime.getAttribute('aria-checked')).toBe('true');
    };
    await preview();
    await user.keyboard('{Escape}');
    expect(handle.applyFinish).not.toHaveBeenCalled();
    await preview();
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    expect(handle.applyFinish).toHaveBeenCalledWith('vesper', { livery: 'rime' });
    expect(handle.setRider).not.toHaveBeenCalled();
    expect(handle.getRider()).toBe('pilot');
  });

  it('keeps the hangar image in sync with the saddle, without decoding a model just for a photo', async () => {
    const { user, handle } = await openHangar();
    const card = within(screen.getByRole('region', { name: 'Vesper Wyvern' }));
    const cover = () => card.getByRole('img').getAttribute('src');
    const saddle = async (path: string) => {
      await user.click(card.getByRole('button', { name: 'Saddle' }));
      expect(cover()).toContain(path);
      await user.click(card.getByRole('button', { name: 'Exterior' }));
    };
    expect(cover()).toContain('/plugins/wyverns/vesper/pilot.webp');
    await saddle('/plugins/wyverns/vesper/pilot-saddle.webp');
    await user.click(card.getByRole('button', { name: 'Choose rider' }));
    await user.click(await screen.findByRole('radio', { name: 'Astronaut' }));
    await waitFor(() => expect(handle.getRider()).toBe('astronaut'));
    await user.keyboard('{Escape}');
    expect(cover()).toContain('/plugins/astronaut/vesper.webp');
    await saddle('/plugins/astronaut/vesper-saddle.webp');
    await user.click(card.getByRole('button', { name: 'Choose rider' }));
    await user.click(await screen.findByRole('radio', { name: 'No rider' }));
    await waitFor(() => expect(handle.getRider()).toBeNull());
    await user.keyboard('{Escape}');
    expect(cover()).toContain('/vesper/hangar.webp');
    await saddle('/vesper/cockpit.webp');
    expect(handle.getAircraftCover).not.toHaveBeenCalled();
  });

  it('shows matched exterior and saddle photos for a custom skin and crew without a GLB load', async () => {
    const { user, handle } = await openHangar((id) =>
      id === 'vesper' ? { livery: 'rime' } : factoryFinish(id),
    );
    const card = within(screen.getByRole('region', { name: 'Vesper Wyvern' }));
    const check = async (base: string) => {
      expect(card.getByRole('img').getAttribute('src')).toContain(base + '-rime.webp');
      await user.click(card.getByRole('button', { name: 'Saddle' }));
      expect(card.getByRole('img').getAttribute('src')).toContain(base + '-rime-saddle.webp');
      await user.click(card.getByRole('button', { name: 'Exterior' }));
    };
    await check('/plugins/wyverns/vesper/pilot');
    for (const [name, base] of [
      ['Astronaut', '/plugins/astronaut/vesper'],
      ['No rider', '/plugins/wyverns/vesper/hangar'],
    ] as const) {
      await user.click(card.getByRole('button', { name: 'Choose rider' }));
      await user.click(await screen.findByRole('radio', { name }));
      await waitFor(() =>
        expect(handle.getRider()).toBe(name === 'Astronaut' ? 'astronaut' : null),
      );
      await user.keyboard('{Escape}');
      await check(base);
    }
    expect(handle.getAircraftCover).not.toHaveBeenCalled();
  });

  it('switches the rider in-place and keeps the last selection after a failed load', async () => {
    const { user, handle } = await openHangar();
    const card = within(screen.getByRole('region', { name: 'Vesper Wyvern' }));
    await user.click(card.getByRole('button', { name: 'Choose rider' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Choose rider' }));
    const pilot = dialog.getByRole('radio', { name: 'Fighter pilot' });
    const empty = dialog.getByRole('radio', { name: 'No rider' });
    await waitFor(() => expect(pilot.getAttribute('aria-checked')).toBe('true'));
    await user.click(empty);
    const selection = handle.setRider.mock.lastCall;
    expect(selection?.slice(0, 2)).toEqual(['vesper', null]);
    expect(selection?.[2]?.signal).toBeInstanceOf(AbortSignal);
    await waitFor(() => expect(empty.getAttribute('aria-checked')).toBe('true'));
    handle.setRider.mockRejectedValueOnce(new Error('offline'));
    await user.click(pilot);
    expect(await dialog.findByRole('alert')).toBeDefined();
    expect(empty.getAttribute('aria-checked')).toBe('true');
    await user.click(pilot);
    await waitFor(() => expect(pilot.getAttribute('aria-checked')).toBe('true'));
    expect(dialog.queryByRole('alert')).toBeNull();
    expect(handle.inspectAircraft).toHaveBeenCalledTimes(1);
    expect(handle.applyFinish).not.toHaveBeenCalled();
    expect(handle.setAircraft).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(card.getByText('Fighter pilot')).toBeDefined();
  });

  it('lets Escape dismiss the preview and cancel an unfinished rider download', async () => {
    const { user, handle } = await openHangar();
    const card = within(screen.getByRole('region', { name: 'Vesper Wyvern' }));
    await user.click(card.getByRole('button', { name: 'Choose rider' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Choose rider' }));
    const empty = dialog.getByRole('radio', { name: 'No rider' });
    await user.click(empty);
    await waitFor(() => expect(empty.getAttribute('aria-checked')).toBe('true'));
    handle.setRider.mockImplementationOnce(
      (_id, _choice, options) =>
        new Promise<boolean>((resolve) => {
          options?.signal?.addEventListener('abort', () => resolve(false));
        }),
    );
    await user.click(dialog.getByRole('radio', { name: 'Fighter pilot' }));
    const request = handle.setRider.mock.lastCall?.[2]?.signal;
    expect(request?.aborted).toBe(false);
    expect(dialog.getByRole('radio', { name: 'Fighter pilot' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(handle.getRider()).toBeNull();
    await user.keyboard('{Escape}');
    expect(request?.aborted).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(handle.getRider()).toBeNull();
  });

  it('finds airframes by model, registration, name and signature action', async () => {
    const { user, search } = await openHangar();
    for (const [query, name] of [
      ['Ａ３５０１０００', 'Airbus A350-1000'],
      ['巨龙 战斗机飞行员', 'Vesper Wyvern'],
      ['龙 宇航员', 'Vesper Wyvern'],
      ['wyvern 喷火', 'Vesper Wyvern'],
      ['N227 SR', 'Cirrus SR22T G7'],
      ['C17', 'Boeing C-17 Globemaster III'],
      ['空投', 'Boeing C-17 Globemaster III'],
      ['Buran', 'Antonov An-225 Mriya'],
      ['暴风雪号', 'Antonov An-225 Mriya'],
      ['cccp82060', 'Antonov An-225 Mriya'],
    ] as const) {
      fireEvent.input(search, { target: { value: query } });
      expect(screen.getByRole('region').getAttribute('aria-label')).toBe(name);
    }
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(search.value).toBe('');
    expect(document.activeElement).toBe(search);
  });

  it('waits for a custom livery to enter view and cancels its cover when filtered out', async () => {
    let notify: (visible: boolean) => void;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(onChange: (entries: { isIntersecting: boolean }[]) => void) {
          notify = (isIntersecting) => onChange([{ isIntersecting }]);
        }
        observe() {}
        disconnect() {}
      },
    );
    const custom = { ...factoryFinish('c-17'), livery: 'glacier' } as const;
    const { handle, search } = await openHangar((id) =>
      id === 'c-17' ? custom : factoryFinish(id),
    );
    notify!(false);
    expect(handle.getAircraftCover).not.toHaveBeenCalled();
    notify!(true);
    expect(handle.getAircraftCover).toHaveBeenCalledExactlyOnceWith(
      'c-17',
      expect.any(AbortSignal),
    );
    const [, signal] = handle.getAircraftCover.mock.calls[0]!;
    expect(signal.aborted).toBe(false);
    fireEvent.input(search, { target: { value: 'A350' } });
    expect(signal.aborted).toBe(true);
  });

  it('previews the cockpit separately and identifies the aircraft if switching fails', async () => {
    const { user, handle } = await openHangar();
    const card = within(screen.getByRole('region', { name: 'Boeing C-17 Globemaster III' }));
    await user.click(card.getByRole('button', { name: 'Flight deck' }));
    expect(card.getByRole('img').getAttribute('src')).toContain('cockpit.webp');
    await user.click(card.getByRole('button', { name: 'Exterior' }));
    expect(card.getByRole('img').getAttribute('src')).toContain('hangar.webp');
    expect(handle.setAircraft).not.toHaveBeenCalled();
    handle.setAircraft.mockRejectedValueOnce(new Error('offline'));
    await user.click(card.getByRole('button', { name: 'Fly' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Boeing C-17 Globemaster III');
    await user.click(card.getByRole('button', { name: 'Fly' }));
    expect(handle.setAircraft).toHaveBeenLastCalledWith('c-17');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the chosen shortcut tab as the controller connects and disconnects', async () => {
    const user = userEvent.setup();
    let connected = false;
    await show(
      <FlightShortcuts
        canWave
        systems={flightSystems('c-17')}
        shots={[{ id: 1 }, { id: 3 }]}
        getGamepadConnected={() => connected}
        dismiss={vi.fn<() => void>()}
      />,
    );
    const keyboard = screen.getByRole('tab', { name: 'Keyboard & mouse', selected: true });
    await waitFor(() => expect(document.activeElement).toBe(keyboard));
    const panel = () => within(screen.getByRole('tabpanel'));
    expect(panel().getByText('1 3')).toBeDefined();
    expect(panel().getByText('Wave').nextElementSibling?.textContent).toBe(
      keycap(FLIGHT_KEYS.wave),
    );
    expect(panel().queryByText('Airdrop supplies')).toBeNull();
    expect(panel().getByText('Landing gear').nextElementSibling?.textContent).toBe(
      keycap(FLIGHT_KEYS.gear),
    );
    connected = true;
    fireEvent(window, new Event('gamepadconnected'));
    expect(keyboard.getAttribute('aria-selected')).toBe('true');
    await user.keyboard('{ArrowRight}');
    expect(panel().getByRole('status').textContent).toBe('Connected');
    expect(panel().queryByText('Airdrop supplies')).toBeNull();
    expect(panel().getByText('Landing gear').nextElementSibling?.textContent).toBe(
      STANDARD_PAD.gear.name,
    );
    connected = false;
    fireEvent(window, new Event('gamepaddisconnected'));
    expect(panel().getByRole('status').textContent).toBe('Not connected');
  });

  it.each([
    ['airdrop', 'Airdrop supplies'],
    ['launch', 'Launch Buran'],
    ['restore', 'Restore Buran'],
  ] as const)('lists the %s command with the right input on each tab', async (command, label) => {
    const user = userEvent.setup();
    await show(
      <FlightShortcuts
        canWave={false}
        action={command}
        systems={flightSystems('c-17')}
        shots={[{ id: 1 }]}
        getGamepadConnected={() => true}
        dismiss={vi.fn<() => void>()}
      />,
    );
    const binding = () =>
      within(screen.getByRole('tabpanel')).getByText(label).nextElementSibling?.textContent;
    expect(binding()).toBe(STANDARD_PAD.aircraftAction.name);
    await user.click(screen.getByRole('tab', { name: 'Keyboard & mouse' }));
    expect(binding()).toBe(keycap(FLIGHT_KEYS.aircraftAction));
    expect(within(screen.getByRole('tabpanel')).queryByText('Wave')).toBeNull();
  });

  it('routes both bindings to flaps on fixed-gear aircraft', async () => {
    const user = userEvent.setup();
    await show(
      <FlightShortcuts
        canWave={false}
        systems={flightSystems('sr22t')}
        shots={[{ id: 1 }]}
        getGamepadConnected={() => true}
        dismiss={vi.fn<() => void>()}
      />,
    );
    const panel = () => within(screen.getByRole('tabpanel'));
    expect(panel().queryByText('Landing gear')).toBeNull();
    expect(panel().getByText('Flaps').nextElementSibling?.textContent).toBe(
      [STANDARD_PAD.flaps.name, STANDARD_PAD.gear.name].join(' / '),
    );
    await user.click(screen.getByRole('tab', { name: 'Keyboard & mouse' }));
    expect(panel().queryByText('Landing gear')).toBeNull();
    expect(panel().getByText('Flaps').nextElementSibling?.textContent).toBe(
      [FLIGHT_KEYS.flaps, FLIGHT_KEYS.gear].map(keycap).join(' / '),
    );
  });

  it('keeps the edited collage and active frame when the browser changes language', async () => {
    vi.stubGlobal(
      'URL',
      class extends URL {
        static override createObjectURL() {
          return 'blob:thumbnail';
        }
        static override revokeObjectURL() {}
      },
    );
    const session = await createLanguageSession({
      saved: 'auto',
      languages: ['en'],
      save: () => true,
    });
    const photos = ['A', 'B', 'C', 'D', 'E'].map((id, captured) => ({
      ...frame,
      id,
      captured,
      locationLabel: 'Waypoint ' + id,
      width: 1920,
      height: 1080,
      thumbnail: new Blob(),
    }));
    const user = userEvent.setup();
    render(
      <LanguageProvider session={session}>
        <PhotoCollage photos={photos} back={vi.fn<() => void>()} />
      </LanguageProvider>,
    );
    const layout = () =>
      within(
        screen.getByRole('group', { name: session.snapshot().translator.t('collage.layout') }),
      );
    const unused = photos.find(
      ({ locationLabel }) => !layout().queryByRole('img', { name: locationLabel }),
    )!;
    const name = (label: string) => label.includes(unused.locationLabel);
    await user.click(layout().getAllByRole('button', { pressed: false })[0]!);
    await user.click(screen.getByRole('button', { name }));
    await user.click(layout().getByRole('button', { name }));

    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['fr-CA']);
    fireEvent(window, new Event('languagechange'));
    await waitFor(() => expect(document.documentElement.lang).toBe('fr'));
    expect(layout().getByRole('button', { pressed: true, name })).toBeDefined();
  });

  it('keeps the livery panel quiet until the committed name is invalid', async () => {
    const { handle, dismiss } = studio();
    await show(<LiveryStudio id="sr22t" handle={handle} dismiss={dismiss} />);
    const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Apply' });
    const input = screen.getByRole<HTMLInputElement>('textbox', { name: 'Airline' });
    await waitFor(() => expect(save.disabled).toBe(false));
    expect(document.body.textContent).not.toMatch(/\d+\s*\/\s*24|Hidden|Saved on this device/);
    await act(async () => input.focus());
    fireEvent.compositionStart(input);
    fireEvent.input(input, { target: { value: '航'.repeat(25) } });
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.compositionEnd(input, { data: '航'.repeat(25) });
    expect((await screen.findByRole('alert')).textContent).toContain('24');
    expect(save.disabled).toBe(true);
    expect(input.getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id);
    fireEvent.input(input, { target: { value: '航'.repeat(24) } });
    await waitFor(() => expect(save.disabled).toBe(false));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(handle.applyFinish).not.toHaveBeenCalled();
  });

  it('separates visibility from the label, previews choices and applies only on request', async () => {
    const user = userEvent.setup();
    const { handle, dismiss, preview } = studio();
    await show(<LiveryStudio id="a350-1000" handle={handle} dismiss={dismiss} />);
    const controls = visibleControls(
      'Livery',
      'Show Airline',
      'Airline',
      'Show X',
      'Show GitHub',
      'Hide all',
      'Reset',
      'Apply',
    );
    const livery = controls.find((entry) => entry.label === 'Livery');
    const glacier = livery?.items?.find((item) => item.label === 'Glacier');
    expect(glacier).toBeDefined();
    await operate({ ref: 'Livery', action: 'setValue', args: [glacier!.value] });
    for (const name of ['Show Airline', 'Show GitHub', 'Show X']) {
      const toggle = screen.getByRole('switch', { name });
      const initial = toggle.getAttribute('aria-checked');
      toggle.focus();
      await user.keyboard('[Space]');
      expect(toggle.getAttribute('aria-checked')).not.toBe(initial);
      if (initial === 'true') await user.keyboard('[Space]');
    }
    visibleControls('Airline', 'GitHub', 'X');
    await operate(
      { ref: 'Airline', action: 'setValue', args: ['Pacific'] },
      { ref: 'GitHub', action: 'setValue', args: ['local-pilot'] },
      { ref: 'X', action: 'setValue', args: ['local_pilot'] },
      { ref: 'Side', action: 'press' },
    );
    const draft = {
      livery: 'glacier',
      airline: { text: 'Pacific', visible: true },
      github: { text: 'local-pilot', visible: true },
      x: { text: 'local_pilot', visible: true },
    };
    await waitFor(() => expect(preview.paint).toHaveBeenLastCalledWith(draft));
    expect(preview.pose).toHaveBeenCalledWith('profile');
    expect(handle.applyFinish).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    expect(handle.applyFinish).toHaveBeenCalledWith('a350-1000', draft);
    expect(dismiss).toHaveBeenCalledWith(true);
  });

  it('can hide a handle without losing it and discard an entire draft', async () => {
    const user = userEvent.setup();
    const { handle, dismiss } = studio();
    await show(<LiveryStudio id="sr22t" handle={handle} dismiss={dismiss} />);
    const press = async (name: string) => user.click(screen.getByRole('button', { name }));
    const marks = () =>
      screen.queryAllByRole<HTMLInputElement>('textbox').map((input) => input.value);
    const creator = ['FELIX YANG', 'felixpy', 'gofelixpy'];
    expect(marks()).toEqual(creator);
    await press('TAILFIN');
    expect(marks()).toEqual(['TAILFIN']);
    await press('Felix Yang');
    expect(marks()).toEqual(creator);
    const github = screen.getByRole<HTMLInputElement>('textbox', { name: 'GitHub' });
    await user.clear(github);
    await user.type(github, 'a--b');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Apply' }).disabled).toBe(true);
    await press('Hide all');
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(screen.queryByRole('alert')).toBeNull();
    await user.click(screen.getByRole('switch', { name: 'Show GitHub' }));
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'GitHub' }).value).toBe('a--b');
    await press('Reset');
    expect(marks()).toEqual(creator);
    await press('Cancel');
    expect(dismiss).toHaveBeenCalledWith();
    expect(handle.applyFinish).not.toHaveBeenCalled();
  });

  it('shares a tagged flight and imports the entire caption', async () => {
    const user = userEvent.setup();
    const share = vi.fn<Navigator['share']>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { configurable: true, value: share });
    const props = flyby();
    await show(<FlybyDialog {...props} />);
    visibleControls('Import', 'Share');
    const request = { ref: 'Share', action: 'press' };
    expect((await agent.act({ steps: [request] })).ok).toBe(false);
    expect(share).not.toHaveBeenCalled();
    approve = true;
    await operate(request);
    expect(share).toHaveBeenCalledWith({ text: code + '\n#Tailfin' });
    await user.click(screen.getByRole('button', { name: 'Import' }));
    const field = screen.getByRole<HTMLTextAreaElement>('textbox');
    await user.click(field);
    await user.paste(share.mock.calls[0]![0]!.text);
    await user.click(screen.getByRole('button', { name: 'Fly here' }));
    await waitFor(() => expect(props.resume).toHaveBeenCalledOnce());
    expect(props.handle.setShot).toHaveBeenCalledWith(frame.shotId);
    expect(props.handle.teleportToLocation).toHaveBeenCalledOnce();
  });

  it('keeps sharing to two choices and never copies after a native cancellation', async () => {
    const user = userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const share = vi
      .fn<Navigator['share']>()
      .mockRejectedValue(new DOMException('Cancelled', 'AbortError'));
    Object.defineProperty(navigator, 'share', { configurable: true, value: share });
    await show(<FlybyDialog {...flyby()} />);
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      '',
      'Share',
      'Import',
    ]);
    expect(screen.queryByRole('tab')).toBeNull();
    const button = screen.getByRole('button', { name: 'Share' });
    await user.click(button);
    expect(document.activeElement).toBe(button);
    expect(share).toHaveBeenCalledOnce();
    expect(write).not.toHaveBeenCalled();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('copies a ready-to-send caption when a share sheet is unavailable', async () => {
    const user = userEvent.setup();
    await show(<FlybyDialog {...flyby()} />);
    await user.click(screen.getByRole('button', { name: 'Share' }));
    expect(await navigator.clipboard.readText()).toBe(code + '\n#Tailfin');
    expect(screen.getByRole('button', { name: 'Copied' })).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Import' }));
    expect(document.activeElement).toBe(screen.getByRole('textbox'));
    await user.click(screen.getByRole('button', { name: 'Paste' }));
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Fly here' })),
    );
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Fly here' }).disabled).toBe(
      false,
    );
    expect(screen.queryByRole('textbox')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    const editor = screen.getByRole<HTMLTextAreaElement>('textbox');
    expect(editor.value).toBe(code + '\n#Tailfin');
    expect(document.activeElement).toBe(editor);
    expect(editor.selectionStart).toBe(0);
    expect(editor.selectionEnd).toBe(editor.value.length);
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Import' }));
  });

  it('uses the clipboard when the share sheet rejects the payload before opening', async () => {
    const user = userEvent.setup();
    const share = vi.fn<Navigator['share']>().mockResolvedValue(undefined);
    Object.defineProperties(navigator, {
      share: { configurable: true, value: share },
      canShare: { configurable: true, value: () => false },
    });
    await show(<FlybyDialog {...flyby()} />);
    await user.click(screen.getByRole('button', { name: 'Share' }));
    expect(share).not.toHaveBeenCalled();
    expect(await navigator.clipboard.readText()).toBe(code + '\n#Tailfin');
  });

  it('does not open multiple share sheets while a request is pending', async () => {
    const user = userEvent.setup();
    const sheet = deferred<void>();
    const share = vi.fn<Navigator['share']>().mockReturnValue(sheet.promise);
    Object.defineProperty(navigator, 'share', { configurable: true, value: share });
    await show(<FlybyDialog {...flyby()} />);
    const send = screen.getByRole('button', { name: 'Share' });
    await user.click(send);
    expect(send.hasAttribute('data-pending')).toBe(true);
    await user.keyboard('{Enter}');
    expect(share).toHaveBeenCalledOnce();
    await act(async () => {
      sheet.resolve();
      await sheet.promise;
    });
    await waitFor(() => expect(send.hasAttribute('data-pending')).toBe(false));
    expect(document.activeElement).toBe(send);
  });

  it('ignores a clipboard response after leaving the import editor', async () => {
    const user = userEvent.setup();
    const pending = deferred<string>();
    vi.spyOn(navigator.clipboard, 'readText').mockReturnValueOnce(pending.promise);
    await show(<FlybyDialog {...flyby()} />);
    await user.click(screen.getByRole('button', { name: 'Import' }));
    await user.click(screen.getByRole('button', { name: 'Paste' }));
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await act(async () => {
      pending.resolve(code);
      await pending.promise;
    });
    expect(screen.getByRole('button', { name: 'Share' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Fly here' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Import' }));
    expect(screen.getByRole<HTMLTextAreaElement>('textbox').value).toBe('');
  });

  it('selects the entire caption for manual copy if both APIs are blocked', async () => {
    const user = userEvent.setup();
    const share = vi
      .fn<Navigator['share']>()
      .mockRejectedValue(new DOMException('Denied', 'NotAllowedError'));
    Object.defineProperty(navigator, 'share', { configurable: true, value: share });
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('Blocked'));
    await show(<FlybyDialog {...flyby()} />);
    await user.click(screen.getByRole('button', { name: 'Share' }));
    const fallback = await screen.findByRole<HTMLTextAreaElement>('textbox', {
      name: /copy the text manually/,
    });
    expect(fallback.value).toBe(code + '\n#Tailfin');
    expect(fallback.selectionEnd).toBe(fallback.value.length);
    expect(fallback.selectionStart).toBe(0);
  });

  it('allows a paste error to be corrected and requires confirmation before flight', async () => {
    const user = userEvent.setup();
    const props = flyby();
    await show(<FlybyDialog {...props} initial={'tf:bad'} />);
    const input = screen.getByRole<HTMLTextAreaElement>('textbox');
    expect(document.activeElement).toBe(input);
    const go = screen.getByRole<HTMLButtonElement>('button', { name: 'Fly here' });
    expect(go.disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toContain('Check');
    await user.clear(input);
    await user.type(input, '68.15, 13.61');
    expect(go.disabled).toBe(false);
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(props.handle.teleportToLocation).not.toHaveBeenCalled();
    await user.paste('#Tailfin\n' + code);
    const confirm = screen.getByRole<HTMLButtonElement>('button', { name: 'Fly here' });
    expect(confirm.disabled).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(document.activeElement).toBe(confirm);
    expect(props.handle.teleportToLocation).not.toHaveBeenCalled();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(props.resume).toHaveBeenCalledOnce());
    expect(props.handle.teleportToLocation).toHaveBeenCalledOnce();
  });
});
