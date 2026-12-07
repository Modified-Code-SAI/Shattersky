/**
 * Localization (i18n) foundation for Shattersky UI.
 *
 * Uses standard Intl formatting for numbers and dates and supports pluggable
 * locale catalogs with English fallback so future translations can be added
 * without rewriting UI components.
 */

export type LocaleId = 'en' | 'es' | 'fr' | 'de' | 'ja';

export const SUPPORTED_LOCALES: readonly LocaleId[] = ['en', 'es', 'fr', 'de', 'ja'] as const;

let activeLocale: LocaleId = 'en';

const CATALOGS: Readonly<Partial<Record<LocaleId, Readonly<Record<string, string>>>>> = {
  en: {},
};

export function currentLocale(): LocaleId {
  return activeLocale;
}

export function setLocale(locale: LocaleId): void {
  activeLocale = locale;
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale;
  }
}

/** Translates a UI key with optional `{name}` interpolation and English fallback. */
export function t(
  key: string,
  fallback: string,
  vars?: Readonly<Record<string, string | number>>,
): string {
  const template = CATALOGS[activeLocale]?.[key] ?? fallback;
  if (vars === undefined) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, name: string) =>
    vars[name] === undefined ? `{${name}}` : String(vars[name]),
  );
}

/** Formats a whole number using the active locale's grouping rules. */
export function formatInt(value: number): string {
  try {
    return new Intl.NumberFormat(activeLocale).format(Math.round(value));
  } catch {
    return String(Math.round(value));
  }
}

/** Formats a timestamp as a concise local date/time string. */
export function formatDateShort(epochMs: number): string {
  try {
    return new Intl.DateTimeFormat(activeLocale, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(epochMs));
  } catch {
    return new Date(epochMs).toISOString().slice(0, 16);
  }
}
