import { GLOBAL_LANDMARKS, type GlobalLandmark } from './global-landmarks.catalog';

function isSubsequence(needle: string, haystack: string): boolean {
  let ni = 0;
  for (let hi = 0; hi < haystack.length && ni < needle.length; hi += 1) {
    if (haystack[hi] === needle[ni]) ni += 1;
  }
  return ni === needle.length;
}

const countries = new Intl.DisplayNames('en', { type: 'region' });
const countryZh = new Intl.DisplayNames('zh-CN', { type: 'region' });
export function countryName(region: string, zh = false) {
  try {
    return (zh ? countryZh : countries).of(region) ?? region;
  } catch {
    return region;
  }
}

function normalize(text: string) {
  return text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .normalize('NFC');
}

type Localize = (landmark: GlobalLandmark) => { name: string; aliases: readonly string[] };

function entry(landmark: GlobalLandmark, localize?: Localize) {
  const { id, name, icao, region, category, ocean } = landmark;
  const localized = localize?.(landmark);
  const primary = [name, localized?.name, icao].flatMap((value) =>
    value ? [normalize(value)] : [],
  );
  const aliases = [
    ...landmark.aliases,
    countryName(region),
    countryName(region, true),
    ...(ocean ? [ocean + ' ocean'] : []),
    ...(localized?.aliases ?? []),
  ];
  const names = [...new Set([...primary, ...aliases.map(normalize)])];
  return {
    landmark,
    primary,
    id: normalize(id),
    region: normalize(region),
    names,
    compact: names.map((value) => value.replace(/\s+/g, '')),
    corpus: [...names, category, normalize(region)].join(' '),
  };
}

function scoreEntry(item: ReturnType<typeof entry>, query: string, tokens: string[]) {
  const { id, region, names, corpus, compact } = item;
  if (id === query || item.primary.includes(query)) return 110;
  if (names.includes(query)) return 100;
  if (names.some((value) => value.startsWith(query))) return 82;
  if (region === query || names.some((value) => value.includes(query))) return 64;
  if (tokens.length > 1 && tokens.every((token) => corpus.includes(token))) return 48;
  if (
    query.length >= 3 &&
    /^[a-z0-9]+$/.test(query) &&
    compact.some((value) => isSubsequence(query, value))
  )
    return 24;
  return 0;
}

export function createLandmarkSearch(localize?: Localize) {
  let entries: ReturnType<typeof entry>[] | undefined;
  return function search(input: string, limit = 8): GlobalLandmark[] {
    const query = normalize(input.trim());
    if (!query) return GLOBAL_LANDMARKS.slice(0, limit);
    entries ??= GLOBAL_LANDMARKS.map((landmark) => entry(landmark, localize));
    const tokens = query.split(/\s+/);
    const scored: { landmark: GlobalLandmark; score: number }[] = [];
    for (const item of entries) {
      const score = scoreEntry(item, query, tokens);
      if (score > 0) scored.push({ landmark: item.landmark, score });
    }
    return scored
      .toSorted((a, b) => b.score - a.score)
      .slice(0, limit)
      .map(({ landmark }) => landmark);
  };
}

export const searchLocalLandmarks = createLandmarkSearch();
