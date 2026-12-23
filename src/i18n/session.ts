import { createInstance, type i18n } from 'i18next';
import { english, packs, type LanguagePack } from './catalog';
import { createFormatters } from './format';
import { isLocale, resolveLocale, type LanguageChoice, type Locale } from './language';

interface LanguageOptions {
  saved: unknown;
  languages: readonly string[];
  save: (choice: LanguageChoice) => boolean;
  load?: (locale: Locale) => Promise<LanguagePack>;
}

interface Selection {
  choice: LanguageChoice;
  finish?: (stored: boolean) => void;
}

export interface LanguageState {
  choice: LanguageChoice;
  locale: Locale;
  system: Locale;
  translator: i18n;
  format: ReturnType<typeof createFormatters>;
  pending: LanguageChoice | null;
  problem: 'error' | 'session' | null;
}

async function prepare(locale: Locale, pack: LanguagePack) {
  const translator = createInstance();
  await translator.init({
    lng: locale,
    fallbackLng: 'en',
    load: 'currentOnly',
    resources: { en: { translation: english.messages }, [locale]: { translation: pack.messages } },
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
    initAsync: false,
  });
  return { locale, translator, format: createFormatters(locale, pack) };
}

export async function createLanguageSession({
  saved,
  languages,
  save,
  load = (locale) => packs[locale](),
}: LanguageOptions) {
  const detected = resolveLocale(languages);
  const preference = isLocale(saved) ? saved : 'auto';
  const locale = preference === 'auto' ? detected : preference;
  async function read(localeToLoad: Locale) {
    return prepare(localeToLoad, await load(localeToLoad));
  }
  const initial = await read(locale).catch(() => null);
  let state: LanguageState = {
    ...(initial ?? (await prepare('en', english))),
    choice: initial ? preference : 'en',
    system: detected,
    pending: null,
    problem: initial ? null : 'error',
  };
  const listeners = new Set<() => void>();
  let pending: Selection | null = null;
  function update(next: Partial<LanguageState>) {
    state = { ...state, ...next };
    for (const notify of listeners) notify();
  }

  async function activate(selection: Selection) {
    pending = selection;
    const { choice, finish } = selection;
    const target = choice === 'auto' ? state.system : choice;
    const unsaved = !finish && state.problem === 'session';
    update({ pending: choice, problem: unsaved ? 'session' : null });
    const prepared = target === state.locale ? {} : await read(target).catch(() => null);
    if (pending !== selection) return;
    pending = null;
    if (!prepared) {
      update({ pending: null, problem: 'error' });
      finish?.(false);
      return;
    }
    let stored = !unsaved;
    if (finish) {
      try {
        stored = save(choice);
      } catch {
        stored = false;
      }
    }
    update({ ...prepared, choice, pending: null, problem: stored ? null : 'session' });
    finish?.(stored);
  }

  function select(choice: LanguageChoice) {
    pending?.finish?.(false);
    return new Promise<boolean>((finish) => {
      void activate({ choice, finish });
    });
  }

  function syncBrowser() {
    return activate(pending ? { ...pending } : { choice: 'auto' });
  }

  return {
    snapshot: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    select,
    cancel: () => {
      if (!pending?.finish) return;
      pending.finish(false);
      pending = null;
      if (state.choice === 'auto' && state.locale !== state.system) void syncBrowser();
      else update({ pending: null });
    },
    followBrowser: async (next: readonly string[]) => {
      const system = resolveLocale(next);
      if (system === state.system) return;
      update({ system });
      if ((pending?.choice ?? state.choice) === 'auto') await syncBrowser();
    },
  };
}

export type LanguageSession = Awaited<ReturnType<typeof createLanguageSession>>;
