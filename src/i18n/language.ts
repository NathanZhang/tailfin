export const LANGUAGE_NAMES = {
  en: 'English',
  'zh-CN': '简体中文',
  'zh-TW': '繁體中文',
  ja: '日本語',
  ko: '한국어',
  fr: 'Français',
  de: 'Deutsch',
  es: 'Español',
  'pt-BR': 'Português (Brasil)',
  it: 'Italiano',
  nl: 'Nederlands',
  pl: 'Polski',
  ru: 'Русский',
} as const;

export type Locale = keyof typeof LANGUAGE_NAMES;
export type LanguageChoice = Locale | 'auto';
export const LOCALES = Object.keys(LANGUAGE_NAMES) as Locale[];

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && Object.hasOwn(LANGUAGE_NAMES, value);
}

export function resolveLocale(languages: readonly string[]): Locale {
  for (const tag of languages) {
    try {
      const locale = new Intl.Locale(tag);
      if (locale.language === 'zh') {
        return locale.maximize().script === 'Hant' ? 'zh-TW' : 'zh-CN';
      }
      if (locale.language === 'pt') return 'pt-BR';
      if (isLocale(locale.language)) return locale.language;
    } catch {}
  }
  return 'en';
}
