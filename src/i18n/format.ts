import { createLandmarkSearch } from '@/navigation/landmark-search';
import { GLOBAL_LANDMARKS } from '@/navigation/global-landmarks.catalog';
import type { Locale } from './language';
import type { LanguagePack } from './catalog';

export function createFormatters(locale: Locale, { places, messages }: LanguagePack) {
  const number = new Intl.NumberFormat(locale);
  const decimal = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const percent = new Intl.NumberFormat(locale, { style: 'percent' });
  const date = new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const regions = new Intl.DisplayNames(locale, { type: 'region', fallback: 'none' });
  const regionNames = new Map<string, string>();
  function region(code: string) {
    if (!/^[A-Z]{2}$/.test(code)) return code;
    const known = regionNames.get(code);
    if (known) return known;
    const name = regions.of(code) ?? code;
    regionNames.set(code, name);
    return name;
  }
  const byName = new Map(GLOBAL_LANDMARKS.map(({ id, name }) => [name, places[id] ?? name]));
  const location = (original: string) => byName.get(original) ?? original;
  function place(id: string | null, original: string) {
    if (id === null) return location(original);
    return Object.hasOwn(places, id) ? (places[id] ?? original) : original;
  }
  const search = createLandmarkSearch((p) => ({
    name: place(p.id, p.name),
    aliases: [
      region(p.region),
      messages.filters[p.category],
      ...(p.ocean ? [messages.filters[p.ocean]] : []),
    ],
  }));
  return {
    number: number.format,
    decimal: decimal.format,
    percent: percent.format,
    stamp: date.format,
    region,
    place,
    location,
    search,
  };
}
