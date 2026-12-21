import { aircraftName, FLEET, HANGAR_AIRCRAFT, supportsCamera } from '@/config/fleet.catalog';
import { FLIGHT_KEYS, keycap } from '@/config/flight-controls';
import { useUi } from '@/i18n/LanguageProvider';
import { Button } from '@ui-sdk/react/button';
import { LiveryStudio } from './LiveryStudio';
import { LIVERIES } from '@/config/liveries.catalog';
import { Check, ChevronRight, ScanEye, Paintbrush } from 'lucide-react';
import { factoryFinish, sameFinish } from '@/aircraft/finish';
import { useEffect, useState } from 'react';
import type { AircraftId, FlightRuntime } from '@/contracts';
import { artwork } from '../Controls';

const fleet = HANGAR_AIRCRAFT.map((id) => ({
  id,
  ...FLEET[id],
  name: aircraftName(id),
}));

type HangarControls = Pick<
  FlightRuntime,
  'getFinish' | 'getAircraftCover' | 'setAircraft' | 'applyFinish' | 'inspectAircraft'
>;

function AircraftCover({
  item,
  handle,
  inside,
}: {
  item: (typeof fleet)[number];
  handle: HangarControls;
  inside: boolean;
}) {
  const finish = handle.getFinish(item.id);
  const [saved, setSaved] = useState<{ finish: typeof finish; url: string }>();
  const stock = !item.paintable || sameFinish(finish, factoryFinish(item.id));
  useEffect(() => {
    if (inside || stock || saved?.finish === finish) return;
    const controller = new AbortController();
    void handle
      .getAircraftCover(item.id, controller.signal)
      .then((url) => {
        if (!controller.signal.aborted && url) setSaved({ finish, url });
      })
      .catch(() => {
        /* Keep the flight photograph when a model cannot be loaded. */
      });
    return () => controller.abort();
  }, [finish, handle, inside, item.id, saved, stock]);
  const cover = inside
    ? artwork(item.art + '/cockpit')
    : !stock && saved?.finish === finish
      ? saved.url
      : artwork(item.art + '/hangar');
  return (
    <img
      fetchPriority="high"
      alt={item.name}
      className="tf-cover"
      key={String(inside)}
      src={cover}
    />
  );
}

export function Hangar({ handle, aircraft }: { handle: HangarControls; aircraft: AircraftId }) {
  const { t, format } = useUi();
  const [studio, setStudio] = useState<AircraftId>();
  const [sessionOnly, setSessionOnly] = useState<AircraftId>();
  const [busy, setBusy] = useState<AircraftId>();
  const [deck, setDeck] = useState<AircraftId>();
  const [error, setError] = useState(false);
  const board = async (id: AircraftId) => {
    setBusy(id);
    setError(false);
    try {
      await handle.setAircraft(id);
    } catch {
      setError(true);
    } finally {
      setBusy(undefined);
    }
  };
  return (
    <div className="tf-hangar">
      {fleet.map((item) => (
        <section data-airframe={item.id} className="tf-jet" key={item.id}>
          <div className="tf-hangar-view">
            <AircraftCover item={item} handle={handle} inside={deck === item.id} />
            <span>{item.tag}</span>

            {supportsCamera(item.id, 'cockpit') && (
              <Button
                className="tf-view-toggle"
                aria-pressed={deck === item.id}
                onClick={() => setDeck(deck === item.id ? undefined : item.id)}
              >
                <ScanEye size={16} />
                {t(deck === item.id ? 'hangar.exterior' : 'camera.cockpit')}
              </Button>
            )}
          </div>
          <div className="tf-hangar-info">
            {item.family && <div className="tf-eyebrow">{t(`hangar.${item.family}`)}</div>}
            <h2>{item.name}</h2>
            <dl>
              <div>
                <dt>{t('hangar.span')}</dt>
                <dd>{format.number(item.span)} m</dd>
              </div>
              <div>
                {'jet' in item.motion ? (
                  <>
                    <dt>{t('hangar.speedLimit')}</dt>
                    <dd>
                      {t('hangar.mach', { value: format.number(item.motion.jet.maximumMach) })} /{' '}
                      {format.number(item.motion.maximumKt)} KCAS
                    </dd>
                  </>
                ) : (
                  <>
                    <dt>{t('hangar.speed')}</dt>
                    <dd>{format.number(item.motion.cruiseKt)} kt</dd>
                  </>
                )}
              </div>
              {'weapons' in item.motion && (
                <div>
                  <dt>
                    {t('keys.cycleWeapon')} <kbd>{keycap(FLIGHT_KEYS.cycleWeapon)}</kbd>
                  </dt>
                  <dd>
                    <span>{item.motion.weapons.gunPod}</span> / {item.motion.weapons.missile}{' '}
                    <kbd>{keycap(FLIGHT_KEYS.fire)}</kbd>
                  </dd>
                </div>
              )}
              {item.paintable && (
                <div>
                  <dt>{t('studio.paint')}</dt>
                  <dd>{LIVERIES[handle.getFinish(item.id).livery].name}</dd>
                </div>
              )}
            </dl>
            <div className="tf-jet-actions">
              {item.paintable && (
                <Button
                  className="tf-secondary"
                  disabled={busy !== undefined}
                  aria-haspopup="dialog"
                  onClick={() => setStudio(item.id)}
                >
                  <Paintbrush size={17} />
                  {t('studio.edit')}
                </Button>
              )}
              {item.id === aircraft ? (
                <span className="tf-current-aircraft">
                  <Check size={16} />
                  {t('hangar.current')}
                </span>
              ) : (
                <Button
                  disabled={busy !== undefined}
                  className="tf-primary"
                  onClick={() => board(item.id)}
                >
                  {busy === item.id ? t('hangar.preparing') : t('hangar.switch')}
                  {busy !== item.id && <ChevronRight size={17} />}
                </Button>
              )}
            </div>
            {sessionOnly === item.id && <output>{t('studio.session')}</output>}
            {error && item.id !== aircraft && <p role="alert">{t('hangar.error')}</p>}
          </div>
        </section>
      ))}
      {studio && (
        <LiveryStudio
          id={studio}
          handle={handle}
          dismiss={(stored) => {
            if (stored !== undefined) setSessionOnly(stored ? undefined : studio);
            setStudio(undefined);
          }}
        />
      )}
    </div>
  );
}
