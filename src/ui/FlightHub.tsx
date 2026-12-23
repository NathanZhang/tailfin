import { APP_KEYS, keycap } from '@/config/flight-controls';
import { flightInstruments } from './flight-instruments';
import { aircraftName, motionFor } from '@/config/fleet.catalog';
import { supportsAdvancedHandling } from '@/config/flight-profiles';
import { throttleLever } from '@/simulation/propulsion';
import { useUi } from '@/i18n/LanguageProvider';
import { FlightToast, type FlightNotice } from './FlightToast';
import { useFlightContext } from '@engine/core/FlightContext';
import { useViewportControls } from '@engine/core/viewport-controls';
import { Button } from '@ui-sdk/react/button';
import {
  Camera,
  ChevronDown,
  Eye,
  EyeOff,
  Images,
  Maximize,
  Minimize,
  Pause,
  Play,
  Settings2,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { QualityStatus } from '@engine/core/flight-quality';
import type { NavigationStatusEvent, RadioStatus } from '@/contracts';
import { Brand } from './Controls';
import { photograph } from '@/capture/flight-album';
import { FlightMenu, type Page } from './menu/FlightMenu';
import type { OptionProps } from './menu/FlightOptions';
import './hub.css';
import './menu/menu.css';
import './atlas/atlas.css';
import './menu/panels.css';
import './hangar/hangar.css';

export function LoadingFlight() {
  const { t, format } = useUi();
  const { viewportControls, chrome } = useFlightContext();
  const progress = useViewportControls(viewportControls).loadingProgress ?? 0;
  if (chrome?.cleanCaptureMode) return null;
  return (
    <div className="tf-ui tf-loading">
      <Brand />
      <progress aria-label={t('app.prepare')} value={progress} max={1} />
      <span className="tf-loading-status">
        {t('app.prepare')}　{format.percent(progress)}
      </span>
    </div>
  );
}

function Instruments({ params, telemetry: f }: OptionProps) {
  const { t, format } = useUi();
  const profile = motionFor(params.aircraft);
  const display = flightInstruments(profile, format.number);
  const manualAdvanced =
    params.handling === 'advanced' && !params.autopilot && supportsAdvancedHandling(profile);
  return (
    <aside aria-label={t('hud.title')} className="tf-hud">
      <div>
        <span>{format.location(f.locationLabel)}</span>
        <small>{aircraftName(params.aircraft).toUpperCase()}</small>
      </div>
      <div>
        <small title={t(display.speedTitle)} aria-label={t(display.speedTitle)}>
          {display.speedLabel}
        </small>
        <span>{display.speed(f.tasKt)}</span>
      </div>
      <div>
        <small title={t('flight.heading')} aria-label={t('flight.heading')}>
          HDG
        </small>
        <span>{String(Math.round(f.headingDeg) % 360).padStart(3, '0')}°</span>
      </div>
      <div>
        <small title={t('flight.altitude')} aria-label={t('flight.altitude')}>
          ALT
        </small>
        <span>{display.altitude(f.posY)}</span>
      </div>
      <div>
        <small title={t('flight.vertical')} aria-label={t('flight.vertical')}>
          V/S
        </small>
        <span>{display.verticalSpeed(f.vsiFpm)}</span>
      </div>
      {manualAdvanced && (
        <div>
          <small title={t('flight.throttle')} aria-label={t('flight.throttle')}>
            THR
          </small>
          <span>{format.percent(throttleLever(f.throttle))}</span>
        </div>
      )}
      <span className="tf-pill">
        {!manualAdvanced && f.msaActive
          ? t('hud.terrain')
          : params.autopilot
            ? 'AP'
            : t('flight.manual')}
      </span>
    </aside>
  );
}

interface HubProps extends OptionProps {
  nav: NavigationStatusEvent;
  quality: QualityStatus;
  radio: RadioStatus;
  toast: FlightNotice | null;
  notify: (toast: FlightNotice) => void;
}
export function FlightHub(props: HubProps) {
  const { t, format } = useUi();
  const { handle, params, quality, radio, nav, toast, notify } = props;
  const { chrome, viewportControls } = useFlightContext();
  const vp = useViewportControls(viewportControls);
  const [page, setPage] = useState<Page>('atlas');
  const [version, setVersion] = useState(0);
  const photographing = useRef(false);
  const [armed, setArmed] = useState(false);
  const storm = params.weather === 'imc-storm' || params.weather === 'thunderstorm';
  const flashEnabled =
    storm &&
    !params.reduceFlashes &&
    vp.layerToggles.every(
      (layer) =>
        layer.visible ||
        (layer.id !== 'weatherFx' && (layer.id !== 'clouds' || params.weather !== 'imc-storm')),
    );
  const snap = useCallback(async () => {
    if (photographing.current) return;
    photographing.current = true;
    try {
      const shot = await photograph(handle, params);
      if (shot) setVersion((v) => v + 1);
      notify({
        type: 'photo',
        size: shot ? shot.width + ' × ' + shot.height : null,
      });
    } catch {
      notify({
        type: 'camera',
        action: 'photoError',
      });
    } finally {
      photographing.current = false;
    }
  }, [handle, notify, params]);
  const open = chrome?.controlsOpen ?? false;
  const toggleFlash = useCallback(() => {
    if (!flashEnabled) {
      notify({
        type: 'camera',
        action: storm ? 'flashSettings' : 'flashWeather',
      });
      return;
    }
    setArmed(!armed);
    notify({
      type: 'camera',
      action: armed ? 'flashOff' : 'waiting',
    });
  }, [armed, flashEnabled, notify, storm]);
  if (armed && (!flashEnabled || chrome?.cleanCaptureMode)) setArmed(false);
  useEffect(() => {
    if (!armed || open || vp.paused) return;
    return handle.onLightningFrame(() => {
      setArmed(false);
      void snap();
    });
  }, [armed, snap, handle, open, vp.paused]);
  useEffect(() => {
    if (open || chrome?.cleanCaptureMode) return;
    function key(e: KeyboardEvent) {
      if (
        e.isComposing ||
        e.defaultPrevented ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        e.repeat ||
        e.code !== APP_KEYS.photograph
      )
        return;
      if (
        e.target instanceof Element &&
        e.target.closest('input,textarea,dialog,[contenteditable]')
      )
        return;
      e.preventDefault();
      if (e.shiftKey) toggleFlash();
      else void snap();
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [snap, toggleFlash, open, chrome?.cleanCaptureMode]);
  if (!chrome || chrome.cleanCaptureMode) return null;
  const close = () => chrome.setControlsOpen(false);
  function menu(next?: Page) {
    if (next) setPage(next);
    chrome?.setControlsOpen(true);
  }
  const note = toast && (open || !nav.isNavigating || toast.type !== 'navigation') && (
    <FlightToast event={toast} aircraft={params.aircraft} />
  );
  return (
    <div className="tf-ui">
      {!open && (
        <>
          <nav className="tf-hotspot" aria-label={t('hud.shortcuts')}>
            <div className="tf-quick">
              <Button
                title={t('album.take') + ' (' + keycap(APP_KEYS.photograph) + ')'}
                aria-label={t('album.take')}
                onClick={snap}
              >
                <Camera size={18} />
              </Button>
              {flashEnabled && (
                <Button
                  title={
                    t(armed ? 'hud.cancelFlash' : 'hud.nextFlash') +
                    ' (⇧ ' +
                    keycap(APP_KEYS.photograph) +
                    ')'
                  }
                  aria-label={t('hud.shutter')}
                  aria-pressed={armed}
                  onClick={toggleFlash}
                >
                  <Zap size={17} />
                </Button>
              )}
              <Button
                title={t('hud.album')}
                aria-label={t('hud.album')}
                onClick={() => menu('album')}
              >
                <Images size={18} />
              </Button>
              <Button
                title={t('flight.hud') + ' (' + keycap(APP_KEYS.hud) + ')'}
                aria-label={t('hud.toggle')}
                aria-pressed={chrome.hudVisible}
                onClick={() => chrome.setHudVisible((v) => !v)}
              >
                {chrome.hudVisible ? <EyeOff size={18} /> : <Eye size={18} />}
              </Button>
              <Button
                title={t('keys.fullscreen') + ' (' + keycap(APP_KEYS.fullscreen) + ')'}
                aria-label={t('hud.fullscreen')}
                onClick={chrome.toggleFullscreen}
              >
                {chrome.isFullscreen ? <Minimize size={17} /> : <Maximize size={17} />}
              </Button>
              <Button
                className="tf-menu-button"
                title={t('menu.title') + ' (Esc)'}
                aria-label={t('hud.open')}
                onClick={() => menu()}
              >
                <Settings2 size={19} />
                <kbd>Esc</kbd>
              </Button>
            </div>
            <ChevronDown className="tf-touch-hint" size={14} />
          </nav>
          {chrome.hudVisible && <Instruments {...props} />}
          {vp.paused && (
            <Button className="tf-paused" onClick={() => viewportControls.setPaused(false)}>
              <Pause size={13} />
              {t('hud.paused')} <Play size={13} />
            </Button>
          )}
          {nav.isNavigating && (
            <output className="tf-navigating">
              <span />
              {t('hud.loading', { place: format.place(nav.activeLocationId, nav.locationLabel) })}
            </output>
          )}
        </>
      )}
      {open && (
        <FlightMenu
          note={note}
          {...props}
          page={page}
          setPage={setPage}
          close={close}
          snap={snap}
          activeId={nav.activeLocationId}
          version={version}
          quality={quality}
          radio={radio}
        />
      )}
      {!open && note}
    </div>
  );
}
