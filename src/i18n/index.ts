/**
 * Lightweight, zero-dependency typed localization foundation for LAST LOCAL.
 *
 * All player-facing strings are migrating into locale JSON tables (starting with
 * endings, Echoes, and the Psychological Log) so post-launch localization requires
 * zero gameplay code rewrites.
 */
import en from './en.json';

export type LocaleId = 'en';
export type TranslationCatalog = typeof en;

type Join<K, P> = K extends string ? (P extends string ? `${K}.${P}` : never) : never;

type LeafPaths<T> = T extends string
  ? never
  : {
      [K in keyof T & string]: T[K] extends string ? K : Join<K, LeafPaths<T[K]>>;
    }[keyof T & string];

export type TranslationKey = LeafPaths<TranslationCatalog>;

const CATALOGS: Record<LocaleId, TranslationCatalog> = {
  en,
};

let activeLocale: LocaleId = 'en';

export function getLocale(): LocaleId {
  return activeLocale;
}

export function setLocale(locale: LocaleId): void {
  if (locale in CATALOGS) {
    activeLocale = locale;
  }
}

export function getCatalog(locale: LocaleId = activeLocale): TranslationCatalog {
  return CATALOGS[locale] ?? CATALOGS.en;
}

function resolveNode(catalog: unknown, key: string): unknown {
  let cursor: unknown = catalog;
  for (const part of key.split('.')) {
    if (!cursor || typeof cursor !== 'object' || !(part in cursor)) {
      return undefined;
    }
    cursor = (cursor as Record<string, unknown>)[part];
  }
  return cursor;
}

function resolveRaw(catalog: unknown, key: string): string | undefined {
  const val = resolveNode(catalog, key);
  return typeof val === 'string' ? val : undefined;
}

/**
 * Look up a localized string by strongly typed dot-path key.
 * Optional `{param}` replacements substitute only explicitly supplied params,
 * leaving route-template tokens (such as `{terminus}` or `{origin}`) intact for `fillRoute()`.
 */
export function t(
  key: TranslationKey,
  params?: Readonly<Record<string, string | number>>,
  locale: LocaleId = activeLocale
): string {
  const raw = resolveRaw(getCatalog(locale), key) ?? resolveRaw(CATALOGS.en, key);
  if (raw === undefined) {
    throw new Error(`Missing i18n translation key: "${key}"`);
  }
  if (!params) return raw;
  return raw.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, token: string) =>
    Object.prototype.hasOwnProperty.call(params, token) ? String(params[token]) : match
  );
}

/** Look up a localized string array (e.g. multi-beat epilogue captions). */
export function tArray(key: string, locale: LocaleId = activeLocale): readonly string[] {
  const raw = resolveNode(getCatalog(locale), key) ?? resolveNode(CATALOGS.en, key);
  if (Array.isArray(raw) && raw.every((item) => typeof item === 'string')) {
    return raw as string[];
  }
  throw new Error(`Missing or invalid i18n string array key: "${key}"`);
}

/** Runtime check for tests or dynamic lookups. */
export function hasTranslationKey(key: string, locale: LocaleId = activeLocale): boolean {
  const val = resolveRaw(getCatalog(locale), key);
  return typeof val === 'string' && val.trim().length > 0;
}

/** Flattens every leaf string key in a locale catalog for validation tests. */
export function getAllTranslationKeys(locale: LocaleId = activeLocale): TranslationKey[] {
  const out: string[] = [];
  const walk = (node: unknown, prefix: string) => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return;
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      const next = prefix ? `${prefix}.${k}` : k;
      if (typeof v === 'string') {
        out.push(next);
      } else if (v && typeof v === 'object' && !Array.isArray(v)) {
        walk(v, next);
      }
    }
  };
  walk(getCatalog(locale), '');
  return out as TranslationKey[];
}
