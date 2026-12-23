import {
  aircraftDefinition,
  aircraftName,
  compatibleRiders,
  isPaintable,
  ridersEnabled,
  supportsMarkings,
  vehicleSpec,
  riders,
  FLEET,
  supportsCamera,
  type AircraftDefinition,
} from '@/config/fleet.catalog';
import { flightInstruments } from '../flight-instruments';
import { useUi } from '@/i18n/LanguageProvider';
import { Input } from '@ui-sdk/react/input';
import { Button } from '@ui-sdk/react/button';
import { RiderStudio, riderName, crewLabels } from './RiderStudio';
import { LiveryStudio } from './LiveryStudio';
import { LIVERIES } from '@/config/liveries.catalog';
import { Check, ChevronRight, ScanEye, Paintbrush, Search, X } from 'lucide-react';
import { factoryFinish, sameFinish } from '@/aircraft/finish';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AircraftId, HangarControls } from '@/contracts';
import { artwork, Options } from '../Controls';

type Category = AircraftDefinition['category'];
const fleet = (Object.keys(FLEET) as AircraftId[]).map((id) => {
  const definition = aircraftDefinition(id);
  return { id, ...definition, name: aircraftName(id) };
});
const categories = [...new Set(fleet.map(({ category }) => category))];

function compact(text: string) {
  return text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

function AircraftCover({
  item,
  handle,
  inside,
}: {
  item: (typeof fleet)[number];
  handle: HangarControls;
  inside: boolean;
}) {
  const image = useRef<HTMLImageElement>(null);
  const finish = isPaintable(item.id) ? handle.getFinish(item.id) : undefined;
  const vehicle = vehicleSpec(item.id);
  const rider = ridersEnabled(item.id) ? handle.getRider(item.id) : null;
  const art = rider && (riders[rider].covers?.[item.id] ?? vehicle?.covers?.[rider]);
  const photos =
    finish && !('airline' in finish)
      ? rider
        ? art && typeof art !== 'string'
          ? art.liveries?.[finish.livery]
          : undefined
        : vehicle?.liveries?.find(({ id }) => id === finish.livery)?.photos
      : undefined;
  const pairing = photos?.exterior ?? (typeof art === 'string' ? art : art?.exterior);
  const cockpit =
    photos?.cockpit ?? (art && typeof art !== 'string' ? art.cockpit : item.art + '/cockpit');
  const variant = JSON.stringify([finish, rider]);
  const [saved, setSaved] = useState<{ variant: typeof variant; url: string }>();
  const stock =
    !!photos ||
    ((!finish || sameFinish(finish, factoryFinish(item.id))) && (!rider || !!pairing || !vehicle));
  useEffect(() => {
    if (inside || stock || saved?.variant === variant || !image.current) return;
    const controller = new AbortController();
    const observer = new IntersectionObserver((entries) => {
      if (controller.signal.aborted || !entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      void handle
        .getAircraftCover(item.id, controller.signal)
        .then((url) => {
          if (!controller.signal.aborted && url) setSaved({ variant, url });
        })
        .catch(() => {});
    });
    observer.observe(image.current);
    return () => {
      observer.disconnect();
      controller.abort();
    };
  }, [image, variant, handle, inside, item.id, saved, stock]);
  const cover = inside
    ? artwork(cockpit)
    : !stock && saved?.variant === variant
      ? saved.url
      : artwork(pairing ?? item.art + '/hangar');
  return (
    <img
      ref={image}
      loading="lazy"
      decoding="async"
      alt={item.name}
      className="tf-cover"
      key={String(inside)}
      src={cover}
    />
  );
}

export function Hangar({ handle, aircraft }: { handle: HangarControls; aircraft: AircraftId }) {
  const { t, format, locale } = useUi();
  const [studio, setStudio] = useState<{ id: AircraftId; mode: 'paint' | 'rider' }>();
  const [sessionOnly, setSessionOnly] = useState<AircraftId>();
  const [busy, setBusy] = useState<AircraftId>();
  const [deck, setDeck] = useState<AircraftId>();
  const [error, setError] = useState<AircraftId>();
  const [category, setCategory] = useState<Category | 'all'>('all');
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const index = useMemo(
    () =>
      fleet.map((item) => ({
        item,
        fields: [
          item.name,
          item.id,
          item.tag,
          ...(item.aliases ?? []),
          ...compatibleRiders(item.id).flatMap((key) => [key, ...Object.values(riders[key].name)]),
          t(`aircraftTypes.${item.category}`),
          t(`aircraftTypes.${item.category}`, { lng: 'en' }),
          ...(item.family ? [item.family, t(`hangar.${item.family}`)] : []),
          ...(item.action === 'primary'
            ? Object.values(vehicleSpec(item.id)?.primary?.label ?? {})
            : item.action
              ? [item.action, t(`action.${item.action}`), t(`hangar.${item.action}`)]
              : []),
        ].map(compact),
      })),
    [t],
  );
  const terms = query.split(/\s+/u).map(compact).filter(Boolean);
  const matches = index.filter(
    ({ item, fields }) =>
      (category === 'all' || item.category === category) &&
      terms.every((term) => fields.some((field) => field.includes(term))),
  );
  const count = format.number(fleet.length);
  const shown =
    matches.length === fleet.length ? count : format.number(matches.length) + ' / ' + count;
  const filter = (nextQuery: string, nextCategory = category) => {
    setQuery(nextQuery);
    setCategory(nextCategory);
    if (list.current) list.current.scrollTop = 0;
  };
  const clear = (nextCategory = category) => {
    filter('', nextCategory);
    search.current?.focus();
  };
  function closeStudio(stored?: boolean) {
    if (stored !== undefined) setSessionOnly(stored ? undefined : studio?.id);
    setStudio(undefined);
  }

  const board = async (id: AircraftId) => {
    setBusy(id);
    setError(undefined);
    try {
      await handle.setAircraft(id);
    } catch {
      setError(id);
    } finally {
      setBusy(undefined);
    }
  };
  function customization(id: AircraftId) {
    const paint = isPaintable(id);
    const crew = compatibleRiders(id).length > 0;
    const labels = crewLabels(id);
    const both = paint && crew;
    if (!paint && !crew) return null;
    return (
      <div className="tf-customize">
        {crew && (
          <Button
            className="tf-link"
            aria-haspopup="dialog"
            aria-label={t(labels.choose)}
            disabled={busy !== undefined}
            onClick={() => setStudio({ id, mode: 'rider' })}
          >
            {t(both ? labels.name : labels.choose)}
          </Button>
        )}
        {paint && (
          <Button
            className="tf-link"
            aria-haspopup="dialog"
            aria-label={t('studio.edit')}
            disabled={busy !== undefined}
            onClick={() => setStudio({ id, mode: 'paint' })}
          >
            {!both && <Paintbrush size={17} />}
            {t(both ? 'studio.paint' : 'studio.edit')}
          </Button>
        )}
      </div>
    );
  }

  function details(id: AircraftId) {
    if (ridersEnabled(id))
      return (
        <div>
          <dt>{t(crewLabels(id).name)}</dt>
          <dd>{riderName(handle.getRider(id), locale, t(crewLabels(id).empty))}</dd>
        </div>
      );
    if (!isPaintable(id)) return null;
    const finish = handle.getFinish(id);
    const label = vehicleSpec(id)?.liveries?.find((choice) => choice.id === finish.livery)?.name;
    return (
      <div>
        <dt>{t('studio.paint')}</dt>
        <dd>
          {'airline' in finish ? LIVERIES[finish.livery].name : (label?.[locale] ?? label?.en)}
        </dd>
      </div>
    );
  }

  return (
    <div className="tf-hangar">
      <div className="tf-hangar-tools">
        <Options<Category | 'all'>
          label={t('hangar.filter')}
          options={[
            { id: 'all', label: t('atlas.all') },
            ...categories.map((id) => ({ id, label: t(`aircraftTypes.${id}`) })),
          ]}
          value={category}
          onChange={(next) => filter(query, next)}
        />
        <output aria-live="polite" aria-atomic="true">
          {t('hangar.count', { value: shown })}
        </output>
        <search className="tf-find">
          <form onSubmit={(e) => e.preventDefault()}>
            <Search size={17} />
            <Input
              ref={search}
              type="search"
              autoComplete="off"
              spellCheck={false}
              placeholder={t('hangar.placeholder')}
              aria-label={t('hangar.search')}
              aria-description={t('hangar.placeholder')}
              value={query}
              onValueChange={(next) => filter(next)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && query && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  clear();
                }
              }}
            />
            <span className="tf-hint" aria-hidden="true">
              {t('hangar.search')}
            </span>
            {query && (
              <Button
                type="button"
                className="tf-plain"
                aria-label={t('atlas.clear')}
                onClick={() => clear()}
              >
                <X size={17} />
              </Button>
            )}
          </form>
        </search>
      </div>
      <div className="tf-results" ref={list}>
        {matches.length === 0 && (
          <div className="tf-empty">
            <h2>{t('hangar.none')}</h2>
            <Button className="tf-link" onClick={() => clear('all')}>
              {t('hangar.reset')} <ChevronRight size={15} />
            </Button>
          </div>
        )}
        <div className="tf-hangar-grid">
          {matches.map(({ item }) => (
            <section
              data-airframe={item.id}
              className="tf-jet"
              key={item.id}
              aria-label={item.name}
              aria-current={item.id === aircraft || undefined}
            >
              <div className="tf-hangar-view">
                <AircraftCover item={item} handle={handle} inside={deck === item.id} />
                {supportsMarkings(item.id) && <span className="tf-registration">{item.tag}</span>}
                {item.action && item.action !== 'primary' && deck !== item.id && (
                  <span className="tf-jet-mission">{t(`hangar.${item.action}`)}</span>
                )}

                {supportsCamera(item.id, 'cockpit') && (
                  <Button
                    className="tf-view-toggle"
                    aria-pressed={deck === item.id}
                    onClick={() => setDeck(deck === item.id ? undefined : item.id)}
                  >
                    <ScanEye size={16} />
                    {t(
                      deck === item.id
                        ? 'hangar.exterior'
                        : item.camera.cockpit?.open
                          ? 'camera.saddle'
                          : 'camera.cockpit',
                    )}
                  </Button>
                )}
              </div>
              <div className="tf-hangar-info">
                <div className="tf-eyebrow">
                  {item.family ? t(`hangar.${item.family}`) : t(`aircraftTypes.${item.category}`)}
                </div>
                <h2>{item.name}</h2>
                <dl>
                  <div>
                    <dt>{t('hangar.span')}</dt>
                    <dd>{format.number(item.span)} m</dd>
                  </div>
                  <div>
                    <dt>{t('hangar.speed')}</dt>
                    <dd>
                      {flightInstruments(item.motion, format.number).speed(item.motion.cruiseKt)}
                    </dd>
                  </div>
                  {details(item.id)}
                </dl>
                <div className="tf-jet-actions">
                  {customization(item.id)}
                  {item.id === aircraft ? (
                    <span className="tf-current-aircraft">
                      <Check size={16} />
                      {t(item.category === 'mount' ? 'riding.active' : 'hangar.current')}
                    </span>
                  ) : (
                    <Button
                      disabled={busy !== undefined}
                      className="tf-secondary"
                      onClick={() => board(item.id)}
                    >
                      {item.category !== 'mount'
                        ? busy === item.id
                          ? t('hangar.preparing')
                          : t('hangar.switch')
                        : t(busy === item.id ? 'riding.preparing' : 'riding.fly')}
                      {busy !== item.id && <ChevronRight size={17} />}
                    </Button>
                  )}
                </div>
                {sessionOnly === item.id && <output>{t('studio.session')}</output>}
              </div>
            </section>
          ))}
        </div>
      </div>
      {error && (
        <p role="alert">
          {aircraftName(error)} ·{' '}
          {t(aircraftDefinition(error).category === 'mount' ? 'riding.error' : 'hangar.error')}
        </p>
      )}
      {studio?.mode === 'rider' && (
        <RiderStudio id={studio.id} handle={handle} dismiss={closeStudio} />
      )}
      {studio?.mode === 'paint' && (
        <LiveryStudio id={studio.id} handle={handle} dismiss={closeStudio} />
      )}
    </div>
  );
}
